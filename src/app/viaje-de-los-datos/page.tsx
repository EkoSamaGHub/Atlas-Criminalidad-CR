import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getDistrictProfile, getRankPicture, getRankScores, getSpellingExamples } from "@/lib/facts";
import { getPipeline, getRowExample } from "@/lib/pipeline";
import { CRIMES, PER_10K, fmtNumber, fmtRate } from "@/lib/crimes";
import DataNetwork, { NetworkTable, type NetEdge, type NetNode } from "./DataNetwork";
import { FileWaffle, MergeNames, RankPanels, SumNeuron } from "./visuals";

export const metadata: Metadata = {
  title: "El viaje de los datos",
  description:
    "Cómo llegan las cifras desde los informes oficiales hasta este sitio: se descargan, se leen, se limpian, se ordenan, se revisan y se publican.",
};

const LAYERS = ["Descargar", "Leer", "Limpiar", "Ordenar", "Revisar", "Publicar"];

function n(v: number) {
  return <span className="num font-bold text-ink">{fmtNumber(v)}</span>;
}

function Step({
  index,
  id,
  title,
  children,
  visual,
}: {
  index: number;
  id: string;
  title: string;
  children: React.ReactNode;
  visual?: React.ReactNode;
}) {
  return (
    <li id={id} className="scroll-mt-6 border-t border-line py-12 md:py-16">
      <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="max-w-[60ch]">
          <h2 className="flex items-center gap-3.5 text-[clamp(1.5rem,1.3rem+0.8vw,2rem)] font-extrabold leading-tight tracking-[-0.02em]">
            <span
              aria-hidden
              className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-700 text-lg text-white ring-4 ring-brand-100"
            >
              {index}
            </span>
            <span>
              <span className="sr-only">Paso {index}: </span>
              {title}
            </span>
          </h2>
          <div className="mt-5 space-y-4 text-ink-2 [&_p]:leading-relaxed">{children}</div>
        </div>
        {visual && <div className="min-w-0 lg:pt-14">{visual}</div>}
      </div>
    </li>
  );
}

function Warn({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 rounded-xl bg-warn-bg px-4 py-3 text-warn-ink">
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export default function ViajePage() {
  const p = getPipeline();
  if (!p) {
    return (
      <>
        <PageHeader crumbs={[{ href: "/expertos", label: "Para expertos" }, { label: "El viaje de los datos" }]} title="El viaje de los datos" />
        <p className="wrap py-12 text-ink-2">Todavía no hay un informe de la última importación de datos.</p>
      </>
    );
  }

  const u = p.usage;
  const trusted = u.used - u.doubtful;
  const unused = u.unmatched + u.repeated + u.unreadable;
  const pdfDups = Math.max(0, p.pdf.rows - p.pdf.kept);
  const excelDups = Math.max(0, p.excel.rows - p.excel.kept);
  const noTables = p.pdf.files - p.pdf.withTables;
  const updated = p.checkedAt
    ? new Date(p.checkedAt).toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Costa_Rica" })
    : null;

  const nodes: NetNode[] = [
    { id: "pdf", layer: 0, y: 170, value: p.pdf.rows, title: `${fmtNumber(p.pdf.files)} PDF`, sub: "atlas e informes" },
    { id: "excel", layer: 0, y: 380, value: p.excel.rows, title: `${fmtNumber(p.excel.files)} Excel`, sub: "anexos estadísticos" },
    { id: "pdfRows", layer: 1, y: 130, value: p.pdf.rows, title: `${fmtNumber(p.pdf.rows)} filas`, sub: `de ${fmtNumber(p.pdf.withTables)} PDF con tablas` },
    { id: "noTables", layer: 1, y: 275, value: 0, kind: "dead", title: `${fmtNumber(noTables)} PDF`, sub: "sin tabla por distrito" },
    { id: "excelRows", layer: 1, y: 420, value: p.excel.rows, title: `${fmtNumber(p.excel.rows)} filas`, sub: "de los Excel" },
    { id: "dups", layer: 2, y: 110, value: p.duplicates, kind: "dead", title: `${fmtNumber(p.duplicates)} filas`, sub: "repetidas, se quitan" },
    { id: "unique", layer: 2, y: 320, value: p.unique, title: `${fmtNumber(p.unique)} filas`, sub: "sin repetir" },
    { id: "used", layer: 3, y: 200, value: u.used, title: `${fmtNumber(u.used)} filas`, sub: "año completo, por distrito" },
    { id: "unused", layer: 3, y: 355, value: unused, kind: "dead", title: `${fmtNumber(unused)} filas`, sub: "sin distrito reconocido" },
    { id: "half", layer: 3, y: 465, value: u.halfYear, title: `${fmtNumber(u.halfYear)} filas`, sub: "de medio año" },
    { id: "trusted", layer: 4, y: 150, value: trusted, title: `${fmtNumber(trusted)} filas`, sub: "pasan las revisiones" },
    { id: "doubtful", layer: 4, y: 330, value: u.doubtful, kind: "warn", title: `${fmtNumber(u.doubtful)} filas`, sub: "dudosas, se marcan" },
    { id: "sentences", layer: 5, y: 110, value: trusted, kind: "out", title: "Frases", sub: "y comparaciones", note: "Nunca con datos dudosos" },
    { id: "charts", layer: 5, y: 275, value: u.used, kind: "out", title: "Gráficos y mapas", sub: "lo dudoso, marcado" },
    { id: "explorer", layer: 5, y: 440, value: p.unique, kind: "out", title: "Explorador", sub: "todas las filas, en CSV" },
  ];

  const edges: NetEdge[] = [
    { from: "pdf", to: "pdfRows", rows: p.pdf.rows },
    { from: "pdf", to: "noTables", rows: 0, kind: "dead" },
    { from: "excel", to: "excelRows", rows: p.excel.rows },
    { from: "pdfRows", to: "dups", rows: pdfDups, kind: "dead" },
    ...(excelDups > 0 ? [{ from: "excelRows", to: "dups", rows: excelDups, kind: "dead" as const }] : []),
    { from: "pdfRows", to: "unique", rows: p.pdf.kept },
    { from: "excelRows", to: "unique", rows: p.excel.kept },
    { from: "unique", to: "used", rows: u.used },
    { from: "unique", to: "unused", rows: unused, kind: "dead" },
    { from: "unique", to: "half", rows: u.halfYear },
    { from: "used", to: "trusted", rows: trusted },
    { from: "used", to: "doubtful", rows: u.doubtful, kind: "warn" },
    { from: "trusted", to: "sentences", rows: trusted },
    { from: "trusted", to: "charts", rows: trusted },
    { from: "doubtful", to: "charts", rows: u.doubtful, kind: "warn" },
    { from: "trusted", to: "explorer", rows: trusted },
    { from: "doubtful", to: "explorer", rows: u.doubtful, kind: "warn" },
    { from: "half", to: "explorer", rows: u.halfYear },
    { from: "unused", to: "explorer", rows: unused, kind: "dead" },
  ];

  // One row followed all the way: its line in the official table, then its sentence on the site.
  const example = getRowExample();
  const robo = example?.sums.find((s) => s.crime === "robo");
  const hurto = example?.sums.find((s) => s.crime === "hurto");
  const profile = example ? getDistrictProfile("san-jose", "pavas") : null;
  const roboCmp = profile?.crimes.find((c) => c.crime === "robo")?.comparison;
  const sentence =
    roboCmp && example && roboCmp.years.length === 1 && roboCmp.years[0] === example.year && roboCmp.verdict.key !== "none"
      ? `En ${example.year} hubo ${fmtRate(roboCmp.value)} ${CRIMES.robo.plural} ${PER_10K}. En un distrito típico del país hubo ${fmtRate(roboCmp.typical)}: aquí hay ${roboCmp.verdict.diff}.`
      : null;

  const spelling = getSpellingExamples(1)[0];

  // The order check, drawn for robberies: the latest year that passed and the latest that failed.
  const roboScores = getRankScores().filter((s) => s.crime === "robo");
  const passed = roboScores.filter((s) => s.rho >= 0.4).sort((a, b) => b.year - a.year)[0];
  // The clearest failure makes the clearest picture.
  const failed = roboScores.filter((s) => s.rho < 0.4).sort((a, b) => a.rho - b.rho)[0];
  const rank = passed && failed ? getRankPicture("robo", [passed.year, failed.year].sort((a, b) => a - b)) : [];

  return (
    <>
      <PageHeader
        crumbs={[{ href: "/expertos", label: "Para expertos" }, { label: "El viaje de los datos" }]}
        title="El viaje de los datos"
        sub="Así llegan las cifras desde los informes oficiales hasta este sitio, paso a paso."
      />

      <section className="wrap py-10 md:py-14" aria-labelledby="recorrido">
        <h2 id="recorrido" className="text-2xl font-extrabold tracking-[-0.02em]">
          El recorrido completo
        </h2>
        <p className="mt-2 max-w-3xl text-lg text-ink-2">
          Cada punto es un grupo de filas de datos. Cada línea es tan gruesa como la cantidad de filas que pasan por ella, y
          los puntitos que se mueven muestran hacia dónde van.
        </p>

        <div className="relative mt-6 overflow-x-auto rounded-xl border border-line bg-surface p-3 md:p-5">
          <DataNetwork
            layers={LAYERS}
            nodes={nodes}
            edges={edges}
            title="Recorrido de los datos, de los informes oficiales al sitio"
            desc={`Se revisan ${p.pdf.files + p.excel.files} archivos. ${p.pdf.withTables} PDF y ${p.excel.files} Excel traen tablas por distrito: ${fmtNumber(p.extracted)} filas. Se quitan ${fmtNumber(p.duplicates)} repetidas. De ${fmtNumber(p.unique)} filas, ${fmtNumber(u.used)} son de año completo con un distrito reconocido, ${fmtNumber(u.halfYear)} son de medio año y ${fmtNumber(unused)} no tienen un distrito reconocido. De las ${fmtNumber(u.used)}, ${fmtNumber(trusted)} pasan las revisiones y ${fmtNumber(u.doubtful)} quedan marcadas como dudosas. Las frases solo usan filas confiables.`}
          />
        </div>
        <p className="mt-2 text-sm text-ink-3 lg:hidden">Deslice el dibujo hacia los lados para ver los seis pasos.</p>

        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-2">
          <li className="flex items-center gap-2">
            <span aria-hidden className="h-2.5 w-7 rounded-full bg-brand-600/50" /> Filas que siguen adelante
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden className="h-2.5 w-7 rounded-full bg-warn" /> Filas dudosas: se muestran marcadas
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden className="size-3.5 rounded-full border-2 border-dashed border-line-strong" /> Filas que se quedan en
            el camino
          </li>
        </ul>

        <details className="group mt-6 rounded-xl border border-line bg-surface">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 font-bold">
            Ver los números en una tabla
            <span className="text-sm text-brand-700 group-open:hidden">Mostrar</span>
            <span className="hidden text-sm text-brand-700 group-open:inline">Ocultar</span>
          </summary>
          <div className="relative overflow-x-auto border-t border-line px-4 pb-4">
            <NetworkTable nodes={nodes} edges={edges} />
          </div>
        </details>
        {updated && <p className="mt-3 text-sm text-ink-3">Números de la importación del {updated}.</p>}
      </section>

      <ol className="wrap" aria-label="Los seis pasos">
        <Step
          index={1}
          id="descargar"
          title="Se descargan los informes"
          visual={
            <FileWaffle
              groups={[
                { label: "Excel", count: p.excel.files, cls: "bg-brand-900" },
                { label: "PDF con tabla por distrito", count: p.pdf.withTables, cls: "bg-brand-600" },
                { label: "PDF sin tabla por distrito", count: noTables, cls: "border border-line-strong bg-sunk" },
              ]}
            />
          }
        >
          <p>
            Cada lunes, un programa visita el sitio del Observatorio de la Violencia, del Ministerio de Justicia y Paz. Ahí
            se publican los informes del OIJ y del Ministerio de Seguridad Pública: atlas, anexos estadísticos e
            infografías. El programa descarga los nuevos y revisa todos.
          </p>
          <p>
            En la última revisión pasaron {n(p.pdf.files + p.excel.files)} archivos: {n(p.pdf.files)} en PDF y {n(p.excel.files)}{" "}
            en Excel. Cada cuadrito del dibujo es uno de ellos.
          </p>
          <p>
            La mayoría de los PDF son informes para leer, perfiles o infografías. Son útiles, pero no traen una tabla con cada
            distrito, así que de ellos no sale ninguna fila.
          </p>
        </Step>

        <Step
          index={2}
          id="leer"
          title="Se leen las tablas"
          visual={
            example && (
              <figure>
                <figcaption className="mb-2 text-sm text-ink-2">
                  Así viene {example.district} ({example.canton}) en el anexo del OIJ de {example.year}. Son tasas {PER_10K}.
                </figcaption>
                <div className="relative overflow-x-auto rounded-xl border border-line bg-surface">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead className="bg-sunk text-ink-2">
                      <tr>
                        <th scope="col" className="px-3 py-2 font-bold">
                          Distrito
                        </th>
                        {example.cells.map((c) => (
                          <th key={c.label} scope="col" className="px-3 py-2 align-bottom font-bold">
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-t border-line">
                        <th scope="row" className="px-3 py-2.5 font-bold text-ink">
                          {example.district}
                        </th>
                        {example.cells.map((c) => (
                          <td key={c.label} className="num px-3 py-2.5 text-ink">
                            {fmtNumber(c.value, 2)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </figure>
            )
          }
        >
          <p>
            En un Excel, la tabla ya viene en filas y columnas, así que se lee directo. Un PDF, en cambio, es como una foto de
            cada página: otro programa (pdfplumber) tiene que adivinar dónde empieza cada columna y cada fila.
          </p>
          <p>
            De los Excel salen {n(p.excel.rows)} filas y de los PDF, {n(p.pdf.rows)}. Cada fila es un dato: un distrito, un año,
            un delito y su tasa.
          </p>
          <Warn>
            Este es el paso más delicado. Si una columna se corre, un número queda en el delito equivocado. Si las filas se
            mezclan, queda en el distrito equivocado. Y a veces el error ya viene en la tabla oficial. Por eso existe el paso 5.
          </Warn>
        </Step>

        <Step
          index={3}
          id="limpiar"
          title="Se limpian y se juntan"
          visual={
            robo &&
            hurto &&
            example && (
              <div className="space-y-6">
                <SumNeuron parts={robo.parts} total={robo.total} result={`Robos en ${example.district}`} />
                <SumNeuron parts={hurto.parts} total={hurto.total} result={`Hurtos en ${example.district}`} />
              </div>
            )
          }
        >
          <p>
            Si el mismo dato aparece en dos archivos, por ejemplo en un atlas y en su anexo, se guarda una sola vez. Así se
            quitaron {n(p.duplicates)} filas repetidas.
          </p>
          <p>
            Las tablas oficiales separan tipos de robo que este sitio cuenta juntos. El programa suma esas columnas, igual que
            una neurona artificial suma lo que le llega:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <span className="font-bold text-ink">Robos:</span> asalto, robo y robo de vehículo.
            </li>
            <li>
              <span className="font-bold text-ink">Hurtos:</span> hurto y tacha de vehículo (robar cosas de un carro).
            </li>
          </ul>
        </Step>

        <Step
          index={4}
          id="ordenar"
          title="Se ordenan por lugar"
          visual={spelling && <MergeNames {...spelling} />}
        >
          <p>
            Un mismo distrito puede venir escrito de varias formas: con o sin tilde, «Fco.» o «Francisco». El programa las une
            en un solo nombre. Al final quedan {n(u.districts)} distritos en {n(u.cantons)} cantones.
          </p>
          <p>
            Un distrito de verdad aparece muchas veces, en varios años. Un nombre que casi no se repite suele ser una fila rota
            de un PDF. {n(unused)} filas quedaron sin un distrito reconocido: no se usan en las páginas, pero se pueden ver en
            el explorador de datos.
          </p>
          <p>
            Las cifras de medio año ({n(u.halfYear)} filas, de enero a junio) no se mezclan con las de año completo. Solo
            aparecen en el explorador.
          </p>
          {u.importAverages > 0 && (
            <p>
              El programa que importa los datos también calculó {n(u.importAverages)} cifras de provincia por su cuenta, sin
              contar los distritos que no tuvieron casos. Salían demasiado altas, así que no las usamos: la cifra de cada
              provincia la calculamos con sus distritos.{" "}
              <Link href="/metodologia#tasa" className="link">
                Cómo la calculamos
              </Link>
            </p>
          )}
        </Step>

        <Step
          index={5}
          id="revisar"
          title="Se revisan"
          visual={rank.length === 2 && <RankPanels pictures={rank} crimePlural={CRIMES.robo.plural} />}
        >
          <p>
            Primero, el programa que importa los datos prueba cada fila de las tablas de 2023 a 2025. Cada tasa es casos por
            10 000 entre la población, así que las tasas de una fila delatan la población que hay detrás. Si no es la del
            distrito, esos números no son de ese distrito. Así vimos, por ejemplo, que en la tabla oficial de 2023 casi todos
            los números estaban tres filas más arriba que su distrito, y los devolvimos a su lugar.{" "}
            <Link href="/metodologia#tablas-oficiales" className="link">
              Lo que encontramos en cada tabla
            </Link>
          </p>
          <p>
            Después, antes de publicar, el sitio revisa todas las cifras de forma automática y busca las que no cuadran con los otros
            años. Una de las revisiones mira el orden de los distritos: de un año a otro, los que tienen más robos suelen ser
            más o menos los mismos.
          </p>
          {rank.length === 2 && (
            <p>
              En el dibujo, cada línea es un distrito. A la izquierda está su lugar en los otros años y a la derecha, su lugar
              en {rank[0].year} o en {rank[1].year}. Si el orden se parece, las líneas van casi derechas. Si las líneas se
              cruzan por todos lados, los números de esa tabla no están en el distrito que les corresponde.
            </p>
          )}
          <p>
            {n(u.doubtful)} de las {n(u.used)} filas no pasaron alguna revisión: casi todas están en tablas enteras que
            fallaron, y unas pocas son números sueltos que no cuadran con los otros años de su distrito. No se borran:
            siguen a la vista, marcadas como dudosas, pero nunca se usan en las frases ni en las comparaciones.{" "}
            <Link href="/metodologia#datos-dudosos" className="link">
              Las cuatro revisiones, explicadas
            </Link>
          </p>
        </Step>

        <Step
          index={6}
          id="publicar"
          title="Se publican"
          visual={
            sentence && (
              <figure className="rounded-xl border border-line bg-surface p-5 md:p-6">
                <figcaption className="text-sm text-ink-2">
                  La fila de {example!.district} termina convertida en esta frase:
                </figcaption>
                <blockquote className="mt-3 text-lg leading-relaxed text-ink md:text-xl">{sentence}</blockquote>
                <p className="mt-4 text-sm text-ink-3">
                  El {fmtNumber(robo!.total, 2)} de la tabla se redondea a {fmtRate(robo!.total)} para que se lea fácil.
                </p>
                <Link href="/mi-zona/san-jose/pavas#robo" className="btn-outline mt-5">
                  Ver la página de {example!.district} <ArrowRight aria-hidden className="size-4" />
                </Link>
              </figure>
            )
          }
        >
          <p>
            Con las filas que pasan, el sitio arma una página para cada uno de los {n(u.districts)} distritos, los{" "}
            {n(u.cantons)} cantones y las 7 provincias. Para cada provincia y para el país calcula el promedio de sus
            distritos.
          </p>
          <p>
            Todo el recorrido se repite solo cada semana. Si un informe nuevo trae un error, las revisiones lo marcan sin que
            nadie tenga que buscarlo.
          </p>
        </Step>
      </ol>

      <section className="border-t border-line bg-surface" aria-labelledby="mas">
        <div className="wrap py-12">
          <h2 id="mas" className="text-xl font-bold">
            Para ver más de cerca
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              { href: "/metodologia", title: "Cómo calculamos las cifras", text: "Tasas, promedios, comparaciones y datos dudosos." },
              { href: "/fuentes", title: "Fuentes", text: "Cada documento oficial, con su enlace." },
              { href: "/datos", title: "Explorador de datos", text: "Todas las filas en una tabla, con descarga en CSV." },
              { href: "/pdfs", title: "Datos leídos de los PDF", text: "Lo que salió de cada informe, fila por fila." },
            ].map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="group block rounded-xl border border-line bg-page p-5 transition-colors hover:border-brand-600">
                  <span className="font-bold group-hover:underline">{l.title}</span>
                  <span className="mt-1 block text-sm text-ink-2">{l.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
