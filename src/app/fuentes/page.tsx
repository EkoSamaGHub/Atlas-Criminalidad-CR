import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { getAllRecords, getDataSources, getStats } from "@/lib/data";
import { getMissingYears, getPipelineUsage } from "@/lib/facts";
import { getCaseTotals, getCheckOnlySources } from "@/lib/pipeline";
import { missingYearsText } from "@/lib/crimes";
import FuentesClient from "./FuentesClient";

export const metadata: Metadata = {
  title: "Fuentes de los datos",
  description:
    "De dónde salen las cifras: la lista de casos del OIJ, las publicaciones del Observatorio de la Violencia con datos del OIJ y del Ministerio de Seguridad Pública, la población del INEC, y cómo las reunimos.",
};

const nf = new Intl.NumberFormat("es-CR");
const OBSERVATORIO = "https://observatorio.mj.go.cr";
const INEC = "https://inec.cr/estadisticas-fuentes/estadisticas-demograficas";

const STEPS = [
  {
    title: "Descargamos los datos",
    desc: "Un programa revisa las publicaciones del Observatorio y descarga los anexos estadísticos, en Excel y en PDF. También descarga la lista de casos del OIJ, mes por mes.",
  },
  {
    title: "Leemos las tablas de los PDF",
    desc: "Cuando un año solo existe en PDF, otro programa saca las tablas del documento y prueba cada fila contra la población de su distrito.",
  },
  {
    title: "Contamos los casos",
    desc: "Para robos, hurtos y homicidios, contamos los casos de cada distrito en la lista del OIJ y los dividimos entre su población, con las mismas reglas todos los años.",
  },
  {
    title: "Ordenamos y limpiamos",
    desc: "Unificamos los nombres de provincias, cantones, distritos y delitos, y quitamos las filas repetidas.",
  },
];

export default function FuentesPage() {
  const sources = getDataSources();
  const stats = getStats();
  const usage = getPipelineUsage();
  const rowCount = usage.total - usage.importAverages;
  // Names of the files whose rows feed the site (Excel files by name, PDFs by base name).
  const used = [...new Set(getAllRecords().map((r) => r.source))];
  const checkOnly = getCheckOnlySources();
  const cases = getCaseTotals();
  const missing = getMissingYears();
  const lastYear = stats.yearRange[1];

  return (
    <div className="wrap py-8 md:py-12">
      <Link
        href="/expertos"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline"
      >
        <span aria-hidden>←</span> Para expertos
      </Link>
      <h1 className="mt-2 text-3xl font-bold text-ink md:text-4xl">Fuentes de los datos</h1>
      <p className="mt-3 max-w-[65ch] text-ink-2">Todas las cifras vienen de fuentes oficiales de Costa Rica:</p>
      <dl className="mt-5 max-w-4xl divide-y divide-line rounded-xl border border-line bg-surface">
        {cases && (
          <div className="px-5 py-4">
            <dt className="font-bold text-ink">La lista de casos del OIJ</dt>
            <dd className="mt-1 max-w-[65ch] text-ink-2">
              Los casos de robo, hurto y homicidio denunciados ante el OIJ (Organismo de Investigación Judicial), uno por
              uno, con el distrito donde pasaron. Los publica el Poder Judicial en su{" "}
              <a href={cases.url} target="_blank" rel="noopener noreferrer" className="link">
                sitio de datos abiertos
                <span className="sr-only"> (abre en otra pestaña)</span>
              </a>
              , con una licencia que permite usarlos citando la fuente ({cases.license}). Con esta lista contamos los
              robos, hurtos y homicidios de <span className="num">{cases.years[0]}</span> a{" "}
              <span className="num">{cases.years[cases.years.length - 1]}</span>.
            </dd>
          </div>
        )}
        <div className="px-5 py-4">
          <dt className="font-bold text-ink">Las publicaciones del Observatorio de la Violencia</dt>
          <dd className="mt-1 max-w-[65ch] text-ink-2">
            Los anexos estadísticos del OIJ y del Ministerio de Seguridad Pública, con una tasa para cada distrito, que
            publica el{" "}
            <a href={OBSERVATORIO} target="_blank" rel="noopener noreferrer" className="link">
              Observatorio de la Violencia
              <span className="sr-only"> (abre en otra pestaña)</span>
            </a>{" "}
            del Ministerio de Justicia y Paz. De ahí salen las violaciones y los datos de la Fuerza Pública. Abajo está la
            lista completa.
          </dd>
        </div>
        {cases && (
          <div className="px-5 py-4">
            <dt className="font-bold text-ink">La población del INEC</dt>
            <dd className="mt-1 max-w-[65ch] text-ink-2">
              Cuántas personas viven en cada distrito cada año, según las{" "}
              <a href={INEC} target="_blank" rel="noopener noreferrer" className="link">
                estimaciones y proyecciones de población
                <span className="sr-only"> (abre en otra pestaña)</span>
              </a>{" "}
              del INEC (Instituto Nacional de Estadística y Censos), publicadas en 2025. Con ella calculamos las tasas de
              robos, hurtos y homicidios.
            </dd>
          </div>
        )}
      </dl>
      {rowCount > 0 && (
        <p className="mt-4 max-w-[65ch] text-ink-2">
          En total hay <span className="num">{nf.format(rowCount)}</span> filas de datos, de{" "}
          <span className="num">{stats.yearRange[0]}</span> a <span className="num">{lastYear}</span>, y las páginas usan{" "}
          <span className="num">{nf.format(usage.used)}</span>.{" "}
          <Link href="/viaje-de-los-datos" className="link">
            Vea cómo llegan hasta aquí
          </Link>
          .
        </p>
      )}

      <section aria-labelledby="como" className="mt-12">
        <h2 id="como" className="text-2xl font-bold text-ink">
          Cómo reunimos los datos
        </h2>
        <ol className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-xl border border-line bg-surface p-5">
              <span
                aria-hidden
                className="num flex size-8 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-900"
              >
                {i + 1}
              </span>
              <h3 className="mt-3 text-lg font-bold text-ink">{s.title}</h3>
              <p className="mt-1 text-ink-2">{s.desc}</p>
            </li>
          ))}
        </ol>
        <dl className="mt-6 grid max-w-4xl gap-6 md:grid-cols-2">
          <div>
            <dt className="font-bold text-ink">Se actualiza solo</dt>
            <dd className="mt-1 text-ink-2">
              Cada lunes de madrugada (hora de Costa Rica), el sistema busca publicaciones nuevas. Si las hay, entran en
              la siguiente versión del sitio. La lista de casos de un año entra cuando el año termina, y la del último año
              se vuelve a descargar una vez al mes, porque el OIJ la sigue corrigiendo.
            </dd>
          </div>
          <div>
            <dt className="font-bold text-ink">Lo que todavía falta</dt>
            <dd className="mt-1 text-ink-2">
              {missing.length > 0 && <>No hay datos por distrito {missingYearsText(missing)}. </>}
              De <span className="num">{lastYear + 1}</span> todavía no hay un año completo. Algunas publicaciones no traen
              detalle por cantón o distrito.
            </dd>
          </div>
        </dl>
        <p className="mt-6 text-ink-2">
          Para saber cómo se calculan las cifras y cómo marcamos los datos dudosos, vea{" "}
          <Link href="/metodologia" className="link">
            Cómo calculamos
          </Link>
          .
        </p>
      </section>

      <FuentesClient sources={sources} used={used} checkOnly={checkOnly} />

      <section aria-labelledby="aviso" className="mt-12 max-w-[65ch] border-t border-line pt-6">
        <h2 id="aviso" className="text-lg font-bold text-ink">
          Aviso de uso
        </h2>
        <p className="mt-2 text-ink-2">
          Este es un proyecto independiente. No está afiliado al OIJ, al Poder Judicial, al Ministerio de Justicia y Paz,
          al Ministerio de Seguridad Pública, al INEC ni a ninguna otra institución del Estado. Los datos son públicos y se
          usan con fines informativos.
        </p>
        <p className="mt-2 text-ink-2">
          Para datos oficiales, consulte directamente el{" "}
          <a
            href={OBSERVATORIO}
            target="_blank"
            rel="noopener noreferrer"
            className="link inline-flex items-center gap-1"
          >
            Observatorio de la Violencia
            <ExternalLink aria-hidden className="size-4" />
            <span className="sr-only"> (abre en otra pestaña)</span>
          </a>
          .
        </p>
      </section>
    </div>
  );
}
