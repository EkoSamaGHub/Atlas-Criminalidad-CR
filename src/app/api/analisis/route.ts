import { NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { buildRequest, cleanQuestion, hasData, MAX_QUESTION } from "@/lib/ai-context";

export const runtime = "nodejs";

function errorResponse(status: number, error: string) {
  return new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json" } });
}

// The AI reads only the site's checked numbers, with every doubtful value
// marked, and rules that forbid other figures (src/lib/ai-context.ts).
export async function POST(req: NextRequest) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    // The technical reason goes to the server log, not to the visitor.
    console.error("[api/analisis] Falta ANTHROPIC_API_KEY en el entorno.");
    return errorResponse(503, "La IA no está disponible en este momento.");
  }
  if (!hasData()) return errorResponse(503, "Los datos todavía no están cargados, así que la IA no puede responder.");

  const body = (await req.json().catch(() => ({}))) as { question?: unknown };
  const question = cleanQuestion(body.question);
  if (question.length > MAX_QUESTION) {
    return errorResponse(400, `La pregunta es muy larga. Escríbala con menos de ${MAX_QUESTION} letras.`);
  }
  const client = new Anthropic({ apiKey });
  // Model, limits and the checked data: see buildRequest().
  const stream = client.messages.stream(buildRequest(question));

  const encoder = new TextEncoder();
  const readable = new ReadableStream({
    async start(controller) {
      const say = (text: string) => controller.enqueue(encoder.encode(text));
      try {
        for await (const event of stream) {
          // Only the answer's text: thinking blocks, if the model uses them, are not shown.
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") say(event.delta.text);
        }
        // An answer cut short could lose its warnings, so say it was cut.
        const { stop_reason } = await stream.finalMessage();
        if (stop_reason === "max_tokens") say("\n\n(La respuesta quedó incompleta porque era muy larga. Pruebe con una pregunta más corta.)");
        else if (stop_reason === "refusal") say("\n\n(La IA no respondió esta pregunta.)");
      } catch (err) {
        if (!stream.aborted) {
          console.error("[api/analisis]", err);
          say("\n\n(La IA dejó de responder por un error. Intente de nuevo en un momento.)");
        }
      } finally {
        try {
          controller.close();
        } catch {
          // The reader already went away.
        }
      }
    },
    cancel() {
      // The person left the page: stop generating (and paying for) the answer.
      stream.abort();
    },
  });

  return new Response(readable, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
