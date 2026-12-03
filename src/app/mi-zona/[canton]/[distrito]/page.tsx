import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, Info, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import ProvinceLocator from "@/components/ProvinceLocator";
import TrendChart from "@/components/TrendChart";
import { CompareBars, VerdictBadge } from "@/components/Verdict";
import { getAllDistricts, getDistrictProfile, type DistrictCrime } from "@/lib/facts";
import { CRIMES, PER_10K, fmtRate, joinList, yearsLabel } from "@/lib/crimes";

type Params = Promise<{ canton: string; distrito: string }>;

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllDistricts().map((d) => ({ canton: d.cantonSlug, distrito: d.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { canton, distrito } = await params;
  const p = getDistrictProfile(canton, distrito);
  if (!p) return {};
  return {
    title: `${p.ref.name} (${p.ref.canton}): ¿qué tan seguro es?`,
    description: p.lead,
  };
}

function shareText(dc: DistrictCrime): string | null {
  const c = dc.comparison;
  if (!c || c.share === null || c.verdict.key === "none") return null;
  const plural = CRIMES[dc.crime].plural;
  if (c.share >= 0.95) return `Está entre el 5% de distritos con más ${plural} de todo el país.`;
  const k = Math.floor(c.share * 10);
  if (k === 0) return `Tiene menos ${plural} que la gran mayoría de los distritos del país.`;
  return `Tiene más ${plural} que ${k} de cada 10 distritos del país.`;
}

function Note({ children, warn = false }: { children: React.ReactNode; warn?: boolean }) {
  const Icon = warn ? TriangleAlert : Info;
  return (
    <p className="mt-4 flex items-start gap-2 text-sm text-ink-2">
      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${warn ? "text-warn-ink" : "text-ink-3"}`} />
      <span>{children}</span>
    </p>
  );
}

function CrimeBlock({ place, dc, compactChart = false }: { place: string; dc: DistrictCrime; compactChart?: boolean }) {
  const info = CRIMES[dc.crime];
  const c = dc.comparison;
  const yl = c ? yearsLabel(c.years) : "";
  const multi = !!c && c.years.length > 1;
  const lastUsed = c ? c.years[c.years.length - 1] : 0;
  const skipped = c ? dc.series.filter((s) => s.year > lastUsed && s.doubtful).map((s) => String(s.year)) : [];
  const oddInWindow = dc.oddYears.filter((y) => dc.windowYears.includes(y));
  const asideInWindow = dc.aside.filter((a) => dc.windowYears.includes(a.year));
  const blockInWindow = dc.blockYears.filter((y) => dc.windowYears.includes(y));
  // A rare crime's average may use 2 of the 3 years.
  const missing = c && multi ? c.years.filter((y) => !c.used.includes(y)) : [];
  const share = shareText(dc);
  const asideYears = dc.aside.map((a) => String(a.year));
  const asideBecause = [...new Set(dc.aside.map((a) => a.because))].map((b) => CRIMES[b].plural).join(" o de ");

  return (
    <div className="grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div>
        {c ? (
          <>
            {c.verdict.key === "none" ? (
              <p className="text-lg leading-relaxed">
                {multi ? `De ${yl}` : `En ${yl}`} no aparecen {info.plural} registrados en {place}. En un distrito típico del país
                hubo{multi ? ", en promedio," : ""} <span className="num">{fmtRate(c.typical)}</span> {PER_10K}.
              </p>
            ) : (
              <p className="text-lg leading-relaxed">
                {multi ? `De ${yl} hubo, en promedio,` : `En ${yl} hubo`} <strong className="num">{fmtRate(c.value)}</strong>{" "}
                {info.plural} {PER_10K}. En un distrito típico del país hubo <span className="num">{fmtRate(c.typical)}</span>
                {c.verdict.key === "similar" && c.verdict.diff === "casi lo mismo" ? ": casi lo mismo." : `: aquí hay ${c.verdict.diff}.`}
              </p>
            )}
            {share && <p className="mt-2 text-ink-2">{share}</p>}
            <div className="mt-6 max-w-md">
              <CompareBars placeLabel={place} value={c.value} reference={c.typical} referenceLabel="Distrito típico" tone={c.verdict.tone} />
            </div>
            {multi && (
              <Note>
                Es un delito poco frecuente: en un distrito pequeño, un solo caso cambia mucho la cifra. Por eso comparamos el
                promedio de {yl}.
                {missing.length > 0 &&
                  ` Para ${place} es el promedio de ${joinList(c.used.map(String))}, porque de ${joinList(missing.map(String))} no hay un dato que podamos usar.`}
              </Note>
            )}
            {c.verdict.ratio >= 5 && (
              <Note>
                Ojo: la cifra se calcula con las personas que viven en el distrito. En zonas comerciales o turísticas llega mucha
                gente de paso, por eso la cifra sale muy alta aunque ahí vivan pocas personas.
              </Note>
            )}
            {skipped.length > 0 && (
              <Note warn>
                Los datos por distrito de {joinList(skipped)} parecen tener errores, casi siempre en la tabla oficial de ese año.
                Aparecen en el
                gráfico como dato dudoso, pero no los usamos para comparar.
              </Note>
            )}
          </>
        ) : oddInWindow.length > 0 ? (
          <p className="text-lg text-ink-2">
            No comparamos {place} en {info.plural}: su dato de {joinList(oddInWindow.map(String))}, el año que usamos para
            comparar, no cuadra con sus otros años.
          </p>
        ) : asideInWindow.length > 0 ? (
          <p className="text-lg text-ink-2">
            No comparamos {place} en {info.plural}: de {yearsLabel(dc.windowYears)}, los años que usamos para comparar, no
            tiene al menos dos datos que podamos usar.
          </p>
        ) : blockInWindow.length > 0 ? (
          <p className="text-lg text-ink-2">
            No comparamos {place} en {info.plural}: en {joinList(blockInWindow.map(String))}, el año que usamos para comparar,
            los datos de su provincia no cuadran con los del resto del país.
          </p>
        ) : (
          <p className="text-lg text-ink-2">No hay datos confiables de {info.plural} para este distrito.</p>
        )}
        {dc.oddYears.length > 2 ? (
          <Note warn>
            Los números de {joinList(dc.oddYears.map(String))} no cuadran entre sí: unos son muchas veces mayores que
            otros. Puede ser un error de la tabla oficial o de nuestra lectura. Aparecen en el gráfico como datos dudosos,
            pero no los usamos en promedios ni comparaciones.
          </Note>
        ) : (
          dc.series
            .filter((s) => dc.oddYears.includes(s.year))
            .map((s) => (
              <Note warn key={s.year}>
                <strong className="font-bold text-ink">Dato de {s.year}:</strong> {s.reason} En el gráfico aparece como
                dato dudoso.
              </Note>
            ))
        )}
        {dc.series
          .filter((s) => dc.blockYears.includes(s.year))
          .map((s) => (
            <Note warn key={`block-${s.year}`}>
              <strong className="font-bold text-ink">Dato de {s.year}:</strong> {s.reason} En el gráfico aparece como dato
              dudoso.
            </Note>
          ))}
        {dc.aside.length > 0 &&
          (dc.aside.length === 1 ? (
            <Note warn>
              No usamos su dato de {asideYears[0]}. En la tabla oficial de ese año, el dato de {asideBecause} de este distrito
              no cuadra con sus otros años, y si la tabla tiene un error en este distrito, este dato también puede tenerlo. En
              el gráfico aparece como dato dudoso.
            </Note>
          ) : (
            <Note warn>
              No usamos sus datos de {joinList(asideYears)}. En las tablas oficiales de esos años, los datos de {asideBecause}{" "}
              de este distrito no cuadran con sus otros años, y si esas tablas tienen un error en este distrito, estos datos
              también pueden tenerlo. En el gráfico aparecen como datos dudosos.
            </Note>
          ))}
        <p className="mt-5 text-sm text-ink-3">
          <span className="font-bold text-ink-2">Qué se cuenta: </span>
          {info.what}
        </p>
      </div>
      <div>
        {dc.series.length > 0 && (
          <>
            <h3 className="mb-3 font-bold">Año por año</h3>
            <TrendChart
              height={compactChart ? 210 : 250}
              label={`${info.name} en ${place}${info.rare ? "" : " y en un distrito típico"}, por año, ${PER_10K}`}
              series={[
                {
                  label: place,
                  kind: "place",
                  points: dc.series.map((s) => ({ year: s.year, value: s.value, doubtful: s.doubtful, reason: s.reason })),
                },
                // A rare crime has no cases in most districts each year, so a typical district
                // sits at zero; that line would say little, and the comparison above uses several years.
                ...(info.rare
                  ? []
                  : [
                      {
                        label: "Distrito típico",
                        kind: "country" as const,
                        points: dc.series.map((s) => ({ year: s.year, value: s.typical ?? null, doubtful: !!s.typicalDoubtful })),
                      },
                    ]),
              ]}
            />
            {info.rare && (
              <p className="mt-2 text-sm text-ink-3">
                En la mayoría de los distritos no hubo ningún caso en un año dado, así que aquí solo se muestra {place}.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default async function DistrictPage({ params }: { params: Params }) {
  const { canton, distrito } = await params;
  const p = getDistrictProfile(canton, distrito);
  if (!p) notFound();
  const { ref } = p;

  return (
    <>
      <PageHeader
        crumbs={[
          { href: "/mi-zona", label: "Mi zona" },
          { href: `/provincias/${ref.provinceSlug}`, label: ref.province },
          { href: `/mi-zona/${ref.cantonSlug}`, label: ref.canton },
          { label: ref.name },
        ]}
        title={ref.name}
        sub={`Distrito de ${ref.canton}, ${ref.province}`}
        aside={<ProvinceLocator slug={ref.provinceSlug} name={ref.province} className="w-40" />}
      >
        <p className="mt-6 max-w-2xl text-xl leading-snug text-ink md:text-2xl">{p.lead}</p>
        {ref.note && (
          <p className="mt-4 flex max-w-2xl items-start gap-2 text-ink-2">
            <Info aria-hidden className="mt-1 size-4 shrink-0 text-ink-3" />
            <span>{ref.note}</span>
          </p>
        )}
      </PageHeader>

      <nav aria-label="Resumen por delito" className="wrap pt-8">
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {p.crimes.map((dc) => (
            <li key={dc.crime}>
              <a
                href={`#${dc.crime}`}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3.5 hover:bg-sunk md:px-5"
              >
                <span className="flex items-center gap-2 font-bold">
                  {CRIMES[dc.crime].name}
                  <ArrowDown aria-hidden className="size-4 text-ink-3" />
                </span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {dc.comparison ? (
                    <>
                      <span className="hidden text-sm text-ink-2 sm:inline">{dc.comparison.verdict.detail}</span>
                      <VerdictBadge verdict={dc.comparison.verdict} />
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
        {p.crimes.map((dc) => (
          <section key={dc.crime} id={dc.crime} aria-labelledby={`h-${dc.crime}`} className="scroll-mt-4 border-b border-line py-12 last:border-b-0">
            <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
              <h2 id={`h-${dc.crime}`} className="text-[clamp(1.5rem,1.3rem+0.8vw,2rem)] font-extrabold tracking-[-0.02em]">
                {CRIMES[dc.crime].name}
              </h2>
              {dc.comparison && <VerdictBadge verdict={dc.comparison.verdict} long />}
            </div>
            <CrimeBlock place={ref.name} dc={dc} />
          </section>
        ))}
      </div>

      {p.msp.some((m) => m.series.length > 0) && (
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
            <div className="border-t border-line px-5 pb-6">
              <Note warn>
                Estos datos vienen del Ministerio de Seguridad Pública y tienen más errores que los del OIJ: varios años traen
                columnas mezcladas. Además cuentan el trabajo de la policía, no necesariamente cuántos delitos hubo.
              </Note>
              {p.msp
                .filter((m) => m.series.length > 0)
                .map((m) => (
                  <div key={m.crime} className="border-t border-line pt-8 mt-8 first-of-type:border-t-0">
                    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <h3 className="text-xl font-bold">{CRIMES[m.crime].name}</h3>
                      {m.comparison && <VerdictBadge verdict={m.comparison.verdict} />}
                    </div>
                    <CrimeBlock place={ref.name} dc={m} compactChart />
                  </div>
                ))}
            </div>
          </details>
        </section>
      )}

      {p.siblings.length > 0 && (
        <section className="wrap py-10" aria-labelledby="vecinos">
          <h2 id="vecinos" className="text-lg font-bold">
            Otros distritos de {ref.canton}
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {p.siblings.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/mi-zona/${s.cantonSlug}/${s.slug}`}
                  className="inline-flex min-h-10 items-center rounded-full border border-line bg-surface px-3.5 text-sm hover:border-brand-600 hover:text-brand-700"
                >
                  {s.name}
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-6">
            <Link href={`/mi-zona/${ref.cantonSlug}`} className="link font-bold">
              Ver todo el cantón de {ref.canton}
            </Link>
          </p>
        </section>
      )}
    </>
  );
}
