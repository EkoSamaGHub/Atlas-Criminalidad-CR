import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import ProvinceLocator from "@/components/ProvinceLocator";
import { VerdictBadge } from "@/components/Verdict";
import { getAllCantons, getCantonProfile } from "@/lib/facts";
import { CRIMES, OIJ_CRIMES, joinList, yearsLabel } from "@/lib/crimes";

type Params = Promise<{ canton: string }>;

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllCantons().map((c) => ({ canton: c.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { canton } = await params;
  const p = getCantonProfile(canton);
  if (!p) return {};
  return {
    title: `${p.ref.name}: la seguridad distrito por distrito`,
    description: `Cómo se comparan los ${p.ref.districts.length} distritos de ${p.ref.name} (${p.ref.province}) con un distrito típico de Costa Rica en robos, hurtos, homicidios y violaciones.`,
  };
}

function Distribution({ above, near, below }: { above: number; near: number; below: number }) {
  const parts = [
    { n: above, cls: "bg-above" },
    { n: near, cls: "bg-near" },
    { n: below, cls: "bg-below" },
  ].filter((p) => p.n > 0);
  return (
    <div aria-hidden className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-sunk">
      {parts.map((p) => (
        <div key={p.cls} className={p.cls} style={{ flexGrow: p.n }} />
      ))}
    </div>
  );
}

export default async function CantonPage({ params }: { params: Params }) {
  const { canton } = await params;
  const p = getCantonProfile(canton);
  if (!p) notFound();
  const n = p.ref.districts.length;

  const yearGroups = new Map<string, string[]>();
  for (const s of p.summary) {
    const label = yearsLabel(s.years);
    if (!label) continue;
    yearGroups.set(label, [...(yearGroups.get(label) ?? []), CRIMES[s.crime].plural]);
  }
  const yearsNote = [...yearGroups.entries()]
    .map(([label, crimes]) => `${joinList(crimes)}: ${label.includes(" a ") ? `promedio de ${label}` : label}`)
    .join(". ");

  return (
    <>
      <PageHeader
        crumbs={[
          { href: "/mi-zona", label: "Mi zona" },
          { href: `/provincias/${p.ref.provinceSlug}`, label: p.ref.province },
          { label: p.ref.name },
        ]}
        title={p.ref.name}
        sub={`Cantón de ${p.ref.province} · ${n} ${n === 1 ? "distrito" : "distritos"}`}
        aside={<ProvinceLocator slug={p.ref.provinceSlug} name={p.ref.province} className="w-40" />}
      />

      <section className="wrap py-10 md:py-14" aria-labelledby="resumen">
        <h2 id="resumen" className="text-2xl font-extrabold tracking-[-0.02em]">
          En resumen
        </h2>
        <ul className="mt-6 grid gap-x-12 gap-y-7 md:grid-cols-2">
          {p.summary.map((s) => {
            const info = CRIMES[s.crime];
            return (
              <li key={s.crime}>
                <h3 className="font-bold">{info.name}</h3>
                <p className="mt-1 text-lg leading-snug">
                  {s.total === 0
                    ? "No hay datos confiables."
                    : s.above === 0
                      ? `Ninguno de sus ${s.total} distritos tiene más ${info.plural} que un distrito típico del país.`
                      : `${s.above} de ${s.total} ${s.total === 1 ? "distrito tiene" : "distritos tienen"} más ${info.plural} que un distrito típico del país.`}
                </p>
                {s.total > 0 && (
                  <div className="mt-3">
                    <Distribution above={s.above} near={s.near} below={s.below} />
                    <p className="mt-1.5 flex flex-wrap gap-x-4 text-sm text-ink-2">
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden className="size-2.5 rounded-full bg-above" /> {s.above} más alto
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden className="size-2.5 rounded-full bg-near" /> {s.near} parecido
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden className="size-2.5 rounded-full bg-below" /> {s.below} más bajo
                      </span>
                    </p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {yearsNote && (
          <p className="mt-8 max-w-3xl text-sm text-ink-2">
            Años usados: {yearsNote}. Usamos el año más reciente sin errores para los distritos.{" "}
            <Link href="/metodologia#datos-dudosos" className="link">
              ¿Por qué estos años?
            </Link>
          </p>
        )}
      </section>

      <section className="wrap pb-6" aria-labelledby="distritos">
        <h2 id="distritos" className="text-2xl font-extrabold tracking-[-0.02em]">
          Sus distritos, comparados con el país
        </h2>
        <p className="mt-2 max-w-3xl text-ink-2">
          Cada distrito se compara con un distrito típico de Costa Rica: la mitad de los distritos del país tiene más casos y
          la otra mitad, menos. Toque un distrito para ver el detalle y cómo ha cambiado con los años.
        </p>

        <ul className="mt-6 border-y border-line">
          <li
            aria-hidden
            className="hidden grid-cols-[minmax(10rem,1.4fr)_repeat(4,minmax(0,1fr))] gap-4 border-b border-line-strong py-3 text-sm font-bold text-ink-2 md:grid"
          >
            <span>Distrito</span>
            {OIJ_CRIMES.map((c) => (
              <span key={c}>{CRIMES[c].name}</span>
            ))}
          </li>
          {p.rows.map(({ district, cells }) => (
            <li
              key={district.id}
              className="grid gap-x-4 gap-y-3 border-b border-line py-4 last:border-b-0 md:grid-cols-[minmax(10rem,1.4fr)_repeat(4,minmax(0,1fr))] md:items-center"
            >
              <Link
                href={`/mi-zona/${district.cantonSlug}/${district.slug}`}
                className="group flex items-center gap-1 text-lg font-bold text-ink md:text-base"
              >
                <span className="group-hover:underline">{district.name}</span>
                <ChevronRight aria-hidden className="size-4 text-ink-3 group-hover:text-ink" />
              </Link>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:contents">
                {OIJ_CRIMES.map((c) => {
                  const cell = cells[c];
                  return (
                    <div key={c} className="flex flex-col items-start gap-1">
                      <span className="text-xs text-ink-2 md:sr-only">{CRIMES[c].name}</span>
                      {cell ? <VerdictBadge verdict={cell.verdict} /> : <span className="text-sm text-ink-3">Sin datos</span>}
                    </div>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {p.neighbors.length > 0 && (
        <section className="wrap py-10" aria-labelledby="otros">
          <h2 id="otros" className="text-lg font-bold">
            Otros cantones de {p.ref.province}
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {p.neighbors.map((c) => (
              <li key={c.slug}>
                <Link
                  href={`/mi-zona/${c.slug}`}
                  className="inline-flex min-h-10 items-center rounded-full border border-line bg-surface px-3.5 text-sm hover:border-brand-600 hover:text-brand-700"
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
