import Link from "next/link";
import { ChevronRight } from "lucide-react";

export interface Crumb {
  href?: string;
  label: string;
}

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Ruta" className="text-sm text-ink-2">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1">
        {items.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex items-center gap-1">
            {i > 0 && <ChevronRight aria-hidden className="size-3.5 text-ink-3" />}
            {c.href ? (
              <Link href={c.href} className="rounded underline decoration-line-strong underline-offset-4 hover:text-ink hover:decoration-ink">
                {c.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-ink">
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function PageHeader({
  crumbs,
  title,
  sub,
  aside,
  children,
}: {
  crumbs?: Crumb[];
  title: string;
  sub?: React.ReactNode;
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="wrap flex items-start justify-between gap-8 pb-9 pt-7 md:pb-11 md:pt-9">
        <div className="min-w-0 max-w-3xl flex-1">
          {crumbs && <Breadcrumbs items={crumbs} />}
          <h1 className="anim-rise mt-4 text-[clamp(2.1rem,1.6rem+2.4vw,3.25rem)] font-extrabold leading-[1.05] tracking-[-0.02em] text-ink">
            {title}
          </h1>
          {sub && <p className="mt-2 text-lg text-ink-2">{sub}</p>}
          {children}
        </div>
        {aside && <div className="hidden shrink-0 sm:block">{aside}</div>}
      </div>
    </header>
  );
}
