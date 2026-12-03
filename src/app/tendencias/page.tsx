import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import TrendChart from "@/components/TrendChart";
import { PROVINCES, getNationalTrends, type Trend } from "@/lib/facts";
import { CRIMES, MSP_CRIMES, OIJ_CRIMES, PER_10K, changeWords, fmtRate, joinList } from "@/lib/crimes";

export const metadata: Metadata = {
  title: "¿Sube o baja la criminalidad?",
  description: "Cómo han cambiado los robos, hurtos, homicidios y violaciones en Costa Rica, año por año, con datos del OIJ.",
};

function capital(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function TrendBlock({ t }: { t: Trend }) {
  const info = CRIMES[t.crime];
  const ch = t.latest?.change != null ? changeWords(t.latest.change) : null;
  const long =
    t.latest && t.first && t.first.year !== t.latest.year && t.first.value > 0
      ? changeWords((t.latest.value - t.first.value) / t.first.value)
      : null;
  // Each doubtful year with its own reason; years with the same reason go together.
  const doubts: { years: number[]; reason: string }[] = [];
  for (const s of t.series) {
    if (!s.doubtful) continue;
    const reason = s.reason ?? "";
    const group = doubts.find((d) => d.reason === reason);
    if (group) group.years.push(s.year);
    else doubts.push({ years: [s.year], reason });
  }
  return (
    <section aria-labelledby={`h-${t.crime}`} className="border-t border-line pt-7">
      <h2 id={`h-${t.crime}`} className="text-2xl font-extrabold tracking-[-0.02em]">
        {info.name}
      </h2>
      {t.latest ? (
        <p className="mt-2 text-lg leading-snug">
          En {t.latest.year}, el promedio de los distritos fue <strong className="num">{fmtRate(t.latest.value)}</strong>{" "}
          {info.plural} {PER_10K}.
          {ch && t.latest.prevYear ? ` ${capital(ch.text)} frente a ${t.latest.prevYear}.` : ""}
          {long && t.first ? ` Comparado con ${t.first.year}, ${long.text}.` : ""}
        </p>
      ) : (
        <p className="mt-2 text-lg text-ink-2">Todavía no hay datos confiables.</p>
      )}
      <div className="mt-5">
        <TrendChart
          height={230}
          label={`${info.name}: promedio de los distritos de Costa Rica, por año, ${PER_10K}`}
          series={[{ label: "Promedio de los distritos", kind: "place", points: t.series }]}
        />
      </div>
      {doubts.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
          {doubts.map((d) => (
            <li key={d.years[0]} className="flex items-start gap-2">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn-ink" />
              <span>
                Dato dudoso en {joinList(d.years.map(String))}: {d.reason}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-sm text-ink-3">
        <span className="font-bold text-ink-2">Qué se cuenta: </span>
        {info.what}
      </p>
    </section>
  );
}

export default function TendenciasPage() {
  const oij = getNationalTrends(OIJ_CRIMES);
  const msp = getNationalTrends(MSP_CRIMES);

  return (
    <>
      <PageHeader
        title="¿Sube o baja la criminalidad?"
        sub="Así han cambiado los delitos en Costa Rica, año por año, según el OIJ. Cada cifra es el promedio de todos los distritos del país."
      />

      <div className="wrap py-10 md:py-14">
        <div className="grid grid-cols-1 gap-x-14 gap-y-14 lg:grid-cols-2">
          {oij.map((t) => (
            <TrendBlock key={t.crime} t={t} />
          ))}
        </div>

        <section aria-labelledby="msp" className="mt-20">
          <h2 id="msp" className="text-[clamp(1.6rem,1.3rem+1.2vw,2.25rem)] font-extrabold tracking-[-0.02em]">
            Intervenciones de la Fuerza Pública
          </h2>
          <p className="mt-3 flex max-w-3xl items-start gap-2 text-ink-2">
            <TriangleAlert aria-hidden className="mt-1 size-4 shrink-0 text-warn-ink" />
            <span>
              Estos datos vienen del Ministerio de Seguridad Pública. Tienen más errores que los del OIJ (varios años traen
              columnas mezcladas) y cuentan el trabajo de la policía, no necesariamente cuántos delitos hubo.
            </span>
          </p>
          <div className="mt-10 grid grid-cols-1 gap-x-14 gap-y-14 lg:grid-cols-2">
            {msp.map((t) => (
              <TrendBlock key={t.crime} t={t} />
            ))}
          </div>
        </section>

        <section aria-labelledby="prov" className="mt-20 border-t border-line pt-10">
          <h2 id="prov" className="text-xl font-bold">
            ¿Y en su provincia?
          </h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {PROVINCES.map((p) => (
              <li key={p.slug}>
                <Link
                  href={`/provincias/${p.slug}`}
                  className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-4 hover:border-brand-600 hover:text-brand-700"
                >
                  {p.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
