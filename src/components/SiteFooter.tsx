import Link from "next/link";
import CountryMark from "./CountryMark";

const EXPLORE = [
  { href: "/mi-zona", label: "Buscar mi zona" },
  { href: "/mapa", label: "Mapa por provincia" },
  { href: "/tendencias", label: "¿Sube o baja?" },
  { href: "/expertos", label: "Para expertos" },
];

const PROJECT = [
  { href: "/metodologia", label: "Cómo calculamos" },
  { href: "/fuentes", label: "Fuentes de los datos" },
  { href: "https://github.com/EkoSamaGHub/atlas-criminalidad-cr", label: "Código abierto en GitHub", external: true },
  { href: "https://ko-fi.com/ekodev", label: "Apoyar el proyecto en Ko-fi", external: true },
];

export default function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line bg-sunk text-sm text-ink-2">
      <div className="wrap grid gap-10 py-12 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="max-w-md">
          <Link href="/" className="inline-flex items-center gap-2 font-bold text-ink">
            <CountryMark className="h-5 w-auto text-brand-700" />
            Atlas Criminalidad CR
          </Link>
          <p className="mt-3">
            Un proyecto independiente que traduce las estadísticas oficiales del OIJ y del Ministerio de Seguridad
            Pública a palabras simples.
          </p>
          <p className="mt-3 text-ink-3">
            No es un sitio del gobierno ni está afiliado al OIJ, al MSP ni al INEC. Los datos son públicos y se usan con
            fines informativos.
          </p>
        </div>

        <nav aria-label="Explorar">
          <h2 className="font-bold text-ink">Explorar</h2>
          <ul className="mt-3 space-y-2">
            {EXPLORE.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="hover:text-ink hover:underline">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="El proyecto">
          <h2 className="font-bold text-ink">El proyecto</h2>
          <ul className="mt-3 space-y-2">
            {PROJECT.map((l) => (
              <li key={l.href}>
                {l.external ? (
                  <a href={l.href} target="_blank" rel="noopener noreferrer" className="hover:text-ink hover:underline">
                    {l.label}
                  </a>
                ) : (
                  <Link href={l.href} className="hover:text-ink hover:underline">
                    {l.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-line">
        <div className="wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-5 text-xs text-ink-3">
          <p>
            Hecho en Costa Rica por{" "}
            <a href="https://eko-dev-page.vercel.app/" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
              EKO Dev
            </a>
            . Fuentes: OIJ, MSP e INEC.
          </p>
          <Link href="/admin" className="hover:text-ink hover:underline">
            Administración
          </Link>
        </div>
      </div>
    </footer>
  );
}
