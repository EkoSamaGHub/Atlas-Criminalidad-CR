import type { Metadata } from "next";
import Link from "next/link";
import { CRIMES, PER_10K, fmtNumber, fmtPct, fmtRate, fmtTimes, joinList, missingYearsText } from "@/lib/crimes";
import { getMissingYears, getProvinceBlocks, getRankScores, getSingleValueCheck, moveWords } from "@/lib/facts";
import { getCaseTotals, getOfficialComparison, getPipeline, getTableChecks, type TableCheck } from "@/lib/pipeline";
import {
  ArrowDown,
  ArrowUp,
  ChevronsDown,
  ChevronsUp,
  CircleCheck,
  Equal,
  ExternalLink,
  TriangleAlert,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Cómo calculamos",
  description:
    "Qué es una tasa por cada 10 000 habitantes, cómo comparamos con el país, cómo marcamos los datos dudosos, de dónde salen los datos y con qué está hecho el sitio.",
};

const OBSERVATORIO = "https://observatorio.mj.go.cr";
const GITHUB = "https://github.com/EkoSamaGHub/atlas-criminalidad-cr";

const TOC = [
  { id: "tasa", label: "Qué es una tasa" },
  { id: "comparar", label: "Cómo comparamos con el país" },
  { id: "datos-dudosos", label: "Cómo marcamos los datos dudosos" },
  { id: "fuentes", label: "De dónde salen los datos" },
  { id: "casos", label: "Por qué contamos los casos" },
  { id: "proceso", label: "Cómo procesamos los datos" },
  { id: "limites", label: "Lo que los datos no dicen" },
  { id: "tecnologia", label: "Con qué está hecho" },
];

// Mirrors verdictFor() in src/lib/crimes.ts.
const VERDICTS = [
  { label: "Mucho más alto", when: "Más del doble.", Icon: ChevronsUp, cls: "bg-above-bg text-above-ink" },
  { label: "Más alto", when: "Entre 25% más y el doble.", Icon: ArrowUp, cls: "bg-above-bg text-above-ink" },
  { label: "Parecido", when: "Entre 20% menos y 25% más.", Icon: Equal, cls: "bg-near-bg text-ink-2" },
  { label: "Más bajo", when: "Entre 20% y 50% menos.", Icon: ArrowDown, cls: "bg-below-bg text-below-ink" },
  { label: "Mucho más bajo", when: "Menos de la mitad.", Icon: ChevronsDown, cls: "bg-below-bg text-below-ink" },
];

const SOURCES = [
  {
    name: "OIJ",
    full: "Organismo de Investigación Judicial",
    desc: "La lista de casos de robo, hurto y homicidio denunciados, uno por uno, con el distrito donde pasaron: con ella contamos esos tres delitos. Y sus anexos estadísticos, con una tasa por cada 10 000 habitantes para cada distrito: de ahí salen las violaciones.",
  },
  {
    name: "MSP",
    full: "Ministerio de Seguridad Pública",
    desc: "Casos atendidos por la Fuerza Pública: violencia doméstica, violencia contra las mujeres, drogas y armas.",
  },
  {
    name: "INEC",
    full: "Instituto Nacional de Estadística y Censos",
    desc: "Cuántas personas viven en cada distrito cada año. Con esa población calculamos las tasas de robos, hurtos y homicidios; el OIJ y el MSP la usan para las tasas de sus tablas.",
  },
];

const OIJ_DATOS = "https://pjenlinea3.poder-judicial.go.cr/estadisticasoij/";
const INEC = "https://inec.cr/estadisticas-fuentes/estadisticas-demograficas";

const STEPS = [
  {
    title: "Descargamos",
    desc: "Un programa revisa el sitio del Observatorio de la Violencia y descarga los anexos estadísticos, en Excel y en PDF. También descarga la lista de casos del OIJ, mes por mes.",
  },
  {
    title: "Leemos los PDF",
    desc: "Otro programa saca las tablas de los PDF y prueba cada fila contra la población de su distrito, para encontrar números corridos o columnas que no corresponden.",
  },
  {
    title: "Contamos los casos",
    desc: "Para robos, hurtos y homicidios, contamos los casos de cada distrito y año en la lista del OIJ y los dividimos entre la población del INEC. Esas cifras reemplazan las de las tablas.",
  },
  {
    title: "Limpiamos",
    desc: "Unificamos los nombres de provincias, cantones, distritos y delitos, y corregimos tildes. Descartamos nombres de distrito rotos: un distrito real aparece en varios años.",
  },
  {
    title: "Revisamos",
    desc: "Corremos las revisiones automáticas de datos dudosos que se explican arriba.",
  },
  {
    title: "Publicamos",
    desc: "Los datos quedan en archivos que el sitio lee directamente, sin una base de datos aparte.",
  },
];

const LIMITS = [
  {
    title: "Solo cuentan lo que se registra.",
    desc: "Muchos delitos nunca se denuncian, sobre todo la violencia doméstica, los robos pequeños y los delitos sexuales. La cantidad real es mayor.",
  },
  {
    title: "Los datos del MSP miden el trabajo de la policía.",
    desc: "Más casos de drogas o de armas pueden significar más operativos, no necesariamente más delito.",
  },
  {
    title: "Las tablas oficiales también se equivocan.",
    desc: "De 2023 a 2025 cada fila se prueba contra la población de su distrito, y ahí aparecieron errores en las propias tablas oficiales. Las de 2016 vienen de PDF y no tienen esa prueba.",
  },
  {
    title: "La forma de contar puede cambiar.",
    desc: "En violaciones y en los datos del MSP, la tabla de un año puede contar distinto que la de otro. Compare esos años con cuidado. Los robos, hurtos y homicidios los contamos siempre con las mismas reglas.",
  },
  {
    title: "La lista de casos cambia un poco con el tiempo.",
    desc: "El OIJ corrige su lista: un caso puede cambiar de delito o de lugar. Por eso las cifras del último año pueden moverse un poco, y el sistema vuelve a descargarlo una vez al mes.",
  },
  {
    title: "Hay años incompletos.",
    desc: "Algunos archivos cubren solo de enero a junio. En las páginas principales usamos solo años completos; los semestres se ven en el explorador de datos.",
  },
  {
    title: "Las cifras de provincia y del país son promedios.",
    desc: "Son el promedio de sus distritos, no la tasa oficial. Pueden ser un poco distintas de las cifras que publica el OIJ para todo el país.",
  },
];

const PROMISES = [
  "No cambiamos las cifras de las tablas oficiales: solo limpiamos nombres, devolvemos a su distrito los números corridos y calculamos promedios.",
  "Los robos, hurtos y homicidios los contamos con la lista de casos del OIJ, siempre con las mismas reglas.",
  "Cada fila guarda de qué archivo salió.",
  "Los datos dudosos se marcan donde aparecen y nunca alimentan las frases principales.",
  "Solo comparamos cifras del mismo tipo y del mismo período.",
  "El código es abierto y cualquiera puede revisarlo.",
];

// From the old site footer, with versions matching package.json.
const STACK = [
  { label: "Sitio web", items: ["Next.js 16", "React 19", "TypeScript", "Tailwind CSS 4", "Lucide Icons"] },
  { label: "Mapas y gráficos", items: ["MapLibre GL", "Recharts", "GeoJSON"] },
  { label: "Inteligencia artificial", items: ["API de Claude (Anthropic)"] },
  { label: "Procesamiento de datos", items: ["Python 3", "pdfplumber", "Node.js", "XLSX", "Cheerio"] },
  { label: "Infraestructura", items: ["Vercel", "GitHub", "GitHub Actions", "Actualización automática semanal"] },
  { label: "Privacidad", items: ["Sin cookies para visitantes", "Sin rastreo", "Sin publicidad", "Código abierto"] },
];

const H2 = "text-2xl font-bold text-ink md:text-[1.75rem]";
const H3 = "text-xl font-bold text-ink";

/** "OIJ 2023", "MSP 2024", "OIJ 2025, primer semestre": who published the table, and for when. */
function tableLabel(c: TableCheck): string {
  const who = /msp/i.test(c.file) ? "MSP" : "OIJ";
  const half = /semestre|\bI-20\d\d/i.test(c.file) ? ", primer semestre" : "";
  return `${who} ${c.year ?? ""}${half}`;
}

export default function MetodologiaPage() {
  const checks = getTableChecks();
  const single = getSingleValueCheck();
  const ex = single.example;
  const aside = single.aside.example;
  const pipe = getPipeline();
  const cases = getCaseTotals();
  const official = getOfficialComparison();
  const blocks = getProvinceBlocks();
  const rankFails = getRankScores()
    .filter((r) => r.rho < 0.4)
    .sort((a, b) => a.year - b.year);
  const missing = getMissingYears();
  const limits = [
    ...LIMITS,
    ...(pipe?.cases && pipe.cases.cases > 0
      ? [
          {
            title: "Algunos casos no dicen dónde pasaron.",
            desc: `En la lista del OIJ, ${fmtNumber(pipe.cases.withoutDistrict)} de ${fmtNumber(pipe.cases.cases)} casos (${fmtNumber((100 * pipe.cases.withoutDistrict) / pipe.cases.cases, 1)}%) no dicen en qué distrito pasaron. Esos no entran en las cifras por distrito.`,
          },
        ]
      : []),
    {
      title: "Faltan datos.",
      desc: `${missing.length ? `No hay datos por distrito ${missingYearsText(missing)}. ` : ""}Las cifras de un distrito nuevo empiezan el año en que el OIJ empezó a registrarlo por separado.`,
    },
  ];
  // An official table's cases next to the case records, by crime and year.
  const cmpCell = (crime: "robo" | "hurto" | "homicidio", year: number) => official.find((x) => x.crime === crime && x.year === year);
  const brokenTables = official.filter((x) => x.broken);
  /** Cases a table's rates add up to are approximate (older populations): round them. */
  const approx = (v: number) => fmtNumber(v >= 1000 ? Math.round(v / 100) * 100 : Math.round(v / 10) * 10);
  const hurtoLow = official
    .filter((x) => x.crime === "hurto" && x.records > 0 && !x.broken)
    .sort((a, b) => a.official / a.records - b.official / b.records)[0];
  const homGap = official
    .filter((x) => x.crime === "homicidio" && x.records > 0 && !x.broken)
    .sort((a, b) => a.official / a.records - b.official / b.records)[0];
  return (
    <div className="wrap py-8 md:py-12">
      <Link
        href="/expertos"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline"
      >
        <span aria-hidden>←</span> Para expertos
      </Link>
      <h1 className="mt-2 text-3xl font-bold text-ink md:text-4xl">Cómo calculamos las cifras</h1>
      <p className="mt-3 max-w-[65ch] text-ink-2">
        Todo dato de este sitio viene de fuentes oficiales. Aquí explicamos qué significa cada cifra, cómo comparamos
        los lugares, cómo detectamos datos dudosos y qué límites tienen los datos.
      </p>

      <div className="mt-8 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
        <nav
          aria-labelledby="indice"
          className="rounded-xl border border-line bg-surface p-4 lg:sticky lg:top-6 lg:self-start lg:border-0 lg:bg-transparent lg:p-0"
        >
          <h2 id="indice" className="font-bold text-ink">
            En esta página
          </h2>
          <ol className="mt-1">
            {TOC.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} className="inline-flex min-h-11 items-center text-brand-700 hover:underline">
                  {t.label}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-10 max-w-[68ch] space-y-16 text-ink-2 lg:mt-0">
          {/* 1. Rates */}
          <section id="tasa" aria-labelledby="tasa-t" className="scroll-mt-6">
            <h2 id="tasa-t" className={H2}>
              Qué es una tasa por cada 10&nbsp;000 habitantes
            </h2>
            <p className="mt-3">
              Una tasa dice cuántos casos hubo por cada 10&nbsp;000 personas que viven en un lugar. Sirve para comparar
              lugares de distinto tamaño: un cantón grande casi siempre tiene más casos que uno pequeño, pero eso no
              quiere decir que ahí el riesgo sea mayor.
            </p>

            <div className="mt-5 rounded-xl border border-line bg-surface p-5">
              <p className="font-bold text-ink">Un ejemplo</p>
              <p className="mt-2">En el distrito A viven 20&nbsp;000 personas y en un año hubo 30 robos.</p>
              <p className="num mt-3 rounded-lg bg-sunk px-4 py-3 font-bold text-ink">
                30 robos ÷ 20&nbsp;000 habitantes × 10&nbsp;000 = 15 robos por cada 10&nbsp;000 habitantes
              </p>
              <p className="mt-3">
                En el distrito B viven 5&nbsp;000 personas y hubo 15 robos. Su tasa es 30. Tuvo menos robos que A, pero
                el doble de tasa: para la cantidad de gente que vive ahí, hubo más robos.
              </p>
            </div>

            <h3 className={`mt-8 ${H3}`}>La tasa se calcula con quienes viven ahí</h3>
            <p className="mt-2">
              Para la tasa de un distrito se usa la cantidad de personas que viven en él, no la de quienes llegan a
              trabajar, estudiar, comprar o pasear. Por eso los distritos comerciales o turísticos, con muchos visitantes y
              pocos vecinos, salen con tasas muy altas.
            </p>
            <p className="mt-3">
              Por ejemplo, Carmen, en el centro de San José, tiene tasas de robos y de hurtos decenas de veces más altas
              que un distrito típico. Ahí llega mucha gente cada día, pero vive poca, así que cada caso pesa mucho en la
              tasa. Tome esto en cuenta al comparar un distrito comercial o turístico con uno donde casi todo son casas.
            </p>

            <h3 className={`mt-8 ${H3}`}>De dónde salen las cifras de una provincia y del país</h3>
            <p className="mt-2">
              Las tablas oficiales traen la tasa de cada distrito, pero no cuántos casos ni cuántas personas hay detrás de
              cada tasa. Por eso, la cifra de una provincia es el promedio de las tasas de sus distritos, y la del país es
              el promedio de todos los distritos. Lo hacemos igual con robos, hurtos y homicidios, aunque de esos sí
              sabemos los casos, para que todos los delitos se calculen de la misma forma.
            </p>
            <p className="mt-3">
              En violaciones, las tablas solo traen los distritos que tuvieron casos. Si un distrito aparece ese año en la
              tabla oficial (tiene una fila de robos) pero no tiene fila de violaciones, es que no tuvo violaciones: cuenta
              como cero. Si lo dejáramos fuera, el promedio saldría más alto de lo que es. En robos, hurtos y homicidios no
              hace falta: la lista de casos del OIJ cubre todos los distritos, y un distrito sin casos tiene cero.
            </p>
            <p className="mt-3">
              La tasa oficial del país se calcula con el total de casos y de habitantes, así que da más peso a los
              distritos con más gente. Por eso nuestro promedio puede ser un poco distinto de esa cifra oficial.
            </p>
          </section>

          {/* 2. Comparisons */}
          <section id="comparar" aria-labelledby="comparar-t" className="scroll-mt-6">
            <h2 id="comparar-t" className={H2}>
              Cómo comparamos con el país
            </h2>
            <p className="mt-3">
              Un distrito se compara con <strong className="font-bold text-ink">un distrito típico</strong> del país. Si
              ordenamos todos los distritos de menos a más casos, el distrito típico es el que queda en el medio: la mitad
              tiene más casos y la otra mitad, menos. Los expertos le dicen la mediana.
            </p>
            <p className="mt-3">
              No usamos el promedio para esto porque unos pocos distritos con cifras enormes, como el centro de San José,
              lo suben mucho. En hurtos, por ejemplo, el promedio de los distritos es más del doble que el distrito
              típico. Con el promedio, muchos distritos salían «por debajo del promedio» aunque tuvieran más hurtos que la
              mayoría.
            </p>
            <p className="mt-3">
              Una provincia se compara con el promedio del país, porque las dos cifras son promedios de distritos. En
              todos los casos lo decimos con palabras y una flecha, no solo con un color:
            </p>
            <div className="mt-5 overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">
                  Cómo se compara un lugar con un distrito típico o con el promedio del país
                </caption>
                <thead className="bg-sunk text-sm text-ink-2">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Lo que decimos
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Cuándo, frente a la cifra con que se compara
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {VERDICTS.map(({ label, when, Icon, cls }) => (
                    <tr key={label} className="border-t border-line">
                      <th scope="row" className="px-4 py-3 align-top font-normal">
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pl-1.5 pr-2.5 text-sm font-bold ${cls}`}
                        >
                          <Icon aria-hidden className="size-4 shrink-0" strokeWidth={2.75} />
                          {label}
                        </span>
                      </th>
                      <td className="px-4 py-3 align-top">{when}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4">
              Si un lugar no tiene casos en ese período, decimos «Sin casos registrados».
            </p>

            <h3 className={`mt-8 ${H3}`}>Delitos poco frecuentes</h3>
            <p className="mt-2">
              Los homicidios y las violaciones son poco frecuentes. En un distrito pequeño, un solo caso puede subir mucho
              la tasa de un año, y en la mayoría de los distritos no hay ningún caso en un año dado. Por eso, para
              comparar distritos en estos dos delitos, usamos juntos los últimos 3 años con datos confiables. En los demás
              delitos usamos el último año confiable.
            </p>
          </section>

          {/* 3. Doubtful data */}
          <section id="datos-dudosos" aria-labelledby="dudosos-t" className="scroll-mt-6">
            <h2 id="dudosos-t" className={H2}>
              Cómo marcamos los datos dudosos
            </h2>
            <p className="mt-3">
              Cada vez que se actualizan los datos, el sitio revisa todas las cifras de forma automática. Busca valores
              que no cuadran con los otros años. Hace cuatro revisiones, además de la prueba de población de cada tabla
              oficial que explicamos más abajo:
            </p>

            <ol className="mt-5 space-y-4">
              <li className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-lg font-bold text-ink">1. El nivel del país</h3>
                <p className="mt-2">
                  Para cada delito comparamos el promedio del país de cada año con la mediana de todos los años (el valor
                  del medio cuando se ordenan de menor a mayor). Si un año queda por debajo de 0,4 veces o por encima de 2,5
                  veces esa mediana, lo marcamos como dudoso.
                </p>
                <p className="mt-2">
                  Por ejemplo, en la tabla del MSP de 2024 las detenciones por drogas salen muchísimo más bajas que en
                  todos los demás años. Un cambio así casi nunca es real: suele ser un error en la tabla.
                </p>
              </li>
              <li className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-lg font-bold text-ink">2. El nivel de cada provincia</h3>
                <p className="mt-2">
                  Hacemos la misma prueba con cada provincia, comparada con su propia historia. Los valores por distrito
                  también pasan por esta prueba. Como la cifra de una provincia sale de sus distritos, si la tabla de
                  distritos de un año es dudosa, la provincia también lo es.
                </p>
                <p className="mt-2">
                  También miramos si los distritos de una provincia se movieron juntos. Comparamos el número de cada
                  distrito con lo usual en ese distrito (la mediana de sus otros años), y así sabemos cuánto subió o bajó
                  el distrito típico de cada provincia y el del resto del país. Si una provincia queda más de 2,5 veces por
                  encima del resto, o por debajo de 0,4 veces, lo más probable es un error en su parte de la tabla. Entonces
                  marcamos como dudosos los datos de esa provincia de ese año y no los usamos para comparar. El promedio de
                  la provincia y el del país de ese año también quedan marcados, porque se calculan con ellos.
                  {blocks.length === 1
                    ? ` Pasa con los ${CRIMES[blocks[0].crime].plural} de ${blocks[0].year} en ${blocks[0].province}: su distrito típico sale ${moveWords(blocks[0].own)} que en sus otros años, y en el resto del país, ${moveWords(blocks[0].rest)}.`
                    : blocks.length > 1
                      ? ` Pasa con ${joinList(blocks.map((b) => `los ${CRIMES[b.crime].plural} de ${b.year} en ${b.province}`))}.`
                      : " Hoy no pasa en ningún año."}
                </p>
              </li>
              <li className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-lg font-bold text-ink">3. El orden de los distritos</h3>
                <p className="mt-2">
                  De un año a otro, los distritos con más casos suelen ser más o menos los mismos. Si en un año el orden
                  de los distritos, de más a menos casos, no se parece al de los otros años, lo más probable es que los
                  números de la tabla no estén en el distrito que les corresponde.
                </p>
                <p className="mt-2">
                  Para medir ese parecido usamos la correlación de rangos de Spearman: un número entre −1 y 1, donde 1
                  quiere decir el mismo orden y 0, ningún parecido. Comparamos el orden de cada año con el de la mediana
                  de los otros años. Si da menos de 0,4, marcamos como dudosa la tabla de distritos de ese año.{" "}
                  {rankFails.length
                    ? `Pasa con ${joinList(rankFails.map((r) => `los ${CRIMES[r.crime].plural} de ${r.year}`))}.`
                    : "Hoy ningún año da menos de 0,4."}
                </p>
              </li>
              <li className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-lg font-bold text-ink">4. Números sueltos que no cuadran</h3>
                <p className="mt-2">
                  También revisamos cada número de {joinList(single.crimes.map((c) => CRIMES[c].plural))} por separado.
                  Si el de un año es más de {single.factor} veces mayor o menor que lo usual en ese mismo distrito (la
                  mediana de sus otros años, cuando hay al menos tres), lo marcamos como dudoso y lo dejamos fuera de
                  promedios y comparaciones. Los homicidios y las violaciones no pasan por esta prueba: en un distrito
                  pequeño, un solo caso ya mueve mucho la tasa.
                </p>
                {cases && (
                  <p className="mt-2">
                    Los robos y los hurtos los contamos caso por caso, así que sabemos cuántos casos hay detrás de cada tasa.
                    En un distrito con poca gente, unos pocos casos más o menos mueven mucho la tasa. Por eso marcamos uno de
                    esos números solo si una diferencia así casi nunca pasaría por casualidad.
                  </p>
                )}
                {ex && (
                  <p className="mt-2">
                    Por ejemplo, en los {CRIMES[ex.crime].plural} de {ex.year}, {ex.district} ({ex.canton}) sale con una
                    tasa de <span className="num font-bold text-ink">{fmtRate(ex.value)}</span>, cuando en sus otros
                    años ronda <span className="num font-bold text-ink">{fmtRate(ex.usual)}</span>. Con ese número,
                    el promedio de {ex.province} de ese año sería{" "}
                    <span className="num font-bold text-ink">{fmtRate(ex.withIt)}</span> en vez de{" "}
                    <span className="num font-bold text-ink">{fmtRate(ex.without)}</span>.
                  </p>
                )}
                <p className="mt-2">
                  En un año normal salen 3 números así o menos. Si en un mismo año salen {single.tableMin} o más, el
                  problema parece ser de toda la tabla, y marcamos como dudosa la tabla de distritos de ese año.
                  {single.tables.length > 0 && (
                    <>
                      {" "}
                      Pasa con{" "}
                      {joinList(single.tables.map((t) => `los ${CRIMES[t.crime].plural} de ${t.year} (${t.n} distritos)`))}
                      .
                      {single.tables.every((t) => t.lower && (t.year === 2020 || t.year === 2021)) &&
                        " En esos años había restricciones por la pandemia, así que parte de la baja puede ser real, pero no sabemos cuánta."}
                    </>
                  )}
                </p>
                {single.aside.n > 0 && single.aside.withRecords && (
                  <p className="mt-2">
                    Las violaciones salen de las tablas oficiales, donde los datos de un distrito vienen juntos en una fila.
                    Por eso revisamos también los robos y los hurtos de esas filas, aunque ya no los mostramos. Si no cuadran
                    con los otros años del distrito ni con la lista de casos del OIJ (y el problema no es de toda la tabla),
                    la fila pudo leerse mal, y tampoco usamos sus{" "}
                    {joinList(single.aside.crimes.map((c) => CRIMES[c].plural)).replace(" y ", " ni sus ")} de ese año.
                    Así dejamos fuera <span className="num font-bold text-ink">{fmtNumber(single.aside.n)}</span> datos más.
                    {aside && (
                      <>
                        {" "}
                        Por ejemplo, en la tabla de {aside.year}, {aside.district} ({aside.canton}) tiene{" "}
                        <span className="num font-bold text-ink">{fmtRate(aside.value)}</span> {CRIMES[aside.crime].plural}{" "}
                        {PER_10K},{" "}
                        {aside.otherMax === null
                          ? "y no tiene otros años con datos"
                          : aside.otherMax === 0
                            ? `cuando en sus otros años con datos no tiene ${aside.crime === "violacion" ? "ninguna" : "ninguno"}`
                            : `cuando en sus otros años con datos no pasa de ${fmtRate(aside.otherMax)}`}
                        . En esa misma fila, sus {CRIMES[aside.because].plural} son{" "}
                        <span className="num font-bold text-ink">{fmtRate(aside.official)}</span>,{" "}
                        {aside.times >= 1
                          ? `unas ${fmtTimes(aside.times)} veces lo usual (${fmtRate(aside.usual)})`
                          : `${fmtPct(1 - aside.times)} menos que lo usual (${fmtRate(aside.usual)})`}
                        {aside.records !== null && (
                          <>
                            ; en la lista de casos del OIJ son{" "}
                            <span className="num font-bold text-ink">{fmtRate(aside.records)}</span>
                          </>
                        )}
                        .
                      </>
                    )}
                  </p>
                )}
                {single.aside.n > 0 && !single.aside.withRecords && (
                  <p className="mt-2">
                    Pero los datos de un distrito vienen juntos en la tabla oficial de cada año. Por eso, si sus{" "}
                    {joinList(single.crimes.map((c) => CRIMES[c].plural)).replace(" y ", " o sus ")} de un año no cuadran (y
                    el problema no es de toda la tabla), tampoco usamos sus{" "}
                    {joinList(single.aside.crimes.map((c) => CRIMES[c].plural)).replace(" y ", " ni sus ")} de ese año: si la
                    tabla tiene un error en ese distrito, esos datos también pueden tenerlo. Así dejamos fuera{" "}
                    <span className="num font-bold text-ink">{fmtNumber(single.aside.n)}</span> datos más.
                  </p>
                )}
              </li>
            </ol>

            <h3 id="tablas-oficiales" className={`mt-8 scroll-mt-6 ${H3}`}>
              Cómo revisamos las tablas oficiales
            </h3>
            <p className="mt-2">
              En los anexos oficiales, cada tasa es: casos × 10 000 ÷ población del distrito. Por eso, en una misma fila,
              todas las tasas son múltiplos de un mismo número, y de ese número sale la población que hay detrás. Si esa
              población no es la del distrito, los números de la fila no son de ese distrito. El programa que importa los
              datos hace esta prueba con cada fila de las tablas de 2023 a 2025. Una fila que no la pasa queda fuera; una
              columna que no la pasa deja ese delito como dudoso en ese año.
            </p>
            {checks.length > 0 && (
              <ul className="mt-4 grid gap-3 md:grid-cols-2">
                {checks.map((c) => (
                  <li key={c.file} className="rounded-xl border border-line bg-surface p-5">
                    <p className="font-bold text-ink">{tableLabel(c)}</p>
                    <p className="text-xs text-ink-3">{c.file}</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-ink-2">
                      {c.notes.length ? (
                        c.notes.map((n) => <li key={n}>{n}</li>)
                      ) : (
                        <li>Todas las filas pasan la prueba.</li>
                      )}
                      {c.homicides !== null && (
                        <li>
                          Los casos recuperados suman <span className="num font-bold text-ink">{fmtNumber(c.homicides)}</span>{" "}
                          homicidios.{c.year === 2025 ? " El OIJ informó 873 homicidios para 2025." : ""}
                          {cases && c.year !== null && cases.byYear[c.year]
                            ? ` En la lista de casos del OIJ, que es la que usamos, hay ${fmtNumber(cases.byYear[c.year].homicidio)}.`
                            : ""}
                        </li>
                      )}
                    </ul>
                  </li>
                ))}
              </ul>
            )}

            <h3 className={`mt-8 ${H3}`}>Qué pasa con un dato dudoso</h3>
            <p className="mt-2">
              No lo borramos: sigue a la vista, pero marcado. En los gráficos se dibuja como un círculo vacío, y la línea
              que llega a él es punteada. En textos y tablas lleva la etiqueta «Dato dudoso».
            </p>
            <div className="mt-4 rounded-xl border border-line bg-surface p-5">
              <svg
                viewBox="0 0 280 84"
                className="h-auto w-full max-w-sm"
                role="img"
                aria-label="Ejemplo de gráfico: cuatro años con puntos llenos unidos por una línea continua, y un último año con un círculo vacío unido por una línea punteada."
              >
                <line x1="16" x2="264" y1="76" y2="76" stroke="var(--color-line)" strokeWidth="1" />
                <polyline
                  points="20,56 80,50 140,58 200,46"
                  fill="none"
                  stroke="var(--color-place)"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <line
                  x1="200"
                  y1="46"
                  x2="258"
                  y2="14"
                  stroke="var(--color-place)"
                  strokeWidth="3"
                  strokeDasharray="3 5"
                  strokeLinecap="round"
                />
                {[
                  [20, 56],
                  [80, 50],
                  [140, 58],
                  [200, 46],
                ].map(([cx, cy]) => (
                  <circle key={cx} cx={cx} cy={cy} r="5.5" fill="var(--color-place)" stroke="var(--color-surface)" strokeWidth="1.5" />
                ))}
                <circle cx="258" cy="14" r="5.5" fill="var(--color-surface)" stroke="var(--color-place)" strokeWidth="2.5" />
              </svg>
              <ul className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-ink">
                <li className="inline-flex items-center gap-2">
                  <svg width="14" height="14" aria-hidden>
                    <circle cx="7" cy="7" r="5.5" fill="var(--color-place)" />
                  </svg>
                  Dato revisado
                </li>
                <li className="inline-flex items-center gap-2">
                  <svg width="14" height="14" aria-hidden>
                    <circle cx="7" cy="7" r="5" fill="var(--color-surface)" stroke="var(--color-place)" strokeWidth="2" />
                  </svg>
                  Dato dudoso
                </li>
                <li>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-warn-bg py-0.5 pl-1.5 pr-2.5 text-sm font-bold text-warn-ink">
                    <TriangleAlert aria-hidden className="size-4 shrink-0" strokeWidth={2.5} />
                    Dato dudoso
                  </span>
                </li>
              </ul>
            </div>
            <p className="mt-4">
              Nunca usamos un dato dudoso en las frases principales de cada página, ni para decir si algo subió o bajó.
            </p>
            <p className="mt-3">
              Una marca no siempre es un error. En 2020, con la pandemia, parte de algunas bajas puede ser real. Por eso
              cada marca explica su motivo.
            </p>
            <p className="mt-4">
              <Link href="/expertos#calidad" className="link font-bold">
                Vea la lista completa de datos marcados
              </Link>
            </p>
          </section>

          {/* 4. Sources */}
          <section id="fuentes" aria-labelledby="fuentes-t" className="scroll-mt-6">
            <h2 id="fuentes-t" className={H2}>
              De dónde salen los datos
            </h2>
            <p className="mt-3">
              Los datos del OIJ y del MSP los publica el{" "}
              <a href={OBSERVATORIO} target="_blank" rel="noopener noreferrer" className="link">
                Observatorio de la Violencia
                <span className="sr-only"> (abre en otra pestaña)</span>
              </a>
              , del Ministerio de Justicia y Paz, en anexos estadísticos: en Excel de 2018 a 2022, y solo en PDF en 2016
              y de 2023 a 2025.
            </p>
            {cases && (
              <p className="mt-3">
                La lista de casos del OIJ está en su{" "}
                <a href={OIJ_DATOS} target="_blank" rel="noopener noreferrer" className="link">
                  sitio de datos abiertos
                  <span className="sr-only"> (abre en otra pestaña)</span>
                </a>
                , con licencia {cases.license}: se puede usar citando la fuente. La población de cada distrito sale de las{" "}
                <a href={INEC} target="_blank" rel="noopener noreferrer" className="link">
                  estimaciones y proyecciones del INEC
                  <span className="sr-only"> (abre en otra pestaña)</span>
                </a>{" "}
                publicadas en 2025: la población al 30 de junio de cada año.
              </p>
            )}
            <dl className="mt-5 divide-y divide-line rounded-xl border border-line bg-surface">
              {SOURCES.map((s) => (
                <div key={s.name} className="px-5 py-4">
                  <dt className="text-ink">
                    <span className="font-bold">{s.name}</span>
                    <span className="text-ink-2">, {s.full}</span>
                  </dt>
                  <dd className="mt-1">{s.desc}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4">
              Este es un proyecto independiente: no está afiliado a ninguna de estas instituciones.{" "}
              <Link href="/fuentes" className="link">
                Vea la lista completa de publicaciones
              </Link>
              .
            </p>
          </section>

          {/* 4b. Why case records */}
          {cases && official.length > 0 && (
            <section id="casos" aria-labelledby="casos-t" className="scroll-mt-6">
              <h2 id="casos-t" className={H2}>
                Por qué contamos los casos
              </h2>
              <p className="mt-3">
                Las tablas oficiales no cuentan los robos, los hurtos y los homicidios igual todos los años. Si sumamos los
                casos que hay detrás de las tasas de cada tabla y los comparamos con la lista de casos del OIJ del mismo
                año, la diferencia cambia mucho de un año a otro.
                {hurtoLow && (
                  <>
                    {" "}
                    En los hurtos de {hurtoLow.year}, por ejemplo, la tabla suma unos{" "}
                    <span className="num font-bold text-ink">{approx(hurtoLow.official)}</span> casos y la lista tiene{" "}
                    <span className="num font-bold text-ink">{fmtNumber(hurtoLow.records)}</span>.
                  </>
                )}
                {homGap && homGap.official / homGap.records < 0.9 && (
                  <>
                    {" "}
                    En los homicidios de {homGap.year}, la tabla suma unos{" "}
                    <span className="num font-bold text-ink">{approx(homGap.official)}</span> y la lista tiene{" "}
                    <span className="num font-bold text-ink">{fmtNumber(homGap.records)}</span>.
                  </>
                )}
              </p>
              <p className="mt-3">
                Con esas tablas, una subida o una bajada podía ser solo un cambio en la forma de contar. Por eso contamos
                nosotros los casos de la lista, con las mismas reglas todos los años, y los dividimos entre la población de
                cada distrito. Así también tenemos los años sin tabla.
              </p>
              <div className="relative mt-5 overflow-x-auto rounded-xl border border-line bg-surface">
                <table className="w-full border-collapse text-right text-sm">
                  <caption className="sr-only">
                    Casos de todo el país por año: los que suman las tasas de cada tabla oficial, aproximados, y los de la
                    lista de casos del OIJ
                  </caption>
                  <thead className="bg-sunk text-ink-2">
                    <tr>
                      <th scope="col" rowSpan={2} className="px-3 py-2 text-left align-bottom font-bold">
                        Año
                      </th>
                      {(["robo", "hurto", "homicidio"] as const).map((c) => (
                        <th key={c} scope="colgroup" colSpan={2} className="border-l border-line px-3 pt-2 text-center font-bold">
                          {CRIMES[c].name}
                        </th>
                      ))}
                    </tr>
                    <tr>
                      {(["robo", "hurto", "homicidio"] as const).flatMap((c) => [
                        <th key={`${c}-t`} scope="col" className="border-l border-line px-3 pb-2 font-normal">
                          Tabla
                        </th>,
                        <th key={`${c}-l`} scope="col" className="px-3 pb-2 font-normal">
                          Lista
                        </th>,
                      ])}
                    </tr>
                  </thead>
                  <tbody>
                    {cases.years.map((y) => (
                      <tr key={y} className="border-t border-line">
                        <th scope="row" className="num px-3 py-2 text-left font-bold text-ink">
                          {y}
                        </th>
                        {(["robo", "hurto", "homicidio"] as const).flatMap((c) => {
                          const x = cmpCell(c, y);
                          return [
                            <td key={`${c}-t`} className="num border-l border-line px-3 py-2 text-ink-2">
                              {x && !x.broken ? approx(x.official) : "—"}
                            </td>,
                            <td key={`${c}-l`} className="num px-3 py-2 font-bold text-ink">
                              {fmtNumber(cases.inDistricts[y][c])}
                            </td>,
                          ];
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-sm text-ink-3">
                «Tabla»: los casos que suman las tasas de la tabla oficial de ese año (cada tasa por la población de su
                distrito), redondeados porque las tablas usaron estimaciones de población anteriores. «Lista»: los casos de
                la lista del OIJ en los distritos con población conocida. Una raya quiere decir que no hay tabla de ese delito
                para ese año
                {brokenTables.length > 0 &&
                  `, o que sus números no corresponden a sus distritos (${joinList(brokenTables.map((x) => `${CRIMES[x.crime].plural} de ${x.year}`))})`}
                .
              </p>
            </section>
          )}

          {/* 5. Process */}
          <section id="proceso" aria-labelledby="proceso-t" className="scroll-mt-6">
            <h2 id="proceso-t" className={H2}>
              Cómo procesamos los datos
            </h2>
            <p className="mt-3">
              Véalo con dibujos y con los números reales de cada paso en{" "}
              <Link href="/viaje-de-los-datos" className="link font-bold">
                El viaje de los datos
              </Link>
              .
            </p>
            <ol className="mt-5 space-y-5">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span
                    aria-hidden
                    className="num flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-900"
                  >
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-lg font-bold text-ink">{s.title}</h3>
                    <p className="mt-1">{s.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-5">Todo esto se repite solo cada lunes.</p>
          </section>

          {/* 6. Limits */}
          <section id="limites" aria-labelledby="limites-t" className="scroll-mt-6">
            <h2 id="limites-t" className={H2}>
              Lo que los datos no dicen
            </h2>
            <ul className="mt-5 space-y-4">
              {limits.map((l) => (
                <li key={l.title}>
                  <strong className="font-bold text-ink">{l.title}</strong> {l.desc}
                </li>
              ))}
            </ul>

            <h3 className={`mt-10 ${H3}`}>Lo que sí garantizamos</h3>
            <ul className="mt-4 space-y-3">
              {PROMISES.map((p) => (
                <li key={p} className="flex gap-3">
                  <CircleCheck aria-hidden className="mt-1 size-5 shrink-0 text-brand-700" strokeWidth={2.25} />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* 7. Tech stack */}
          <section id="tecnologia" aria-labelledby="tecnologia-t" className="scroll-mt-6">
            <h2 id="tecnologia-t" className={H2}>
              Con qué está hecho
            </h2>
            <p className="mt-3">
              El sitio es de código abierto: puede ver todo el código en{" "}
              <a href={GITHUB} target="_blank" rel="noopener noreferrer" className="link">
                GitHub
                <span className="sr-only"> (abre en otra pestaña)</span>
              </a>
              . Estas son las herramientas que usa:
            </p>
            <dl className="mt-5 divide-y divide-line rounded-xl border border-line bg-surface">
              {STACK.map((g) => (
                <div key={g.label} className="px-5 py-4 sm:flex sm:gap-6">
                  <dt className="font-bold text-ink sm:w-44 sm:shrink-0 sm:pt-1">{g.label}</dt>
                  <dd className="mt-2 flex flex-wrap gap-2 sm:mt-0">
                    {g.items.map((item) => (
                      <span key={item} className="rounded-full bg-sunk px-3 py-1 text-sm text-ink-2">
                        {item}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Next steps */}
          <section aria-labelledby="original-t" className="rounded-xl bg-sunk p-5 md:p-6">
            <h2 id="original-t" className="text-xl font-bold text-ink">
              Revise las fuentes originales
            </h2>
            <p className="mt-2">
              Este sitio ayuda a explorar datos públicos. Para una investigación o una decisión pública, consulte siempre
              los documentos originales.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href="/fuentes" className="btn-primary">
                Ver las fuentes
              </Link>
              <Link href="/datos" className="btn-outline">
                Explorar los datos
              </Link>
              <a href={OBSERVATORIO} target="_blank" rel="noopener noreferrer" className="btn-outline">
                Observatorio de la Violencia
                <ExternalLink aria-hidden className="size-4" />
                <span className="sr-only"> (abre en otra pestaña)</span>
              </a>
              {cases && (
                <a href={OIJ_DATOS} target="_blank" rel="noopener noreferrer" className="btn-outline">
                  Datos abiertos del OIJ
                  <ExternalLink aria-hidden className="size-4" />
                  <span className="sr-only"> (abre en otra pestaña)</span>
                </a>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
