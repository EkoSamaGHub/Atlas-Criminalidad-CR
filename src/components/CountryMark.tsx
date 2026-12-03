import { OUTLINE_PATH, OUTLINE_SIZE } from "@/lib/geo-paths";

/** Small silhouette of Costa Rica, drawn from the province map. */
export default function CountryMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${OUTLINE_SIZE.width} ${OUTLINE_SIZE.height}`}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d={OUTLINE_PATH} fill="currentColor" stroke="currentColor" strokeWidth={0.25} strokeLinejoin="round" />
    </svg>
  );
}
