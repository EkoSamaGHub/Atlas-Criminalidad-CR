import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, Info, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import ProvinceLocator from "@/components/ProvinceLocator";
import TrendChart from "@/components/TrendChart";
import { CompareBars, VerdictBadge } from "@/components/Verdict";
import { PROVINCES, getProvinceProfile, type ProvinceCrime } from "@/lib/facts";
import { CRIMES, PER_10K, changeWords, fmtNumber, fmtRate, joinList } from "@/lib/crimes";

type Params = Promise<{ name: string }>;

export const dynamicParams = false;

export function generateStaticParams() {
  return PROVINCES.map((p) => ({ name: p.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { name } = await params;
  const p = getProvinceProfile(name);
  if (!p) return {};
  return { title: `${p.ref.name}: ¿qué tan segura es la provincia?`, description: p.lead };
}

function CrimeSection({ place, pc, level = 2 }: { place: string; pc: ProvinceCrime; level?: 2 | 3 }) {
  const info = CRIMES[pc.crime];
  const v = pc.vsNational;
  const ch = pc.latest?.change != null ? changeWords(pc.latest.change) : null;
  const H = level === 2 ? "h2" : "h3";
  return (
    <section id={pc.crime} aria-labelledby={`h-${pc.crime}`} className="scroll-mt-4 border-b border-line py-12 last:border-b-0">
      <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <H
          id={`h-${pc.crime}`}
          className={level === 2 ? "text-[clamp(1.5rem,1.3rem+0.8vw,2rem)] font-extrabold tracking-[-0.02em]" : "text-xl font-bold"}
        >
          {info.name}
        </H>
        {v && <VerdictBadge verdict={v.verdict} long={level === 2} />}
      </div>
      <div className="grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div>
          {v ? (
            <>
              <p className="text-lg leading-relaxed">
                En {v.year}, los distritos de {place} tuvieron en promedio <strong className="num">{fmtRate(v.value)}</strong>{" "}
                {info.plural} {PER_10K}. En todo el país, el promedio fue <span className="num">{fmtRate(v.national)}</span>
                {v.verdict.diff === "casi lo mismo" ? ": casi lo mismo." : `: aquí hay ${v.verdict.diff}.`}
              </p>
              {ch && pc.latest?.prevYear && (
                <p className="mt-2 text-ink-2">
                  Frente a {pc.latest.prevYear}, {ch.text}.
                </p>
              )}
              <div className="mt-6 max-w-md">
                <CompareBars placeLabel={place} value={v.value} reference={v.national} tone={v.verdict.tone} />
              </div>
            </>
          ) : (
            <p className="text-lg text-ink-2">No hay datos confiables recientes para comparar.</p>
          )}
          {pc.doubtfulYears.length > 0 && (
            <p className="mt-4 flex items-start gap-2 text-sm text-ink-2">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn-ink" />
              <span>
                Los datos de {joinList(pc.doubtfulYears.map(String))} parecen tener errores. Aparecen en el gráfico como dato dudoso.
              </span>
            </p>
          )}
          <p className="mt-5 text-sm text-ink-3">
            <span className="font-bold text-ink-2">Qué se cuenta: </span>
            {info.what}
          </p>
        </div>
        <div>
          <h3 className="mb-3 font-bold">Año por año</h3>
          <TrendChart
            height={level === 2 ? 250 : 210}
            label={`${info.name}: promedio de los distritos de ${place} y de todo el país, por año, ${PER_10K}`}
            series={[
              {
                label: place,
                kind: "place",
                points: pc.series.map((s) => ({ year: s.year, value: s.value, doubtful: s.doubtful, reason: s.reason })),
              },
              {
                label: "Promedio del país",
                kind: "country",
                points: pc.series.map((s) => ({ year: s.year, value: s.national, doubtful: s.nationalDoubtful })),
              },
            ]}
          />
        </div>
      </div>
    </section>
  );
}

export default async function ProvincePage({ params }: { params: Params }) {
  const { name } = await params;
  const p = getProvinceProfile(name);
  if (!p) notFound();
  const { ref } = p;

  return (
    <>
      <PageHeader
        crumbs={[{ href: "/mapa", label: "Mapa" }, { label: ref.name }]}
        title={ref.name}
        sub={`Provincia · ${fmtNumber(ref.population)} habitantes`}
        aside={<ProvinceLocator slug={ref.slug} name={ref.name} className="w-44" />}
      >
        <p className="mt-6 max-w-2xl text-xl leading-snug text-ink md:text-2xl">{p.lead}</p>
      </PageHeader>

      <nav aria-label="Resumen por delito" className="wrap pt-8">
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {p.crimes.map((pc) => (
            <li key={pc.crime}>
              <a href={`#${pc.crime}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3.5 hover:bg-sunk md:px-5">
                <span className="flex items-center gap-2 font-bold">
                  {CRIMES[pc.crime].name}
                  <ArrowDown aria-hidden className="size-4 text-ink-3" />
                </span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {pc.vsNational ? (
                    <>
                      <span className="hidden text-sm text-ink-2 sm:inline">
                        {pc.vsNational.verdict.detail} ({pc.vsNational.year})
                      </span>
                      <VerdictBadge verdict={pc.vsNational.verdict} />
                    </>
                  ) : (
                    <span className="text-sm text-ink-3">Sin datos confiables</span>
                  )}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="wrap">
        {p.crimes.map((pc) => (
          <CrimeSection key={pc.crime} place={ref.name} pc={pc} />
        ))}
      </div>

      <section className="wrap pb-4" aria-labelledby="msp">
        <details className="group rounded-xl border border-line bg-surface">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4">
            <span>
              <span id="msp" className="block text-lg font-bold">
                Intervenciones de la Fuerza Pública
              </span>
              <span className="block text-sm text-ink-2">Violencia doméstica, violencia contra las mujeres, drogas y armas</span>
            </span>
            <span className="shrink-0 text-sm font-bold text-brand-700 group-open:hidden">Mostrar</span>
            <span className="hidden shrink-0 text-sm font-bold text-brand-700 group-open:inline">Ocultar</span>
          </summary>
          <div className="border-t border-line px-5">
            <p className="mt-5 flex items-start gap-2 text-sm text-ink-2">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-3" />
              <span>
                Datos del Ministerio de Seguridad Pública. Tienen más errores que los del OIJ y cuentan el trabajo de la policía,
                no necesariamente cuántos delitos hubo.
              </span>
            </p>
            {p.msp.map((pc) => (
              <CrimeSection key={pc.crime} place={ref.name} pc={pc} level={3} />
            ))}
          </div>
        </details>
      </section>

      <section className="wrap py-10" aria-labelledby="cantones">
        <h2 id="cantones" className="text-2xl font-extrabold tracking-[-0.02em]">
          Cantones de {ref.name}
        </h2>
        <p className="mt-2 text-ink-2">Elija un cantón para ver sus distritos uno por uno.</p>
        <ul className="mt-5 flex flex-wrap gap-2">
          {p.cantons.map((c) => (
            <li key={c.slug}>
              <Link
                href={`/mi-zona/${c.slug}`}
                className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-4 hover:border-brand-600 hover:text-brand-700"
              >
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
