"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmtRate } from "@/lib/crimes";

export interface TrendPoint {
  year: number;
  value: number | null;
  doubtful: boolean;
  reason?: string;
}

export interface TrendSeries {
  label: string;
  kind: "place" | "country";
  points: TrendPoint[];
}

interface Props {
  series: TrendSeries[];
  /** Accessible summary of what the chart shows. */
  label: string;
  height?: number;
  compact?: boolean;
  /** Show a data table under the chart (default: on for full charts). */
  table?: boolean;
}

const COLOR = { place: "var(--color-place)", country: "var(--color-country)" } as const;

function niceStep(max: number, target: number) {
  const raw = max / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

function LineSwatch({ kind }: { kind: TrendSeries["kind"] }) {
  return (
    <svg width="22" height="10" aria-hidden className="shrink-0">
      <line x1="1" x2="21" y1="5" y2="5" stroke={COLOR[kind]} strokeWidth={kind === "place" ? 3 : 2.5} strokeLinecap="round" />
    </svg>
  );
}

export default function TrendChart({ series, label, height, compact = false, table }: Props) {
  const showTable = table ?? !compact;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(compact ? 240 : 600);
  const [active, setActive] = useState<number | null>(null);
  const [viaKeyboard, setViaKeyboard] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      if (w > 0) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const years = useMemo(
    () =>
      [...new Set(series.flatMap((s) => s.points.filter((p) => p.value !== null).map((p) => p.year)))].sort(
        (a, b) => a - b,
      ),
    [series],
  );

  const { yMax, ticks } = useMemo(() => {
    const trusted = series.flatMap((s) => s.points.filter((p) => !p.doubtful && p.value !== null).map((p) => p.value!));
    const all = series.flatMap((s) => s.points.filter((p) => p.value !== null).map((p) => p.value!));
    const base = (trusted.length ? Math.max(...trusted) : Math.max(...all, 0)) || 1;
    const step = niceStep(base * 1.08, compact ? 2 : 4);
    const top = Math.max(step, Math.ceil((base * 1.08) / step) * step);
    const t: number[] = [];
    for (let v = 0; v <= top + step * 1e-6; v += step) t.push(v);
    return { yMax: top, ticks: t };
  }, [series, compact]);

  const directLabels = !compact && width >= 540;
  const H = height ?? (compact ? 60 : 250);
  const pad = compact
    ? { l: 5, r: 5, t: 8, b: 6 }
    : { l: 46, r: directLabels ? 112 : 16, t: 26, b: 30 };
  const innerW = Math.max(width - pad.l - pad.r, 10);
  const innerH = H - pad.t - pad.b;
  const minYear = years[0] ?? 0;
  const maxYear = years[years.length - 1] ?? 1;
  const x = (yr: number) => pad.l + (maxYear === minYear ? innerW / 2 : ((yr - minYear) / (maxYear - minYear)) * innerW);
  const y = (v: number) => pad.t + innerH - (Math.min(v, yMax) / yMax) * innerH;

  const ordered = [...series].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "country" ? -1 : 1));
  const drawn = ordered.map((s) => {
    const pts = s.points.filter((p) => p.value !== null).sort((a, b) => a.year - b.year);
    const segs = pts.slice(0, -1).map((a, i) => {
      const b = pts[i + 1];
      return { key: `${a.year}-${b.year}`, x1: x(a.year), y1: y(a.value!), x2: x(b.year), y2: y(b.value!), dashed: a.doubtful || b.doubtful };
    });
    return { s, pts, segs };
  });

  // End-of-line labels, nudged apart so they never overlap.
  const ends = directLabels
    ? drawn
        .filter((d) => d.pts.length)
        .map((d) => {
          const last = d.pts[d.pts.length - 1];
          return { label: d.s.label, kind: d.s.kind, x: x(last.year) + 10, y: y(last.value!) };
        })
        .sort((a, b) => a.y - b.y)
    : [];
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;

  const yearStep = innerW / Math.max(years.length - 1, 1) < 42 ? 2 : 1;
  const pointAt = (s: TrendSeries, yr: number) => s.points.find((p) => p.year === yr && p.value !== null);
  const anyDoubt = series.some((s) => s.points.some((p) => p.doubtful && p.value !== null));

  function nearestYear(clientX: number) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !years.length) return null;
    const px = clientX - rect.left;
    let best = years[0];
    for (const yr of years) if (Math.abs(x(yr) - px) < Math.abs(x(best) - px)) best = yr;
    return best;
  }

  function onKey(e: React.KeyboardEvent) {
    if (!years.length) return;
    const i = active === null ? years.length - 1 : years.indexOf(active);
    let next: number | null = null;
    if (e.key === "ArrowRight") next = years[Math.min(i + 1, years.length - 1)];
    if (e.key === "ArrowLeft") next = years[Math.max(i - 1, 0)];
    if (e.key === "Home") next = years[0];
    if (e.key === "End") next = years[years.length - 1];
    if (e.key === "Escape") {
      setActive(null);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      setViaKeyboard(true);
      setActive(next);
    }
  }

  const tipLeft = active !== null && x(active) < width / 2;
  const doubtNotes =
    active === null
      ? []
      : series
          .map((s) => ({ s, p: pointAt(s, active) }))
          .filter((d) => d.p?.doubtful)
          .map((d) => d.p!.reason)
          .filter((r, i, arr): r is string => !!r && arr.indexOf(r) === i);

  const liveText =
    active === null
      ? ""
      : `${active}: ` +
        series
          .map((s) => {
            const p = pointAt(s, active);
            return `${s.label}, ${p ? fmtRate(p.value!) : "sin dato"}${p?.doubtful ? " (dato dudoso)" : ""}`;
          })
          .join("; ");

  return (
    <div ref={wrapRef} className="relative w-full min-w-0">
      {!compact && (
        <ul className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
          {[...series]
            .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "place" ? -1 : 1))
            .map((s) => (
              <li key={s.label} className="flex items-center gap-2">
                <LineSwatch kind={s.kind} />
                {s.label}
              </li>
            ))}
          {anyDoubt && (
            <li className="flex items-center gap-2">
              <svg width="12" height="12" aria-hidden className="shrink-0">
                <circle cx="6" cy="6" r="4.5" fill="var(--color-surface)" stroke="var(--color-ink-2)" strokeWidth="2" />
              </svg>
              Dato dudoso
            </li>
          )}
        </ul>
      )}

      <div
        tabIndex={0}
        role="group"
        aria-label={`${label}. Use las flechas izquierda y derecha para recorrer los años.`}
        onKeyDown={onKey}
        onFocus={() => {
          setViaKeyboard(true);
          if (active === null && years.length) setActive(years[years.length - 1]);
        }}
        onBlur={() => {
          setActive(null);
          setViaKeyboard(false);
        }}
        className="relative rounded-md"
      >
        <svg
          ref={svgRef}
          width={width}
          height={H}
          role="img"
          aria-label={label}
          className="block max-w-full select-none overflow-visible"
          onPointerDown={(e) => setActive(nearestYear(e.clientX))}
          onPointerMove={(e) => {
            setViaKeyboard(false);
            setActive(nearestYear(e.clientX));
          }}
          onPointerLeave={() => !viaKeyboard && setActive(null)}
        >
          {!compact &&
            ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={pad.l + innerW} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} />
                <text x={pad.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fill="var(--color-ink-3)" fontSize={12} className="num">
                  {fmtRate(t)}
                </text>
              </g>
            ))}
          {compact && (
            <line x1={pad.l} x2={pad.l + innerW} y1={pad.t + innerH} y2={pad.t + innerH} stroke="var(--color-line)" strokeWidth={1} />
          )}
          {!compact &&
            years.map((yr, i) =>
              i % yearStep === 0 || i === years.length - 1 ? (
                <text key={yr} x={x(yr)} y={H - 9} textAnchor="middle" fill="var(--color-ink-3)" fontSize={12} className="num">
                  {yr}
                </text>
              ) : null,
            )}

          {active !== null && (
            <line x1={x(active)} x2={x(active)} y1={pad.t - 4} y2={pad.t + innerH} stroke="var(--color-ink-3)" strokeWidth={1} />
          )}

          {drawn.map(({ s, segs }) =>
            segs.map((g) => (
              <line
                key={`${s.label}-${g.key}`}
                x1={g.x1}
                y1={g.y1}
                x2={g.x2}
                y2={g.y2}
                stroke={COLOR[s.kind]}
                strokeWidth={s.kind === "place" ? 2.75 : 2}
                strokeDasharray={g.dashed ? "3 5" : undefined}
                strokeLinecap="round"
              />
            )),
          )}

          {drawn.map(({ s, pts }) =>
            pts.map((p) => {
              const cx = x(p.year);
              const off = p.value! > yMax;
              const r = compact ? 3 : s.kind === "place" ? 4.5 : 3.75;
              if (off) {
                const top = pad.t - 2;
                return (
                  <g key={`${s.label}-${p.year}`}>
                    <path d={`M${cx - 5} ${top + 4}L${cx} ${top - 5}L${cx + 5} ${top + 4}Z`} fill="var(--color-surface)" stroke={COLOR[s.kind]} strokeWidth={2} strokeLinejoin="round" />
                    {!compact && s.kind === "place" && (
                      <text
                        x={cx < pad.l + 70 ? cx + 9 : cx - 9}
                        y={top - 6}
                        textAnchor={cx < pad.l + 70 ? "start" : "end"}
                        fontSize={12}
                        fontWeight={700}
                        fill="var(--color-warn-ink)"
                        className="num"
                      >
                        {fmtRate(p.value!)} ↑
                      </text>
                    )}
                  </g>
                );
              }
              const isActive = active === p.year;
              return (
                <circle
                  key={`${s.label}-${p.year}`}
                  cx={cx}
                  cy={y(p.value!)}
                  r={isActive ? r + 1.5 : r}
                  fill={p.doubtful ? "var(--color-surface)" : COLOR[s.kind]}
                  stroke={p.doubtful ? COLOR[s.kind] : "var(--color-surface)"}
                  strokeWidth={p.doubtful ? 2 : 1.5}
                />
              );
            }),
          )}

          {ends.map((e) => (
            <text key={e.label} x={e.x} y={e.y} dy="0.32em" fontSize={13} fontWeight={e.kind === "place" ? 700 : 400} fill={e.kind === "place" ? "var(--color-ink)" : "var(--color-ink-2)"}>
              {e.label.length > 16 ? `${e.label.slice(0, 15)}…` : e.label}
            </text>
          ))}
        </svg>

        {active !== null && (
          <div
            className="pointer-events-none absolute z-10 w-max max-w-[17rem] rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-sm"
            style={{
              top: compact ? -4 : pad.t,
              ...(tipLeft ? { left: x(active) + 12 } : { right: width - x(active) + 12 }),
            }}
          >
            <p className="font-bold text-ink">{active}</p>
            {series.map((s) => {
              const p = pointAt(s, active);
              return (
                <p key={s.label} className="mt-0.5 flex items-center gap-2">
                  <LineSwatch kind={s.kind} />
                  <span className="text-ink-2">{s.label}</span>
                  <span className="num ml-auto pl-3 font-bold text-ink">
                    {p ? fmtRate(p.value!) : "sin dato"}
                    {p?.doubtful ? " *" : ""}
                  </span>
                </p>
              );
            })}
            {doubtNotes.length > 0 && (
              <p className="mt-1.5 border-t border-line pt-1.5 text-xs text-warn-ink">
                * Dato dudoso. {doubtNotes[0]}
              </p>
            )}
          </div>
        )}
      </div>

      <p className="sr-only" aria-live="polite">
        {viaKeyboard ? liveText : ""}
      </p>

      {showTable && (
        <details className="group mt-3 text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand-700 hover:underline">
            Ver los datos en una tabla
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[18rem] border-collapse text-left">
              <thead>
                <tr className="border-b border-line-strong text-ink-2">
                  <th scope="col" className="py-1.5 pr-4 font-bold">
                    Año
                  </th>
                  {series.map((s) => (
                    <th key={s.label} scope="col" className="py-1.5 pr-4 text-right font-bold">
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {years.map((yr) => (
                  <tr key={yr} className="border-b border-line">
                    <th scope="row" className="num py-1.5 pr-4 font-normal text-ink-2">
                      {yr}
                    </th>
                    {series.map((s) => {
                      const p = pointAt(s, yr);
                      return (
                        <td key={s.label} className="num py-1.5 pr-4 text-right">
                          {p ? fmtRate(p.value!) : "–"}
                          {p?.doubtful && <span className="ml-1 font-bold text-warn-ink">(dudoso)</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
