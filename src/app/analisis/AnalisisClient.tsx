"use client";

import { useId, useRef, useState } from "react";
import { CircleAlert, LoaderCircle, Sparkles } from "lucide-react";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** **bold** inside a line of text. */
function renderInline(s: string, keyBase: string): React.ReactNode[] {
  return s
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, j) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
        <strong key={`${keyBase}-${j}`} className="font-bold text-ink">
          {part.slice(2, -2)}
        </strong>
      ) : (
        part
      ),
    );
}

/** Small markdown subset from the AI: headings, bullet and numbered lists, bold. */
function renderMarkdown(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let list: { ordered: boolean; start: number; items: string[] } | null = null;
  let n = 0;

  const flush = () => {
    if (!list) return;
    const key = `b${n++}`;
    const items = list.items.map((it, i) => <li key={i}>{renderInline(it, `${key}-${i}`)}</li>);
    out.push(
      list.ordered ? (
        <ol key={key} start={list.start} className="list-decimal space-y-1.5 pl-6">
          {items}
        </ol>
      ) : (
        <ul key={key} className="list-disc space-y-1.5 pl-6">
          {items}
        </ul>
      ),
    );
    list = null;
  };

  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const ordered = ol !== null;
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, start: ol ? Number(ol[1]) : 1, items: [] };
      }
      list.items.push(ol ? ol[2] : ul![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const key = `b${n++}`;
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    out.push(
      h ? (
        <h3 key={key} className="pt-2 text-lg font-bold text-ink">
          {renderInline(h[1], key)}
        </h3>
      ) : (
        <p key={key}>{renderInline(line, key)}</p>
      ),
    );
  }
  flush();
  return out;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

async function streamAnswer(
  body: object,
  {
    setText,
    setLoading,
    setError,
    ref,
  }: {
    setText: React.Dispatch<React.SetStateAction<string>>;
    setLoading: React.Dispatch<React.SetStateAction<boolean>>;
    setError: React.Dispatch<React.SetStateAction<string>>;
    ref: React.RefObject<HTMLDivElement | null>;
  },
) {
  setLoading(true);
  setText("");
  setError("");
  try {
    const res = await fetch("/api/analisis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setError(err.error ?? "Error al conectar con la IA.");
      return;
    }
    const reader = res.body?.getReader();
    if (!reader) return;
    const decoder = new TextDecoder();
    const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      setText((prev) => prev + decoder.decode(value, { stream: true }));
      ref.current?.scrollIntoView({ behavior, block: "end" });
    }
  } catch {
    setError("No se pudo conectar con el servidor.");
  } finally {
    setLoading(false);
  }
}

// ── Suggested questions ───────────────────────────────────────────────────────

// Only questions the data can answer: no regions the data does not have (such as
// the GAM), no "safest canton" rankings, no causes.
const SUGGESTED_QUESTIONS = [
  "¿Qué provincia tiene más homicidios por cada 10 000 habitantes y cómo ha cambiado?",
  "¿Cómo han cambiado los robos y los hurtos a lo largo de los años?",
  "¿Qué delitos subieron y cuáles bajaron en el último año con datos confiables?",
  "¿Cómo está el distrito de Hatillo comparado con el resto del país?",
  "¿Qué datos son dudosos y por qué?",
];

/** Longest question the server accepts, in characters. */
const MAX_QUESTION = 500;

// ── Component ─────────────────────────────────────────────────────────────────

export default function AnalisisClient() {
  const [analysisText, setAnalysisText] = useState("");
  const [loading, setLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [answer, setAnswer] = useState("");
  const [askedQuestion, setAskedQuestion] = useState("");
  const [question, setQuestion] = useState("");
  const [questionLoading, setQuestionLoading] = useState(false);
  const [questionError, setQuestionError] = useState("");

  const analysisRef = useRef<HTMLDivElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);

  const uid = useId();
  const summaryTitleId = `${uid}-resumen`;
  const askTitleId = `${uid}-preguntar`;
  const inputId = `${uid}-pregunta`;
  const suggestionsId = `${uid}-ideas`;

  function generateAnalysis() {
    if (loading) return;
    void streamAnswer({}, { setText: setAnalysisText, setLoading, setError: setAnalysisError, ref: analysisRef });
  }

  function handleQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed || questionLoading) return;
    setAskedQuestion(trimmed);
    void streamAnswer(
      { question: trimmed },
      { setText: setAnswer, setLoading: setQuestionLoading, setError: setQuestionError, ref: questionRef },
    );
  }

  return (
    <>
      {/* Full analysis */}
      <section
        aria-labelledby={summaryTitleId}
        className="mt-10 rounded-xl border border-line bg-surface p-5 md:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-[55ch]">
            <h2 id={summaryTitleId} className="text-xl font-bold text-ink">
              Resumen general
            </h2>
            <p className="mt-1 text-ink-2">
              La IA resume cómo han cambiado los delitos, las diferencias entre provincias y qué datos son dudosos.
            </p>
          </div>
          <button
            type="button"
            onClick={generateAnalysis}
            disabled={loading}
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              <>
                <LoaderCircle aria-hidden className="size-4 animate-spin" />
                Generando…
              </>
            ) : (
              <>
                <Sparkles aria-hidden className="size-4" />
                {analysisText ? "Generar otro resumen" : "Generar resumen"}
              </>
            )}
          </button>
        </div>

        {analysisError && <ErrorNote detail={analysisError} />}

        {analysisText ? (
          <div
            ref={analysisRef}
            aria-busy={loading}
            className="mt-5 space-y-3 border-t border-line pt-5 text-ink"
          >
            {renderMarkdown(analysisText)}
            {loading && <Cursor />}
          </div>
        ) : loading ? (
          <p role="status" className="mt-5 border-t border-line pt-5 text-ink-2">
            <Cursor /> Preparando el resumen…
          </p>
        ) : (
          !analysisError && (
            <p className="mt-5 rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-ink-2">
              Presione «Generar resumen» para obtener un resumen de los datos.
            </p>
          )
        )}
      </section>

      {/* Custom question */}
      <section aria-labelledby={askTitleId} className="mt-6 rounded-xl border border-line bg-surface p-5 md:p-6">
        <h2 id={askTitleId} className="text-xl font-bold text-ink">
          Haga su propia pregunta
        </h2>
        <p className="mt-1 text-ink-2">
          Pregunte sobre un delito, un año, una provincia, un cantón o un distrito. Los datos no incluyen barrios, meses
          ni datos de las víctimas.
        </p>

        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            handleQuestion(question);
          }}
        >
          <label htmlFor={inputId} className="block font-bold text-ink">
            Su pregunta
          </label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <input
              id={inputId}
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Por ejemplo: ¿cómo han cambiado los homicidios en la provincia de Limón?"
              autoComplete="off"
              maxLength={MAX_QUESTION}
              className="min-h-12 w-full min-w-0 flex-1 rounded-lg border border-ink-3/80 bg-surface px-3 text-base text-ink placeholder:text-ink-3"
            />
            <button
              type="submit"
              disabled={questionLoading || !question.trim()}
              className="btn-primary min-h-12 shrink-0 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {questionLoading ? (
                <>
                  <LoaderCircle aria-hidden className="size-4 animate-spin" />
                  Preguntando…
                </>
              ) : (
                "Preguntar"
              )}
            </button>
          </div>
        </form>

        <div className="mt-6">
          <p id={suggestionsId} className="font-bold text-ink">
            O pruebe con una de estas
          </p>
          <ul aria-labelledby={suggestionsId} className="mt-2 flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  onClick={() => {
                    setQuestion(q);
                    handleQuestion(q);
                  }}
                  disabled={questionLoading}
                  className="min-h-11 rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-left text-sm text-ink-2 transition-colors duration-150 hover:border-brand-700 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {q}
                </button>
              </li>
            ))}
          </ul>
        </div>

        {questionError && <ErrorNote detail={questionError} />}

        {(answer || (questionLoading && askedQuestion)) && (
          <div ref={questionRef} aria-busy={questionLoading} className="mt-6 border-t border-line pt-5">
            <p className="text-sm text-ink-3">Su pregunta</p>
            <p className="font-bold text-ink">{askedQuestion}</p>
            <div className="mt-4 space-y-3 text-ink">
              {answer ? (
                <>
                  {renderMarkdown(answer)}
                  {questionLoading && <Cursor />}
                </>
              ) : (
                <p role="status" className="text-ink-2">
                  <Cursor /> Buscando la respuesta…
                </p>
              )}
            </div>
          </div>
        )}
      </section>
    </>
  );
}

function Cursor() {
  return <span aria-hidden className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-brand-600 align-middle" />;
}

function ErrorNote({ detail }: { detail: string }) {
  return (
    <div role="alert" className="mt-5 flex gap-3 rounded-lg bg-above-bg p-4 text-above-ink">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={2.25} />
      <div>
        <p className="font-bold">La IA no pudo responder. Intente de nuevo en un momento.</p>
        <p className="mt-1 text-sm">Detalle: {detail}</p>
      </div>
    </div>
  );
}
