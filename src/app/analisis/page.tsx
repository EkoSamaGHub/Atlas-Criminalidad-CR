import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { getCoverage } from "@/lib/facts";
import AnalisisClient from "./AnalisisClient";

export const metadata: Metadata = {
  title: "Preguntas a la IA",
  description:
    "Haga preguntas sobre los datos de criminalidad de Costa Rica y reciba respuestas en palabras simples, generadas con inteligencia artificial.",
};

export default function AnalisisPage() {
  const cov = getCoverage();
  const hasData = cov.firstYear !== null && cov.lastYear !== null;
  const missing: number[] = [];
  if (cov.firstYear !== null && cov.lastYear !== null) {
    for (let y = cov.firstYear; y <= cov.lastYear; y++) if (!cov.years.includes(y)) missing.push(y);
  }

  return (
    <div className="wrap py-8 md:py-12">
      <Link
        href="/expertos"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline"
      >
        <span aria-hidden>←</span> Para expertos
      </Link>
      <h1 className="mt-2 text-3xl font-bold text-ink md:text-4xl">Preguntas a la inteligencia artificial</h1>
      <p className="mt-3 max-w-[65ch] text-ink-2">
        Una inteligencia artificial (Claude, de Anthropic) lee las mismas cifras revisadas que muestra este sitio
        {hasData && (
          <>
            , de <span className="num">{cov.firstYear}</span> a <span className="num">{cov.lastYear}</span>
            {missing.length > 0 && <> (no hay datos de {missing.join(", ")})</>}
          </>
        )}
        , y responde en palabras simples. Puede pedirle un resumen general o hacerle su propia pregunta.
      </p>

      <div className="mt-6 flex max-w-3xl gap-3 rounded-xl bg-warn-bg p-4 md:p-5">
        <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-warn-ink" strokeWidth={2.25} />
        <div className="space-y-1 text-ink">
          <p className="font-bold text-warn-ink">La IA puede equivocarse</p>
          {hasData ? (
            <p>
              Solo recibe las cifras revisadas del sitio, con los datos dudosos marcados, y tiene la instrucción de no
              inventar. Aun así, puede leer mal una cifra o explicarla mal. Antes de repetir una cifra, revísela en{" "}
              <Link href="/tendencias" className="link">
                Tendencias
              </Link>
              , en el{" "}
              <Link href="/mapa" className="link">
                Mapa
              </Link>{" "}
              o en{" "}
              <Link href="/mi-zona" className="link">
                Mi zona
              </Link>
              .
            </p>
          ) : (
            <p className="font-bold">Los datos todavía no están cargados, así que la IA no puede responder.</p>
          )}
        </div>
      </div>

      <AnalisisClient />

      <p className="mt-12 max-w-[65ch] border-t border-line pt-6 text-sm text-ink-3">
        Las respuestas se generan con Claude, de Anthropic, a partir de las mismas cifras del sitio: la lista de casos
        del OIJ, los anexos estadísticos del OIJ y del Ministerio de Seguridad Pública que publica el Observatorio de la
        Violencia (del Ministerio de Justicia y Paz) y la población del INEC. Vea los detalles en{" "}
        <Link href="/fuentes" className="link">
          Fuentes de los datos
        </Link>
        . Su pregunta se envía a Anthropic para generar la respuesta: no escriba nombres ni otros datos personales.
      </p>
    </div>
  );
}
