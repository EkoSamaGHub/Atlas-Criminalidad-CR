// Small pictures for each step of the data journey. Each one is drawn from real
// numbers passed in by the page, and says in text what it shows.

import { fmtNumber } from "@/lib/crimes";
import type { RankPicture } from "@/lib/facts";

/** One square per file read, grouped by what came out of it. */
export function FileWaffle({ groups }: { groups: { label: string; count: number; cls: string }[] }) {
  const squares = groups.flatMap((g) => Array.from({ length: g.count }, () => g.cls));
  return (
    <figure>
      <div
        role="img"
        aria-label={groups.map((g) => `${g.count} ${g.label}`).join(", ")}
        className="grid grid-cols-[repeat(18,minmax(0,1fr))] gap-[3px] sm:gap-1"
      >
        {squares.map((cls, i) => (
          <span key={i} className={`aspect-square rounded-[3px] ${cls}`} />
        ))}
      </div>
      <figcaption className="mt-3">
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-2">
          {groups.map((g) => (
            <li key={g.label} className="flex items-center gap-2">
              <span aria-hidden className={`size-3.5 rounded-[3px] ${g.cls}`} />
              <span>
                <span className="num font-bold text-ink">{g.count}</span> {g.label}
              </span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

/**
 * Several inputs flowing into one node and out as one result, drawn like an
 * artificial neuron. Used for adding table columns and for joining spellings.
 */
function Converge({
  inputs,
  hub,
  output,
  label,
}: {
  inputs: { left: string; right: string }[];
  hub: React.ReactNode;
  output: React.ReactNode;
  label: string;
}) {
  const ROW = 44;
  const GAP = 8;
  const h = inputs.length * ROW + (inputs.length - 1) * GAP;
  // Side by side from small tablets up; stacked on phones, where the lines would leave no room for the words.
  return (
    <figure role="img" aria-label={label} className="grid items-center sm:grid-cols-[minmax(0,18rem)_3.5rem_minmax(0,1fr)]">
      <ul className="space-y-2">
        {inputs.map((p) => (
          <li
            key={p.left}
            className="flex h-11 items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 text-sm"
          >
            <span className="min-w-0 text-ink-2">{p.left}</span>
            <span className="num shrink-0 font-bold text-ink">{p.right}</span>
          </li>
        ))}
      </ul>
      <span aria-hidden className="ml-[1.3rem] h-5 w-0.5 bg-brand-600/60 sm:hidden" />
      <svg aria-hidden viewBox={`0 0 80 ${h}`} preserveAspectRatio="none" className="hidden w-full sm:block" style={{ height: h }}>
        {inputs.map((p, i) => {
          const y = i * (ROW + GAP) + ROW / 2;
          return (
            <path
              key={p.left}
              d={`M0,${y} C40,${y} 40,${h / 2} 80,${h / 2}`}
              fill="none"
              stroke="var(--color-brand-600)"
              strokeOpacity={0.6}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </svg>
      <div className="flex min-w-0 items-center gap-2.5 sm:pl-1">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-700 text-lg font-bold text-white">
          {hub}
        </span>
        <span className="min-w-0 rounded-lg bg-brand-100 px-3 py-2 leading-tight">{output}</span>
      </div>
    </figure>
  );
}

/** Several numbers added into one: table columns (rates, 2 decimals) or case counts (digits 0). */
export function SumNeuron({
  parts,
  total,
  result,
  digits = 2,
}: {
  parts: { label: string; value: number }[];
  total: number;
  result: string;
  digits?: number;
}) {
  return (
    <Converge
      label={`${parts.map((p) => `${p.label} ${fmtNumber(p.value, digits)}`).join(" más ")} da ${result}: ${fmtNumber(total, digits)}`}
      inputs={parts.map((p) => ({ left: p.label, right: fmtNumber(p.value, digits) }))}
      hub="Σ"
      output={
        <>
          <span className="block text-sm text-ink-2">{result}</span>
          <span className="num text-lg font-bold text-ink">{fmtNumber(total, digits)}</span>
        </>
      }
    />
  );
}

/** Spellings of one district joined into a single name. */
export function MergeNames({ name, canton, variants }: { name: string; canton: string; variants: { text: string; rows: number }[] }) {
  const rows = variants.reduce((s, v) => s + v.rows, 0);
  return (
    <Converge
      label={`${variants.map((v) => `«${v.text}», ${v.rows} filas`).join("; ")}: se unen en ${name}, de ${canton}, con ${rows} filas`}
      inputs={variants.map((v) => ({ left: v.text, right: `${fmtNumber(v.rows)} filas` }))}
      hub="="
      output={
        <>
          <span className="block font-bold text-ink">{name}</span>
          <span className="block text-sm text-ink-2">
            {canton} · <span className="num">{fmtNumber(rows)}</span> filas
          </span>
        </>
      }
    />
  );
}

/** The district order check: each line is a district, from its usual place to its place in one year. */
export function RankPanels({ pictures, crimePlural }: { pictures: RankPicture[]; crimePlural: string }) {
  const W = 300;
  const H = 320;
  const TOP = 34;
  const BOTTOM = H - 22;
  const L = 64;
  const R = W - 64;
  const y = (rank: number) => BOTTOM - rank * (BOTTOM - TOP);
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {pictures.map((p) => {
        const color = p.doubtful ? "var(--color-warn-ink)" : "var(--color-brand-700)";
        const score = p.rho === null ? null : fmtNumber(p.rho, 2);
        return (
          <figure key={p.year} className="rounded-xl border border-line bg-surface p-4">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-auto w-full"
              role="img"
              aria-label={`${p.year}: ${p.doubtful ? "el orden de los distritos no se parece" : "el orden de los distritos se parece"} al de los otros años${score ? ` (parecido ${score})` : ""}.`}
            >
              <g fontSize={15} fill="var(--color-ink-2)" textAnchor="middle">
                <text x={L} y={16}>
                  Otros años
                </text>
                <text x={R} y={16} fontWeight={700} fill="var(--color-ink)">
                  {p.year}
                </text>
              </g>
              <line x1={L} x2={L} y1={TOP} y2={BOTTOM} stroke="var(--color-line-strong)" />
              <line x1={R} x2={R} y1={TOP} y2={BOTTOM} stroke="var(--color-line-strong)" />
              <g fontSize={13} fill="var(--color-ink-3)" textAnchor="end">
                <text x={L - 8} y={TOP + 4}>
                  más
                </text>
                <text x={L - 8} y={BOTTOM + 4}>
                  menos
                </text>
              </g>
              <g fill="none" stroke={color} strokeOpacity={0.55} strokeWidth={1.5}>
                {p.pairs.map(([a, b], i) => (
                  <line key={i} x1={L} y1={y(a)} x2={R} y2={y(b)} />
                ))}
              </g>
              <g fill={color}>
                {p.pairs.map(([a, b], i) => (
                  <g key={i}>
                    <circle cx={L} cy={y(a)} r={2.6} />
                    <circle cx={R} cy={y(b)} r={2.6} />
                  </g>
                ))}
              </g>
            </svg>
            <figcaption className="mt-2 text-sm">
              <span className={`font-bold ${p.doubtful ? "text-warn-ink" : "text-ink"}`}>
                {p.doubtful ? "No se parece" : "Se parece"}
                {score ? ` (${score})` : ""}.
              </span>{" "}
              <span className="text-ink-2">
                {p.doubtful
                  ? `Los distritos con más ${crimePlural} quedan en cualquier lugar: la tabla de ${p.year} se marca como dudosa.`
                  : `Algunas líneas se cruzan un poco, pero los distritos con más ${crimePlural} siguen arriba y los que tienen menos, abajo.`}
              </span>
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}
