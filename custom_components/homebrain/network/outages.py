"""Internet-outage statistics from recorder state history (pure functions, scope B).

``compute_outages`` operates on a pre-fetched list of ``(timestamp, state)`` tuples so it
is independently unit-testable without Home Assistant.

``async_fetch_outages`` wraps the recorder call and must only be awaited from an async WS
handler (never from a @callback).
"""

from __future__ import annotations

from typing import Any


def compute_outages(
    state_changes: list[tuple[float, str]],
    now: float,
    window_7d: float = 7 * 86_400,
    window_24h: float = 86_400,
) -> dict[str, Any] | None:
    """Compute outage statistics from a sorted list of (timestamp, state) pairs.

    * Unavailable / unknown states are silently skipped (sensor restarts, HA
      restarts) – they are not counted as outages.
    * An outage that is still ongoing at ``now`` is counted and contributes to
      ``longest_s_7d`` and ``availability_7d_pct``.
    * Returns ``None`` when the input contains no usable data.

    Returns a dict:
    ``{count_24h, count_7d, longest_s_7d, longest_s_24h, last_start, last_end,
    availability_7d_pct}``; ``longest_s_24h`` is the full length of the longest outage
    counted in ``count_24h`` (lets the hero say how long past outages lasted).
    """
    # Filter usable states and sort
    usable = [(ts, s) for ts, s in state_changes if s not in ("unavailable", "unknown")]
    if not usable:
        return None

    cutoff_7d = now - window_7d
    cutoff_24h = now - window_24h

    # Build a timeline of (ts, online: bool) for the 7-day window
    # Include one state before the window so we know the starting status
    timeline: list[tuple[float, bool]] = []
    # First, find the last state before or at cutoff_7d (carry-forward)
    carry: bool | None = None
    for ts, s in usable:
        if ts <= cutoff_7d:
            carry = s == "on"
        else:
            break
    if carry is not None:
        timeline.append((cutoff_7d, carry))
    for ts, s in usable:
        if ts < cutoff_7d:
            continue
        is_on = s == "on"
        # De-duplicate consecutive identical states
        if timeline and timeline[-1][1] == is_on:
            continue
        timeline.append((ts, is_on))

    if not timeline:
        return None

    # Walk the timeline and compute outage segments
    count_7d = 0
    count_24h = 0
    longest_s_7d: float = 0.0
    longest_s_24h: float = 0.0
    last_start: float | None = None
    last_end: float | None = None
    down_total_s: float = 0.0
    span_7d = now - cutoff_7d

    for i, (ts, is_on) in enumerate(timeline):
        if is_on:
            continue
        # An outage begins at ts
        end_ts = timeline[i + 1][0] if i + 1 < len(timeline) else now
        is_ongoing = i + 1 >= len(timeline)
        dur = end_ts - ts

        count_7d += 1
        if ts >= cutoff_24h or end_ts >= cutoff_24h:
            count_24h += 1
            longest_s_24h = max(longest_s_24h, dur)
        if dur > longest_s_7d:
            longest_s_7d = dur
        last_start = ts
        last_end = None if is_ongoing else end_ts
        down_total_s += dur

    if span_7d > 0:
        availability_7d_pct = max(0.0, min(100.0, (1.0 - down_total_s / span_7d) * 100.0))
    else:
        availability_7d_pct = 100.0

    return {
        "count_24h": count_24h,
        "count_7d": count_7d,
        "longest_s_7d": round(longest_s_7d, 1) if longest_s_7d else 0.0,
        "longest_s_24h": round(longest_s_24h, 1) if longest_s_24h else 0.0,
        "last_start": last_start,
        "last_end": last_end,
        "ongoing": last_start is not None and last_end is None,
        "availability_7d_pct": round(availability_7d_pct, 2),
    }


async def async_fetch_outages(
    hass: Any,
    entity_id: str,
    now: float,
) -> dict[str, Any] | None:
    """Fetch 7 days of state history from the recorder and return outage stats.

    Must be awaited from an ``@websocket_api.async_response`` handler; never from
    a ``@callback`` function.  Returns ``None`` when recorder is unavailable.
    """
    if "recorder" not in hass.config.components:
        return None

    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.history import (  # noqa: PLC0415
        state_changes_during_period,
    )
    from homeassistant.util import dt as dt_util  # noqa: PLC0415

    start = dt_util.utc_from_timestamp(now - 7 * 86_400)

    def _query() -> dict[str, list[Any]]:
        # Returns {entity_id: [State, ...]} (ascending); the start-time state makes a
        # week without any change count as fully available instead of "no data".
        return state_changes_during_period(
            hass,
            start,
            None,
            entity_id,
            no_attributes=True,
            descending=False,
            include_start_time_state=True,
        )

    by_entity = await get_instance(hass).async_add_executor_job(_query)
    rows = by_entity.get(entity_id, []) if isinstance(by_entity, dict) else []
    changes: list[tuple[float, str]] = [
        (max(s.last_changed.timestamp(), start.timestamp()), str(s.state)) for s in rows
    ]
    return compute_outages(changes, now)
