import { MAP_HEIGHT, MAP_WIDTH, PROVINCE_SHAPES } from "@/lib/geo-paths";

/** Small map of Costa Rica with one province highlighted. */
export default function ProvinceLocator({ slug, name, className }: { slug: string; name: string; className?: string }) {
  return (
    <figure className={className}>
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className="h-auto w-full" role="img" aria-label={`Ubicación: provincia de ${name}`}>
        {Object.entries(PROVINCE_SHAPES).map(([key, s]) => (
          <path
            key={key}
            d={s.d}
            fill={key === slug ? "var(--color-brand-700)" : "var(--color-sunk)"}
            stroke={key === slug ? "var(--color-brand-900)" : "var(--color-line-strong)"}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        ))}
      </svg>
      <figcaption className="mt-1 text-center text-xs text-ink-3">Provincia de {name}</figcaption>
    </figure>
  );
}
