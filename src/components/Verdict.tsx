import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, Equal, Minus, TriangleAlert } from "lucide-react";
import type { Tone, Verdict, VerdictKey } from "@/lib/crimes";
import { fmtRate } from "@/lib/crimes";

const TONE_CHIP: Record<Tone, string> = {
  above: "bg-above-bg text-above-ink",
  below: "bg-below-bg text-below-ink",
  near: "bg-near-bg text-ink-2",
};

export const TONE_FILL: Record<Tone, string> = {
  above: "bg-above",
  below: "bg-below",
  near: "bg-near",
};

const ICONS: Record<VerdictKey, typeof ArrowUp> = {
  "much-higher": ChevronsUp,
  higher: ArrowUp,
  similar: Equal,
  lower: ArrowDown,
  "much-lower": ChevronsDown,
  none: Minus,
};

/** Arrow + short word. Color is never the only signal. */
export function VerdictBadge({ verdict, long = false }: { verdict: Verdict; long?: boolean }) {
  const Icon = ICONS[verdict.key];
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pl-1.5 pr-2.5 text-sm font-bold ${TONE_CHIP[verdict.tone]}`}
    >
      <Icon aria-hidden className="size-4 shrink-0" strokeWidth={2.75} />
      {long ? verdict.label : verdict.short}
    </span>
  );
}

export function DoubtBadge({ label = "Dato dudoso" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-warn-bg py-0.5 pl-1.5 pr-2.5 text-sm font-bold text-warn-ink">
      <TriangleAlert aria-hidden className="size-4 shrink-0 text-warn-ink" strokeWidth={2.5} />
      {label}
    </span>
  );
}

/**
 * Two bars on the same scale: this place vs. what it is compared with
 * (the country average, or a typical district).
 * Purely visual; the numbers are also in the text next to it.
 */
export function CompareBars({
  placeLabel,
  value,
  reference,
  referenceLabel = "Promedio del país",
  tone,
}: {
  placeLabel: string;
  value: number;
  reference: number;
  referenceLabel?: string;
  tone: Tone;
}) {
  const max = Math.max(value, reference) || 1;
  const rows = [
    { label: placeLabel, value, fill: TONE_FILL[tone], strong: true },
    { label: referenceLabel, value: reference, fill: "bg-country", strong: false },
  ];
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className={r.strong ? "font-bold text-ink" : "text-ink-2"}>{r.label}</span>
            <span className={`num ${r.strong ? "font-bold text-ink" : "text-ink-2"}`}>{fmtRate(r.value)}</span>
          </div>
          <div className="mt-1 h-2.5 rounded-full bg-sunk">
            <div
              className={`h-full rounded-full ${r.fill}`}
              style={{ width: `${Math.max((r.value / max) * 100, r.value > 0 ? 1.2 : 0)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
