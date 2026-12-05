import type { GatewayOutages } from '../types.js';
import {
  GATEWAY_SAMPLE_S,
  GATEWAY_WINDOW_S,
  type GatewayInterval,
  type GatewayPoint,
} from './GwChart.js';

/**
 * Locate the reported outages on the chart. The snapshot gives the latest
 * interval; earlier intervals can only be estimated from internet ping history.
 */
export function gatewayChartOutages(
  outages: GatewayOutages | null | undefined,
  ping: readonly GatewayPoint[],
  internetDown: boolean,
  now: number,
): GatewayInterval[] {
  const cutoff = now - GATEWAY_WINDOW_S;
  const intervals: GatewayInterval[] = [];
  if (outages?.last_start != null) {
    const end = outages.ongoing ? now : outages.last_end;
    if (end != null && end > cutoff && end > outages.last_start && outages.last_start < now) {
      intervals.push([outages.last_start, end]);
    }
  }

  const missingCount = (outages?.count_24h ?? 0) - intervals.length;
  const inferOngoing = internetDown && !outages?.ongoing;
  if (missingCount <= 0 && !inferOngoing) return intervals;

  let lastPing: number | undefined;
  let zeroSince: number | undefined;
  const candidates: GatewayInterval[] = [];
  for (const [ts, value] of ping) {
    if (ts < cutoff || ts > now) continue;
    if (!Number.isFinite(value) || value <= 0) {
      zeroSince ??= ts;
      continue;
    }
    const gapStart =
      lastPing != null && ts - lastPing > 2 * GATEWAY_SAMPLE_S
        ? lastPing + GATEWAY_SAMPLE_S
        : zeroSince;
    if (gapStart != null && gapStart < ts) candidates.push([gapStart, ts]);
    lastPing = ts;
    zeroSince = undefined;
  }

  if (inferOngoing) {
    const start = zeroSince ?? (lastPing == null ? undefined : lastPing + GATEWAY_SAMPLE_S);
    if (start != null && start < now) {
      candidates.push([start, now]);
    }
  }
  const inferred = candidates
    .filter(([from, to]) => !intervals.some(([start, end]) => from < end && to > start))
    .slice(-Math.max(missingCount, Number(inferOngoing)));
  return [...intervals, ...inferred].sort(([a], [b]) => a - b);
}
