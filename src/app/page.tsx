import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, Equal, TriangleAlert } from "lucide-react";
import SearchBox from "@/components/SearchBox";
import TrendChart from "@/components/TrendChart";
import { MAP_HEIGHT, MAP_WIDTH, PROVINCE_SHAPES } from "@/lib/geo-paths";
import { getCoverage, getNationalTrends, getSearchIndex } from "@/lib/facts";
import { CRIMES, PER_10K, changeWords, fmtRate, joinList } from "@/lib/crimes";

function HeroMap() {
  return (
    <figure className="w-full">
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className="h-auto w-full" aria-label="Mapa de Costa Rica por provincias">
        {Object.entries(PROVINCE_SHAPES).map(([slug, s], i) => (
          <a key={slug} href={`/provincias/${slug}`} aria-label={`Ver la provincia de ${s.name}`} className="group outline-none">
            <path
              d={s.d}
              className="anim-light-up fill-brand-800 stroke-brand-950 transition-colors duration-200 group-hover:fill-brand-700 group-focus-visible:fill-brand-600"
              style={{ animationDelay: `${120 + i * 70}ms` }}
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
          </a>
        ))}
        {/* Names go on top of every shape, so a neighbouring province never covers them. */}
        <g aria-hidden className="pointer-events-none fill-brand-100" fontSize={26} fontWeight={700} textAnchor="middle">
          {Object.entries(PROVINCE_SHAPES).map(([slug, s]) => (
            <text key={slug} x={s.lx} y={s.ly} dy="0.35em">
              {s.name}
            </text>
          ))}
        </g>
      </svg>
      <figcaption className="mt-2 text-center text-sm text-brand-200">O toque su provincia en el mapa</figcaption>
    </figure>
  );
}

const DIR_ICON = { up: ArrowUp, down: ArrowDown, flat: Equal } as const;

export default function HomePage() {
  const items = getSearchIndex();
  const trends = getNationalTrends();
  const coverage = getCoverage();
  const doubtful = [...new Set(trends.flatMap((t) => t.doubtfulYears))].sort();

  return (
    <>
      {/* Hero: the question people come with, and the way to answer it */}
      <section className="bg-brand-950 text-white">
        <div className="wrap grid items-center gap-10 pb-14 pt-10 md:grid-cols-[1.15fr_1fr] md:gap-14 md:pb-20 md:pt-16">
          <div className="anim-rise">
            <h1 className="text-[clamp(2.3rem,1.5rem+3.6vw,4rem)] font-extrabold leading-[1.02] tracking-[-0.025em]">
              ¿Cómo está la seguridad donde usted vive?
            </h1>
            <p className="mt-5 max-w-xl text-lg text-brand-100 md:text-xl">
              Busque su distrito o cantón y vea, en palabras simples, cómo se compara con el resto del país.
            </p>
            <div className="mt-8 max-w-xl">
              <SearchBox items={items} onDark label="Su distrito o cantón" />
            </div>
            <p className="mt-5 max-w-xl text-sm text-brand-200">
              Usamos datos oficiales del OIJ de {coverage.firstYear} a {coverage.lastYear}, para {coverage.districts}{" "}
              distritos: su lista de casos y sus informes. Cuando un dato parece tener errores, se lo decimos.
            </p>
          </div>
          <div className="mx-auto w-full max-w-[26rem] md:max-w-none">
            <HeroMap />
          </div>
        </div>
      </section>

      {/* The country, in one sentence per crime */}
      <section className="wrap py-14 md:py-20" aria-labelledby="pais">
        <div className="max-w-2xl">
          <h2 id="pais" className="text-[clamp(1.6rem,1.3rem+1.2vw,2.25rem)] font-extrabold leading-tight tracking-[-0.02em]">
            ¿Cómo va el país?
          </h2>
          <p className="mt-3 text-ink-2">
            Las cifras se dan {PER_10K}. Así se pueden comparar años y lugares con distinta cantidad de gente.
          </p>
        </div>

        <ul className="mt-10 divide-y divide-line border-y border-line">
          {trends.map((t) => {
            const info = CRIMES[t.crime];
            const ch = t.latest?.change != null ? changeWords(t.latest.change) : null;
            const Icon = ch ? DIR_ICON[ch.dir] : null;
            return (
              <li key={t.crime} className="grid grid-cols-1 gap-x-10 gap-y-4 py-7 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-center">
                <div>
                  <h3 className="text-xl font-bold">{info.name}</h3>
                  {t.latest ? (
                    <>
                      <p className="mt-1.5 max-w-xl text-lg leading-snug">
                        En {t.latest.year}, el promedio de los distritos fue <strong className="num">{fmtRate(t.latest.value)}</strong>{" "}
                        {info.plural} {PER_10K}.
                      </p>
                      {ch && t.latest.prevYear && (
                        <p className="mt-1.5 flex items-center gap-1.5 text-ink-2">
                          {Icon && <Icon aria-hidden className="size-4 shrink-0" strokeWidth={2.5} />}
                          {ch.text.charAt(0).toUpperCase() + ch.text.slice(1)} frente a {t.latest.prevYear}.
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="mt-1.5 text-ink-2">Todavía no hay datos confiables.</p>
                  )}
                  <p className="mt-2 max-w-xl text-sm text-ink-3">{info.what}</p>
                </div>
                <TrendChart
                  compact
                  label={`${info.name}: promedio de los distritos de Costa Rica, por año, ${PER_10K}`}
                  series={[{ label: "Promedio de los distritos", kind: "place", points: t.series }]}
                />
              </li>
            );
          })}
        </ul>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          {doubtful.length > 0 && (
            <p className="flex max-w-2xl items-start gap-2 text-sm text-ink-2">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn-ink" />
              <span>
                Los datos de {joinList(doubtful.map(String))} parecen tener errores, casi siempre en la tabla oficial de ese año. En los
                gráficos aparecen con un
                triángulo o un círculo vacío y no se usan en estas frases.
              </span>
            </p>
          )}
          <Link href="/tendencias" className="btn-outline">
            Ver todas las tendencias <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
      </section>

      {/* How to read the numbers */}
      <section className="border-y border-line bg-surface" aria-labelledby="leer">
        <div className="wrap py-14 md:py-20">
          <h2 id="leer" className="text-[clamp(1.6rem,1.3rem+1.2vw,2.25rem)] font-extrabold leading-tight tracking-[-0.02em]">
            Cómo leer estas cifras
          </h2>
          <div className="mt-8 grid gap-x-12 gap-y-8 md:grid-cols-3">
            <div>
              <h3 className="text-lg font-bold">Por cada 10 000 habitantes</h3>
              <p className="mt-2 text-ink-2">
                Si un distrito tiene 30 robos por cada 10 000 habitantes, es como si en un pueblo de 10 000 personas hubiera
                30 robos en un año. Así se compara un lugar pequeño con uno grande.
              </p>
            </div>
            <div>
              <h3 className="text-lg font-bold">Siempre contra el país</h3>
              <p className="mt-2 text-ink-2">
                Cada distrito se compara con un distrito típico de Costa Rica: la mitad de los distritos tiene más casos y la
                otra mitad, menos. Las flechas y las palabras le dicen si está por encima, cerca o por debajo.
              </p>
            </div>
            <div>
              <h3 className="text-lg font-bold">Errores a la vista</h3>
              <p className="mt-2 text-ink-2">
                En algunos años las cifras no cuadran con el resto, casi siempre por errores en la tabla oficial. Las
                mostramos marcadas como “dato dudoso”, pero nunca las usamos para sacar conclusiones.
              </p>
            </div>
          </div>
          <p className="mt-10 flex flex-wrap gap-x-8 gap-y-3">
            <Link href="/metodologia" className="link font-bold">
              Lea cómo calculamos todo
            </Link>
            <Link href="/viaje-de-los-datos" className="link font-bold">
              Vea de dónde salen los datos
            </Link>
          </p>
        </div>
      </section>

      <section className="wrap py-14 md:py-16" aria-labelledby="mas">
        <h2 id="mas" className="sr-only">
          Más formas de explorar
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Link href="/mapa" className="group rounded-xl border border-line bg-surface p-6 transition-colors hover:border-brand-600">
            <span className="text-xl font-bold group-hover:underline">Mapa por provincia</span>
            <span className="mt-1 block text-ink-2">Compare las siete provincias por delito y por año.</span>
          </Link>
          <Link href="/expertos" className="group rounded-xl border border-line bg-surface p-6 transition-colors hover:border-brand-600">
            <span className="text-xl font-bold group-hover:underline">Para expertos</span>
            <span className="mt-1 block text-ink-2">Tablas completas, los PDF originales, fuentes y descargas.</span>
          </Link>
        </div>
      </section>
    </>
  );
}
