import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Card, DeviceIcon, EmptyState, Pill, deviceKind } from '@homebrain/ui';
import type { NetworkApi } from '../api.js';
import { edgeLabel, edgeTone, layoutTopology, treeChildren } from '../topoLayout.js';
import type { TopoEdge, TopoGraph, TopoNode } from '../types.js';
import type { NetSnapshot } from '../types.js';
import { deviceTone, poeShare } from '../format.js';

const POLL_MS = 30_000;
const PHONE_QUERY = '(max-width: 720px)';

function usePhone(): boolean {
  const query = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(PHONE_QUERY).matches
      : false;
  const [phone, setPhone] = useState(query);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(PHONE_QUERY);
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return phone;
}

function useTopology(api: NetworkApi) {
  const [graph, setGraph] = useState<TopoGraph | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api.topology().then(
        (g) => {
          if (!alive) return;
          setGraph(g);
          setError(false);
        },
        () => alive && setError(true),
      );
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [api]);
  return { graph, error };
}

/** Inner width of an element (0 until measured / without ResizeObserver). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      setWidth(
        Math.floor(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)),
      );
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const ms = (v: number | null | undefined) =>
  v == null ? null : `${v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)} ms`;
const more = (n: number) => `+${n} ${n >= 5 ? 'dalších' : 'další'}`;

function subLabel(n: TopoNode): string | null {
  if (n.status === 'offline') return 'offline';
  switch (n.kind) {
    case 'internet':
      return ms(n.latency_ms) ?? 'stav neznámý';
    case 'gateway':
      return [ms(n.latency_ms), 'mimo UniFi'].filter(Boolean).join(' · ');
    case 'switch':
    case 'ap':
      return n.model_label ?? null;
    case 'client':
      return n.wired ? 'kabel · switch neznámý' : 'Wi-Fi';
    default:
      return null;
  }
}

const GLYPH: Record<string, ReactNode> = {
  client: (
    <>
      <rect x="6" y="3.5" width="12" height="17" rx="2.5" />
      <path d="M10.5 17.5h3" />
    </>
  ),
  more: <path d="M7 12h.01M12 12h.01M17 12h.01" />,
};

/** Resolve device kind for topology node kinds that map to DeviceIcon. */
function topoDeviceKind(n: TopoNode): import('@homebrain/ui').DeviceKind | null {
  switch (n.kind) {
    case 'gateway':
      // Always route through deviceKind so kind stays consistent with the rest of the UI.
      return deviceKind({ role: 'gateway' });
    case 'internet':
      return deviceKind({ role: 'internet' });
    case 'switch':
      return deviceKind({ role: 'switch', model_label: n.model_label });
    case 'ap':
      return deviceKind({ role: 'ap', model_label: n.model_label });
    case 'client':
      // No name-based guessing; TopoNode carries no type/category field → generic.
      return 'generic';
    default:
      return null;
  }
}

function Glyph({ kind, n }: { kind: TopoNode['kind']; n: TopoNode }) {
  const devKind = topoDeviceKind(n);
  if (devKind != null) {
    return <DeviceIcon kind={devKind} size={24} data-kind={kind} />;
  }
  return (
    <svg className="net-topo-ico" viewBox="0 0 24 24" aria-hidden="true">
      {GLYPH[kind]}
    </svg>
  );
}

function NodeButton({
  n,
  onOpen,
  style,
  link,
  snap,
  uplinkEdge,
}: {
  n: TopoNode;
  onOpen: (n: TopoNode) => void;
  style?: React.CSSProperties;
  /** Phone: the uplink chip rides in the sub line (no room beside the node). */
  link?: TopoEdge;
  /** When provided, deviceTone supplements n.severity with AP load flags. */
  snap?: NetSnapshot;
  /** Uplink edge — used to propagate slow-link tone onto the AP/switch node border. */
  uplinkEdge?: TopoEdge;
}) {
  const chip = link ? edgeLabel(link) : null;
  const clickable = n.kind !== 'more' && n.kind !== 'internet';
  const label = n.kind === 'more' ? more(n.count ?? 0) : n.label;
  // For AP/switch nodes, combine the topology severity with live AP load tone.
  const baseSeverity =
    snap && n.ref?.id && (n.kind === 'ap' || n.kind === 'switch')
      ? (deviceTone(n.ref.id, snap) ?? n.severity)
      : n.severity;
  // Item 3: an AP/switch whose uplink is a degraded (slow) link gets at least warning border.
  const edge = uplinkEdge ?? link;
  const isSlowUplink = edge != null && edgeTone(edge) === 'slow';
  const effectiveSeverity =
    isSlowUplink && (!baseSeverity || baseSeverity === 'info' || baseSeverity === 'notice')
      ? 'warning'
      : baseSeverity;
  // Item 3: switch with warning shows a one-line subtitle with the reason (PoE / slow port).
  const switchWarning = (() => {
    if (n.kind !== 'switch' || !effectiveSeverity) return null;
    // Slow uplink to this switch (edge.port carries the port number)
    if (isSlowUplink && edge?.port != null) return `port ${edge.port}: 100 Mb/s`;
    // port_slow problem on one of this switch's ports
    const portProblem = snap?.problems.find(
      (p) => p.rule === 'port_slow' && p.target.id.startsWith(`${n.ref?.id}:`),
    );
    if (portProblem) {
      const portNum = portProblem.target.id.split(':').pop();
      return `port ${portNum}: 100 Mb/s`;
    }
    // PoE budget near limit
    const sw = snap?.switches.find((s) => s.id === n.ref?.id);
    const share = sw ? poeShare(sw) : null;
    if (share != null && share >= 0.8) return `PoE ${Math.round(share * 100)} %`;
    return null;
  })();
  const sub = switchWarning ?? subLabel(n);
  return (
    <button
      type="button"
      className="net-topo-node"
      data-kind={n.kind}
      data-status={n.status}
      data-severity={effectiveSeverity ?? undefined}
      data-node-id={n.id}
      data-testid="network-topo-node"
      disabled={!clickable}
      style={style}
      onClick={() => clickable && onOpen(n)}
      aria-label={[label, sub, effectiveSeverity ? 'má problém' : null].filter(Boolean).join(', ')}
    >
      <span className="net-topo-tile">
        <Glyph kind={n.kind} n={n} />
        {n.kind !== 'more' && <i className="net-topo-dot" aria-hidden="true" />}
      </span>
      <span className="net-topo-copy">
        <strong>{label}</strong>
        {sub && <small>{sub}</small>}
        {chip && (
          <small className="net-topo-inline" data-testid="network-topo-chip" {...linkAttrs(link!)}>
            {chip}
          </small>
        )}
      </span>
      {n.kind === 'ap' && n.clients != null && n.status !== 'offline' && (
        <span
          className="net-topo-badge"
          title={`${n.clients} klientů`}
          aria-label={`${n.clients} klientů`}
        >
          <svg
            className="net-topo-badge-ico"
            viewBox="0 0 10 10"
            width="10"
            height="10"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="5" cy="3.2" r="1.9" />
            <path d="M1 10c0-2.2 1.8-4 4-4s4 1.8 4 4" />
          </svg>
          {n.clients}
        </span>
      )}
    </button>
  );
}

const isLeafKind = (n: TopoNode) => n.kind === 'client' || n.kind === 'more';

const linkAttrs = (e: TopoEdge) => ({
  'data-type': e.type,
  'data-assumed': e.assumed || undefined,
  'data-tone': edgeTone(e) ?? undefined,
});

function DesktopMap({
  graph,
  onOpen,
  snap,
}: {
  graph: TopoGraph;
  onOpen: (n: TopoNode) => void;
  snap?: NetSnapshot;
}) {
  const [ref, avail] = useWidth<HTMLDivElement>();
  const { boxes, links, junctions, width, height } = useMemo(
    () => layoutTopology(graph, { width: avail }),
    [graph, avail],
  );
  return (
    <div className="net-topo-scroll" data-testid="network-topo-desktop" ref={ref}>
      <div className="net-topo-canvas" style={{ width, height }}>
        <svg width={width} height={height} className="net-topo-svg" aria-hidden="true">
          {links.map(
            (l) =>
              l.trunk && (
                <path
                  key={`t-${l.edge.to}`}
                  d={l.trunk}
                  className="net-topo-trunk"
                  {...linkAttrs(l.edge)}
                />
              ),
          )}
          {links.map((l) => (
            <path
              key={`b-${l.edge.to}`}
              d={l.branch}
              className="net-topo-line"
              data-testid="network-topo-link"
              data-to={l.edge.to}
              {...linkAttrs(l.edge)}
            />
          ))}
          {junctions.map((j) => (
            <circle
              key={`j-${j.x}-${j.y}`}
              cx={j.x}
              cy={j.y}
              r={3.5}
              className="net-topo-junction"
            />
          ))}
        </svg>
        {links.map(
          (l) =>
            l.label && (
              <span
                key={`l-${l.edge.to}`}
                className="net-topo-chip"
                data-mesh={l.edge.type === 'mesh' || undefined}
                data-testid="network-topo-chip"
                {...linkAttrs(l.edge)}
                style={{ left: l.label.x, top: l.label.y }}
              >
                {l.label.text}
              </span>
            ),
        )}
        {boxes.map((b) => (
          <NodeButton
            key={b.id}
            n={b.node}
            onOpen={onOpen}
            style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
            snap={snap}
            uplinkEdge={b.edge ?? undefined}
          />
        ))}
      </div>
    </div>
  );
}

function PhoneTree({
  graph,
  onOpen,
  snap,
}: {
  graph: TopoGraph;
  onOpen: (n: TopoNode) => void;
  snap?: NetSnapshot;
}) {
  const kids = useMemo(() => treeChildren(graph), [graph]);
  const edgeTo = useMemo(() => new Map(graph.edges.map((e) => [e.to, e])), [graph]);
  // APs start collapsed (only devices); a problem client keeps its AP open.
  const [open, setOpen] = useState<Set<string>>(
    () =>
      new Set(
        graph.nodes
          .filter((n) => n.kind === 'client' && n.severity && n.parent)
          .map((n) => n.parent as string),
      ),
  );
  const render = (n: TopoNode): ReactNode => {
    const children = kids.get(n.id) ?? [];
    const leaves =
      n.kind === 'ap' ? children.filter((c) => c.kind === 'client' || c.kind === 'more') : [];
    const shown =
      n.kind === 'ap' && !open.has(n.id) ? children.filter((c) => !leaves.includes(c)) : children;
    const e = edgeTo.get(n.id);
    const chip = e ? edgeLabel(e) : null;
    return (
      <li
        key={n.id}
        className="net-tree-item"
        data-leaf={n.kind === 'client' || n.kind === 'more' || undefined}
        {...(e ? linkAttrs(e) : {})}
      >
        <div className="net-tree-row">
          <NodeButton
            n={n}
            onOpen={onOpen}
            link={chip && !isLeafKind(n) ? e : undefined}
            snap={snap}
            uplinkEdge={e ?? undefined}
          />
          {leaves.length > 0 && (
            <button
              type="button"
              className="net-tree-toggle"
              aria-expanded={open.has(n.id)}
              aria-label={`${open.has(n.id) ? 'Skrýt' : 'Ukázat'} zařízení u ${n.label}`}
              data-testid="network-topo-toggle"
              onClick={() =>
                setOpen((prev) => {
                  const next = new Set(prev);
                  if (next.has(n.id)) next.delete(n.id);
                  else next.add(n.id);
                  return next;
                })
              }
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 10l4 4 4-4" />
              </svg>
            </button>
          )}
        </div>
        {shown.length > 0 && <ul className="net-tree">{shown.map(render)}</ul>}
      </li>
    );
  };
  return (
    // Internet → router is a straight chain: keep both on the root spine to save one indent.
    <ul className="net-tree net-tree-root" data-testid="network-topo-phone">
      {graph.nodes
        .filter((n) => !n.parent)
        .flatMap((root) => [
          <li key={root.id} className="net-tree-item">
            <div className="net-tree-row">
              <NodeButton n={root} onOpen={onOpen} snap={snap} />
            </div>
          </li>,
          ...(kids.get(root.id) ?? []).map(render),
        ])}
    </ul>
  );
}

export function TopologyMap({
  api,
  onOpen,
  snap,
}: {
  api: NetworkApi;
  onOpen: (n: TopoNode) => void;
  snap?: NetSnapshot;
}) {
  const { graph, error } = useTopology(api);
  const phone = usePhone();
  if (error && !graph)
    return <EmptyState title="Mapa se nenačetla">Zkuste to za chvíli.</EmptyState>;
  if (!graph) return null;
  if (!graph.nodes.some((n) => n.kind === 'ap' || n.kind === 'switch'))
    return (
      <EmptyState title="Mapa je prázdná">UniFi v Home Assistantu nehlásí žádné prvky.</EmptyState>
    );
  const { slow_links, mesh, assumed } = graph.meta;
  return (
    <Card className="net-card net-topo" data-testid="network-topo">
      <header className="net-card-head">
        <h3>Mapa sítě</h3>
        <span>klepněte na prvek pro detail</span>
      </header>
      <div className="net-chips" data-testid="network-topo-summary">
        <Pill tone={slow_links ? 'crit' : 'neutral'} dot>
          Linky 100 Mb/s <b>{slow_links}</b>
        </Pill>
        <Pill tone="neutral" dot>
          Mesh <b>{mesh}</b>
        </Pill>
        {assumed > 0 && (
          <Pill tone="neutral">
            Předpoklad <b>{assumed}</b>
          </Pill>
        )}
      </div>
      {phone ? (
        <PhoneTree graph={graph} onOpen={onOpen} snap={snap} />
      ) : (
        <DesktopMap graph={graph} onOpen={onOpen} snap={snap} />
      )}
      <footer className="net-topo-legend" data-testid="network-topo-legend">
        <span data-type="wired">kabel</span>
        <span data-type="wired" data-tone="slow">
          100 Mb/s (umí víc)
        </span>
        <span data-type="mesh">mesh</span>
        <span data-type="wireless">Wi-Fi</span>
        <span data-type="wired" data-assumed="true">
          předpoklad
        </span>
        <span data-problem="warn">varování</span>
        <span data-problem="crit">problém</span>
        {graph.meta.source === 'ha+unifi' ? (
          <small data-testid="network-topo-source">
            Podle HA a UniFi: porty, rychlosti linek a signál přímo z řadiče UniFi; připojení
            switchů k bráně zůstává předpoklad (brána není UniFi).
          </small>
        ) : (
          <small data-testid="network-topo-source">
            Podle Home Assistantu: rodiče AP a mesh přesně; připojení switchů k bráně a kabelových
            zařízení je předpoklad (brána není UniFi). Porty, rychlosti a signál jen tam, kde jsou
            jisté.
          </small>
        )}
      </footer>
    </Card>
  );
}
