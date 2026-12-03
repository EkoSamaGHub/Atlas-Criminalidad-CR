import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Download } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getComparisonYears, getCoverage, getQualityFlags, getRankScores } from "@/lib/facts";
import { ALL_CRIMES, CRIMES, fmtNumber, yearsLabel } from "@/lib/crimes";

export const metadata: Metadata = {
  title: "Para expertos",
  description: "Tablas completas, los PDF originales, fuentes, metodología, descarga de datos y el control de calidad automático.",
};

const TOOLS = [
  { href: "/viaje-de-los-datos", title: "El viaje de los datos", text: "Cómo llegan las cifras de las fuentes oficiales al sitio, paso a paso y con dibujos." },
  { href: "/datos", title: "Explorador de datos", text: "Todas las cifras en una tabla que puede filtrar y ordenar." },
  { href: "/pdfs", title: "Datos leídos de los PDF", text: "Lo que extrajimos de cada informe oficial, fila por fila." },
  { href: "/fuentes", title: "Fuentes", text: "La lista de casos del OIJ, los documentos del OIJ y del MSP, y la población del INEC, con sus enlaces." },
  { href: "/metodologia", title: "Metodología", text: "Cómo calculamos tasas, promedios y comparaciones, y con qué está hecho el sitio." },
  { href: "/analisis", title: "Preguntas con inteligencia artificial", text: "Haga preguntas sobre los datos y reciba respuestas con cifras." },
];

const LEVEL_LABEL = { país: "Todo el país", provincia: "Provincia", distritos: "Distritos" } as const;

export default function ExpertosPage() {
  const coverage = getCoverage();
  const flags = getQualityFlags();
  const scores = getRankScores();
  const windows = getComparisonYears();
  const scoreYears = [...new Set(scores.map((s) => s.year))].sort((a, b) => a - b);
  const updated = coverage.generatedAt
    ? new Date(coverage.generatedAt).toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric" })
    : null;

  return (
    <>
      <PageHeader
        title="Para expertos"
        sub="Las herramientas completas para periodistas, investigadores y estudiantes."
      >
        <p className="mt-4 max-w-2xl text-ink-2">
          {coverage.firstYear} a {coverage.lastYear} · {fmtNumber(coverage.cantons)} cantones · {fmtNumber(coverage.districts)}{" "}
          distritos{updated ? ` · Datos actualizados el ${updated}` : ""}
        </p>
      </PageHeader>

      <section className="wrap py-10 md:py-14" aria-labelledby="herramientas">
        <h2 id="herramientas" className="sr-only">
          Herramientas
        </h2>
        <ul className="divide-y divide-line border-y border-line">
          {TOOLS.map((t) => (
            <li key={t.href}>
              <Link href={t.href} className="group flex items-center justify-between gap-6 py-5">
                <span>
                  <span className="block text-xl font-bold group-hover:underline">{t.title}</span>
                  <span className="mt-0.5 block text-ink-2">{t.text}</span>
                </span>
                <ArrowRight aria-hidden className="size-5 shrink-0 text-ink-3 group-hover:text-ink" />
              </Link>
            </li>
          ))}
          <li>
            <a href="/data/crimes.json" download className="group flex items-center justify-between gap-6 py-5">
              <span>
                <span className="block text-xl font-bold group-hover:underline">Descargar todos los datos</span>
                <span className="mt-0.5 block text-ink-2">El archivo completo (JSON, unos 7,5 MB) que usa este sitio. Se actualiza cada semana.</span>
              </span>
              <Download aria-hidden className="size-5 shrink-0 text-ink-3 group-hover:text-ink" />
            </a>
          </li>
        </ul>
      </section>

      <section id="calidad" className="scroll-mt-4 border-t border-line bg-surface" aria-labelledby="h-calidad">
        <div className="wrap py-12 md:py-16">
          <h2 id="h-calidad" className="text-[clamp(1.6rem,1.3rem+1.2vw,2.25rem)] font-extrabold tracking-[-0.02em]">
            Control de calidad
          </h2>
          <p className="mt-3 max-w-3xl text-ink-2">
            Cada vez que se actualizan los datos, el sitio revisa automáticamente si alguna cifra sale fuera de lo normal. Lo que
            aparece abajo se muestra en el sitio como “dato dudoso” y no se usa en las frases de resumen.{" "}
            <Link href="/metodologia#datos-dudosos" className="link">
              Cómo funcionan las revisiones
            </Link>
          </p>

          <div className="mt-8 overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
              <caption className="sr-only">Datos marcados como dudosos</caption>
              <thead>
                <tr className="border-b border-line-strong text-ink-2">
                  <th scope="col" className="py-2 pr-4 font-bold">Año</th>
                  <th scope="col" className="py-2 pr-4 font-bold">Delito</th>
                  <th scope="col" className="py-2 pr-4 font-bold">Nivel</th>
                  <th scope="col" className="py-2 font-bold">Qué encontramos</th>
                </tr>
              </thead>
              <tbody>
                {flags.map((f, i) => (
                  <tr key={i} className="border-b border-line align-top">
                    <td className="num py-2.5 pr-4">{f.year}</td>
                    <td className="py-2.5 pr-4">
                      {CRIMES[f.crime].name} <span className="text-ink-3">({CRIMES[f.crime].source})</span>
                    </td>
                    <td className="py-2.5 pr-4">{f.place ?? LEVEL_LABEL[f.level]}</td>
                    <td className="py-2.5 text-ink-2">{f.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="mt-12 text-xl font-bold">Años usados para comparar distritos</h3>
          <p className="mt-2 max-w-3xl text-ink-2">
            Para cada delito usamos el año más reciente que pasó las revisiones. En homicidios y violaciones usamos el promedio de
            los tres últimos años confiables, porque son delitos poco frecuentes. Cada distrito se compara con la mediana de
            todos los distritos (un distrito típico). Provincias y país usan el promedio simple de sus distritos, con cero en los
            distritos sin casos de homicidio o violación.
          </p>
          <ul className="mt-4 grid gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2">
            {ALL_CRIMES.map((c) => (
              <li key={c} className="flex justify-between gap-4 border-b border-line py-1.5">
                <span>{CRIMES[c].name}</span>
                <span className="num text-ink-2">{windows[c]?.length ? yearsLabel(windows[c]) : "sin datos confiables"}</span>
              </li>
            ))}
          </ul>

          <details className="mt-12">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand-700 hover:underline">
              Ver la revisión del orden de los distritos (correlación de Spearman)
            </summary>
            <p className="mt-3 max-w-3xl text-sm text-ink-2">
              Compara el orden de los distritos (de más a menos casos) de cada año con la mediana de los otros años. Valores
              cercanos a 1 indican un orden parecido; por debajo de 0,4, la tabla de ese año probablemente tiene filas o columnas que no corresponden a sus distritos.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line-strong text-ink-2">
                    <th scope="col" className="py-2 pr-4 font-bold">Delito</th>
                    {scoreYears.map((y) => (
                      <th key={y} scope="col" className="num py-2 pr-3 text-right font-bold">
                        {y}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ALL_CRIMES.map((c) => (
                    <tr key={c} className="border-b border-line">
                      <th scope="row" className="py-2 pr-4 font-normal">
                        {CRIMES[c].name}
                      </th>
                      {scoreYears.map((y) => {
                        const s = scores.find((x) => x.crime === c && x.year === y);
                        return (
                          <td key={y} className={`num py-2 pr-3 text-right ${s && s.rho < 0.4 ? "font-bold text-warn-ink" : ""}`}>
                            {s ? s.rho.toFixed(2).replace(".", ",") : "–"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </section>
    </>
  );
}
