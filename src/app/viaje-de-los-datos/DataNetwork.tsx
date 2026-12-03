// The whole data journey as a layered network: each column is a step, each dot a
// group of rows, and each line is as thick as the number of rows that really
// move along it. Small dots travel along the lines to show the direction of the
// flow; they are decoration only and stop when the reader asks for less motion.

import { fmtNumber } from "@/lib/crimes";

export type NodeKind = "normal" | "out" | "warn" | "dead";

export interface NetNode {
  id: string;
  layer: number;
  y: number;
  /** Rows in this group (sets the dot size). */
  value: number;
  title: string;
  sub: string;
  kind?: NodeKind;
  /** Short line under the dot. */
  note?: string;
}

export interface NetEdge {
  from: string;
  to: string;
  rows: number;
  kind?: "normal" | "warn" | "dead";
}

const W = 1088;
const H = 560;
const PAD_X = 95;
const X = (layer: number, layers: number) => PAD_X + (layer * (W - 2 * PAD_X)) / (layers - 1);

const NODE_FILL: Record<NodeKind, string> = {
  normal: "var(--color-brand-700)",
  out: "var(--color-brand-900)",
  warn: "var(--color-warn)",
  dead: "var(--color-surface)",
};

const EDGE_STYLE = {
  normal: { stroke: "var(--color-brand-600)", opacity: 0.22, dot: "var(--color-brand-800)" },
  warn: { stroke: "var(--color-warn)", opacity: 0.5, dot: "var(--color-warn-ink)" },
  dead: { stroke: "var(--color-country)", opacity: 0.4, dot: "var(--color-ink-3)" },
} as const;

export default function DataNetwork({
  layers,
  nodes,
  edges,
  title,
  desc,
}: {
  layers: string[];
  nodes: NetNode[];
  edges: NetEdge[];
  title: string;
  desc: string;
}) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const maxNode = Math.max(...nodes.map((n) => n.value), 1);
  const maxEdge = Math.max(...edges.map((e) => e.rows), 1);
  const radius = (v: number) => 7 + 17 * Math.sqrt(Math.max(v, 0) / maxNode);
  const width = (rows: number) => (rows > 0 ? Math.max(1.5, (26 * rows) / maxEdge) : 1.25);
  const pos = (n: NetNode) => ({ x: X(n.layer, layers.length), y: n.y, r: radius(n.value) });

  const paths = edges.map((e, i) => {
    const a = pos(byId.get(e.from)!);
    const b = pos(byId.get(e.to)!);
    const dx = (b.x - a.x) / 2;
    const d = `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
    const length = Math.hypot(b.x - a.x, b.y - a.y) * 1.08;
    return { e, i, d, length, style: EDGE_STYLE[e.kind ?? "normal"] };
  });

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full min-w-[60rem]"
      role="img"
      aria-labelledby="red-titulo red-desc"
    >
      <title id="red-titulo">{title}</title>
      <desc id="red-desc">{desc}</desc>

      {/* Steps */}
      <g fontSize={14} fontWeight={700} fill="var(--color-ink-2)" textAnchor="middle">
        {layers.map((l, i) => (
          <text key={l} x={X(i, layers.length)} y={24}>
            {i + 1}. {l}
          </text>
        ))}
      </g>

      {/* Lines */}
      <g fill="none" strokeLinecap="round">
        {paths.map(({ e, i, d, style }) => (
          <path
            key={i}
            d={d}
            stroke={style.stroke}
            strokeOpacity={style.opacity}
            strokeWidth={width(e.rows)}
            strokeDasharray={e.rows > 0 ? undefined : "4 5"}
          />
        ))}
      </g>

      {/* Rows on the move */}
      <g aria-hidden className="flow-dot">
        {paths
          .filter(({ e }) => e.rows > 0)
          .flatMap(({ e, i, d, length, style }) => {
            const count = Math.min(7, Math.max(1, Math.round(e.rows / 3000)));
            const dur = Math.max(2.2, length / 70);
            return Array.from({ length: count }, (_, k) => (
              <circle key={`${i}-${k}`} r={e.rows >= 3000 ? 3.2 : 2.4} fill={style.dot}>
                <animateMotion dur={`${dur.toFixed(2)}s`} begin={`${(-(k * dur) / count).toFixed(2)}s`} repeatCount="indefinite" path={d} />
              </circle>
            ));
          })}
      </g>

      {/* Groups of rows */}
      <g>
        {nodes.map((n) => {
          const p = pos(n);
          const kind = n.kind ?? "normal";
          return (
            <circle
              key={n.id}
              cx={p.x}
              cy={p.y}
              r={p.r}
              fill={NODE_FILL[kind]}
              stroke={kind === "dead" ? "var(--color-line-strong)" : "var(--color-surface)"}
              strokeWidth={kind === "dead" ? 2 : 3}
              strokeDasharray={kind === "dead" ? "3 3" : undefined}
            />
          );
        })}
      </g>

      {/* Labels, with a halo so lines never cover them */}
      <g textAnchor="middle" paintOrder="stroke" stroke="var(--color-surface)" strokeWidth={5} strokeLinejoin="round">
        {nodes.map((n) => {
          const p = pos(n);
          return (
            <g key={n.id}>
              <text x={p.x} y={p.y - p.r - 26} fontSize={16} fontWeight={700} fill="var(--color-ink)">
                {n.title}
              </text>
              <text x={p.x} y={p.y - p.r - 9} fontSize={13} fill="var(--color-ink-2)">
                {n.sub}
              </text>
              {n.note && (
                <text x={p.x} y={p.y + p.r + 19} fontSize={13} fontWeight={700} fill="var(--color-warn-ink)">
                  {n.note}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/** The same network as rows of a table, for screen readers and for checking the numbers. */
export function NetworkTable({ nodes, edges }: { nodes: NetNode[]; edges: NetEdge[] }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const name = (id: string) => {
    const n = byId.get(id)!;
    return `${n.title} ${n.sub}`;
  };
  return (
    <table className="w-full border-collapse text-left text-sm">
      <caption className="sr-only">Cuántas filas pasan de un paso al siguiente</caption>
      <thead className="text-ink-2">
        <tr className="border-b border-line-strong">
          <th scope="col" className="py-2 pr-4 font-bold">
            Desde
          </th>
          <th scope="col" className="py-2 pr-4 font-bold">
            Hacia
          </th>
          <th scope="col" className="py-2 text-right font-bold">
            Filas
          </th>
        </tr>
      </thead>
      <tbody>
        {edges.map((e) => (
          <tr key={`${e.from}-${e.to}`} className="border-b border-line">
            <td className="py-2 pr-4">{name(e.from)}</td>
            <td className="py-2 pr-4">{name(e.to)}</td>
            <td className="num py-2 text-right">{e.rows > 0 ? fmtNumber(e.rows) : "ninguna"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
