import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getDistrictProfile, getRankPicture, getRankScores, getSpellingExamples } from "@/lib/facts";
import { getCaseExample, getOfficialComparison, getPipeline, getRowExample } from "@/lib/pipeline";
import { CRIMES, PER_10K, fmtNumber, fmtRate, joinList } from "@/lib/crimes";
import DataNetwork, { NetworkTable, type NetEdge, type NetNode } from "./DataNetwork";
import { FileWaffle, MergeNames, RankPanels, SumNeuron } from "./visuals";

export const metadata: Metadata = {
  title: "El viaje de los datos",
  description:
    "Cómo llegan las cifras desde las fuentes oficiales hasta este sitio: se descargan, se leen, se cuentan, se ordenan, se revisan y se publican.",
};

const LAYERS = ["Descargar", "Leer", "Contar y limpiar", "Ordenar", "Revisar", "Publicar"];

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
  const c = p.cases;
  const trusted = u.used - u.doubtful;
  const unused = u.unmatched + u.repeated + u.unreadable;
  const pdfDups = Math.max(0, p.pdf.rows - p.pdf.replaced - p.pdf.kept);
  const excelDups = Math.max(0, p.excel.rows - p.excel.replaced - p.excel.kept);
  const caseDups = c ? Math.max(0, c.rows - c.kept) : 0;
  const noTables = p.pdf.files - p.pdf.withTables;
  const updated = p.checkedAt
    ? new Date(p.checkedAt).toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Costa_Rica" })
    : null;

  const nodes: NetNode[] = [
    { id: "pdf", layer: 0, y: 130, value: p.pdf.rows, title: `${fmtNumber(p.pdf.files)} PDF`, sub: "atlas e informes" },
    { id: "excel", layer: 0, y: 300, value: p.excel.rows, title: `${fmtNumber(p.excel.files)} Excel`, sub: "anexos estadísticos" },
    { id: "pdfRows", layer: 1, y: 105, value: p.pdf.rows, title: `${fmtNumber(p.pdf.rows)} filas`, sub: `de ${fmtNumber(p.pdf.withTables)} PDF con tablas` },
    { id: "noTables", layer: 1, y: 215, value: 0, kind: "dead", title: `${fmtNumber(noTables)} PDF`, sub: "sin tabla por distrito" },
    { id: "excelRows", layer: 1, y: 330, value: p.excel.rows, title: `${fmtNumber(p.excel.rows)} filas`, sub: "de los Excel" },
    { id: "dups", layer: 2, y: c ? 220 : 110, value: p.duplicates, kind: "dead", title: `${fmtNumber(p.duplicates)} filas`, sub: "repetidas, se quitan" },
    { id: "unique", layer: 2, y: c ? 390 : 320, value: p.unique, title: `${fmtNumber(p.unique)} filas`, sub: "sin repetir" },
    { id: "used", layer: 3, y: 200, value: u.used, title: `${fmtNumber(u.used)} filas`, sub: "año completo, por distrito" },
    { id: "unused", layer: 3, y: 360, value: unused, kind: "dead", title: `${fmtNumber(unused)} filas`, sub: "sin distrito reconocido" },
    { id: "half", layer: 3, y: 490, value: u.halfYear, title: `${fmtNumber(u.halfYear)} filas`, sub: "de medio año" },
    { id: "trusted", layer: 4, y: 160, value: trusted, title: `${fmtNumber(trusted)} filas`, sub: "pasan las revisiones" },
    { id: "doubtful", layer: 4, y: 350, value: u.doubtful, kind: "warn", title: `${fmtNumber(u.doubtful)} filas`, sub: "dudosas, se marcan" },
    { id: "sentences", layer: 5, y: 120, value: trusted, kind: "out", title: "Frases", sub: "y comparaciones", note: "Nunca con datos dudosos" },
    { id: "charts", layer: 5, y: 290, value: u.used, kind: "out", title: "Gráficos y mapas", sub: "lo dudoso, marcado" },
    { id: "explorer", layer: 5, y: 465, value: p.unique, kind: "out", title: "Explorador", sub: "todas las filas, en CSV" },
    ...(c
      ? ([
          { id: "cases", layer: 0, y: 470, value: c.rows, title: "Lista de casos", sub: "del OIJ, datos abiertos" },
          { id: "caseRows", layer: 1, y: 470, value: c.rows, title: `${fmtNumber(c.rows)} filas`, sub: "contadas de los casos" },
          { id: "replaced", layer: 2, y: 95, value: p.replaced, kind: "dead", title: `${fmtNumber(p.replaced)} filas`, sub: "las reemplazan los casos" },
        ] satisfies NetNode[])
      : []),
  ];

  const edges: NetEdge[] = [
    { from: "pdf", to: "pdfRows", rows: p.pdf.rows },
    { from: "pdf", to: "noTables", rows: 0, kind: "dead" },
    { from: "excel", to: "excelRows", rows: p.excel.rows },
    ...(c ? [{ from: "cases", to: "caseRows", rows: c.rows }] : []),
    ...(c && p.pdf.replaced > 0 ? [{ from: "pdfRows", to: "replaced", rows: p.pdf.replaced, kind: "dead" as const }] : []),
    ...(c && p.excel.replaced > 0 ? [{ from: "excelRows", to: "replaced", rows: p.excel.replaced, kind: "dead" as const }] : []),
    { from: "pdfRows", to: "dups", rows: pdfDups, kind: "dead" },
    ...(excelDups > 0 ? [{ from: "excelRows", to: "dups", rows: excelDups, kind: "dead" as const }] : []),
    ...(caseDups > 0 ? [{ from: "caseRows", to: "dups", rows: caseDups, kind: "dead" as const }] : []),
    { from: "pdfRows", to: "unique", rows: p.pdf.kept },
    { from: "excelRows", to: "unique", rows: p.excel.kept },
    ...(c ? [{ from: "caseRows", to: "unique", rows: c.kept }] : []),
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

  // One row of an official table, as the import reads it.
  const example = getRowExample();
  // One district counted from the case records, followed all the way to its sentence on the site.
  const counted = c ? getCaseExample() : null;
  const roboSum = counted?.sums.find((s) => s.crime === "robo");
  const hurtoSum = counted?.sums.find((s) => s.crime === "hurto");
  const profile = counted ? getDistrictProfile("san-jose", "pavas") : null;
  const roboCmp = profile?.crimes.find((x) => x.crime === "robo")?.comparison;
  const sentence =
    roboCmp && counted && roboCmp.years.length === 1 && roboCmp.years[0] === counted.year && roboCmp.verdict.key !== "none"
      ? `En ${counted.year} hubo ${fmtRate(roboCmp.value)} ${CRIMES.robo.plural} ${PER_10K}. En un distrito típico del país hubo ${fmtRate(roboCmp.typical)}: aquí hay ${roboCmp.verdict.diff}.`
      : null;
  // The year an official table and the case records differ the most, for theft,
  // and the years of the case records with no official robbery table.
  const official = getOfficialComparison();
  const gap = official
    .filter((x) => x.crime === "hurto" && x.records > 0 && !x.broken)
    .sort((a, b) => a.official / a.records - b.official / b.records)[0];
  const noTable = c ? c.years.filter((y) => !official.some((x) => x.crime === "robo" && x.year === y)) : [];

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
        sub="Así llegan las cifras desde las fuentes oficiales hasta este sitio, paso a paso."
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
            title="Recorrido de los datos, de las fuentes oficiales al sitio"
            desc={`Se revisan ${p.pdf.files + p.excel.files} archivos. ${p.pdf.withTables} PDF y ${p.excel.files} Excel traen tablas por distrito: ${fmtNumber(p.extracted)} filas.${c ? ` De la lista de casos del OIJ se cuentan ${fmtNumber(c.rows)} filas de robos, hurtos y homicidios, que reemplazan las ${fmtNumber(p.replaced)} filas de esos delitos en las tablas.` : ""} Se quitan ${fmtNumber(p.duplicates)} repetidas. De ${fmtNumber(p.unique)} filas, ${fmtNumber(u.used)} son de año completo con un distrito reconocido, ${fmtNumber(u.halfYear)} son de medio año y ${fmtNumber(unused)} no tienen un distrito reconocido. De las ${fmtNumber(u.used)}, ${fmtNumber(trusted)} pasan las revisiones y ${fmtNumber(u.doubtful)} quedan marcadas como dudosas. Las frases solo usan filas confiables.`}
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
          title="Se descargan los datos"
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
          {c && (
            <p>
              Además, el programa descarga del sitio de datos abiertos del OIJ la lista de casos de robo, hurto y homicidio
              denunciados, mes por mes, de {c.years[0]} a {c.years[c.years.length - 1]}: {n(c.cases)} casos. Y del INEC
              (Instituto Nacional de Estadística y Censos) toma cuántas personas viven en cada distrito cada año.
            </p>
          )}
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
                        {example.cells.map((cell) => (
                          <th key={cell.label} scope="col" className="px-3 py-2 align-bottom font-bold">
                            {cell.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-t border-line">
                        <th scope="row" className="px-3 py-2.5 font-bold text-ink">
                          {example.district}
                        </th>
                        {example.cells.map((cell) => (
                          <td key={cell.label} className="num px-3 py-2.5 text-ink">
                            {fmtNumber(cell.value, 2)}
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
          {c && (
            <p>
              De estas tablas salen las violaciones y los datos del Ministerio de Seguridad Pública. Los robos, hurtos y
              homicidios, en cambio, los contamos nosotros con la lista de casos (paso 3). Esas columnas de las tablas ya no
              se muestran; las de robos y hurtos solo sirven para revisar cada tabla.
            </p>
          )}
          <Warn>
            Este es el paso más delicado. Si una columna se corre, un número queda en el delito equivocado. Si las filas se
            mezclan, queda en el distrito equivocado. Y a veces el error ya viene en la tabla oficial. Por eso existe el paso 5.
          </Warn>
        </Step>

        <Step
          index={3}
          id="contar"
          title="Se cuentan los casos y se limpian"
          visual={
            counted &&
            roboSum &&
            hurtoSum && (
              <figure className="space-y-6">
                <figcaption className="text-sm text-ink-2">
                  Casos de {counted.district} ({counted.canton}) en {counted.year}, en la lista del OIJ.
                </figcaption>
                <SumNeuron parts={roboSum.parts} total={roboSum.total} result={`Robos en ${counted.district}`} digits={0} />
                <SumNeuron parts={hurtoSum.parts} total={hurtoSum.total} result={`Hurtos en ${counted.district}`} digits={0} />
                <p className="num rounded-lg bg-sunk px-4 py-3 font-bold text-ink">
                  {fmtNumber(roboSum.total)} robos ÷ {fmtNumber(counted.population)} habitantes × 10&nbsp;000 ={" "}
                  {fmtNumber(roboSum.rate, 2)} robos {PER_10K}
                </p>
              </figure>
            )
          }
        >
          {c ? (
            <>
              <p>
                Para robos, hurtos y homicidios no usamos las tasas de las tablas oficiales. De un año a otro, esas tablas
                cambiaron lo que cuentan como robo o como hurto, y eso movía las cifras aunque la realidad no cambiara.
                {gap && (
                  <>
                    {" "}
                    Por ejemplo, los hurtos de la tabla de {gap.year} suman unos {n(Math.round(gap.official / 100) * 100)}{" "}
                    casos en todo el país, y la lista de casos del OIJ de ese año tiene {n(gap.records)}.
                  </>
                )}
                {noTable.length > 0 && <> Además, de {joinList(noTable.map(String))} no encontramos una tabla oficial por distrito.</>}
              </p>
              <p>
                Por eso contamos los casos de la lista, con las mismas reglas todos los años. El programa junta los tipos de
                caso que este sitio cuenta como un solo delito, igual que una neurona artificial suma lo que le llega:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <span className="font-bold text-ink">Robos:</span> asalto, robo y robo de vehículo.
                </li>
                <li>
                  <span className="font-bold text-ink">Hurtos:</span> hurto y tacha de vehículo (robar cosas de un carro).
                </li>
                <li>
                  <span className="font-bold text-ink">Homicidios:</span> homicidio.
                </li>
              </ul>
              <p>
                Después divide entre la población del distrito y multiplica por 10&nbsp;000. Así salen {n(c.rows)} filas: una
                por distrito, año y delito. Los {n(c.withoutDistrict)} casos que no dicen en qué distrito pasaron no entran en
                ningún distrito.
              </p>
              <p>
                Si el mismo dato aparece en dos archivos, por ejemplo en un atlas y en su anexo, se guarda una sola vez. Así se
                quitaron {n(p.duplicates)} filas repetidas. Y las {n(p.replaced)} filas de robos, hurtos y homicidios de las
                tablas se apartan, porque las reemplazan los casos contados.
              </p>
            </>
          ) : (
            <p>
              Si el mismo dato aparece en dos archivos, por ejemplo en un atlas y en su anexo, se guarda una sola vez. Así se
              quitaron {n(p.duplicates)} filas repetidas.
            </p>
          )}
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
            {n(u.doubtful)} de las {n(u.used)} filas no pasaron alguna revisión:{" "}
            {n(u.doubtful - u.doubtfulSingle - u.doubtfulBlock)} están en tablas enteras que fallaron
            {u.doubtfulBlock > 0 ? (
              <>
                , {n(u.doubtfulBlock)} son de una provincia cuyos números de ese año no cuadran con los del resto del país
                y{" "}
              </>
            ) : (
              " y "
            )}
            {n(u.doubtfulSingle)} son números sueltos que no cuadran. No se borran: siguen a la vista, marcadas como dudosas,
            pero nunca se usan en las frases ni en las comparaciones.{" "}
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
                  Los robos de {counted!.district} terminan convertidos en esta frase:
                </figcaption>
                <blockquote className="mt-3 text-lg leading-relaxed text-ink md:text-xl">{sentence}</blockquote>
                <p className="mt-4 text-sm text-ink-3">
                  El {fmtNumber(roboSum!.rate, 2)} del paso 3 se redondea a {fmtRate(roboSum!.rate)} para que se lea fácil.
                </p>
                <Link href="/mi-zona/san-jose/pavas#robo" className="btn-outline mt-5">
                  Ver la página de {counted!.district} <ArrowRight aria-hidden className="size-4" />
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
