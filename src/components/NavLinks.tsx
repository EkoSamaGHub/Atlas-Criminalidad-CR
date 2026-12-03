"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: { href: string; label: string; short?: string; match: (p: string) => boolean }[] = [
  { href: "/", label: "Inicio", match: (p: string) => p === "/" },
  { href: "/mi-zona", label: "Mi zona", match: (p: string) => p.startsWith("/mi-zona") },
  { href: "/mapa", label: "Mapa", match: (p: string) => p.startsWith("/mapa") || p.startsWith("/provincias") },
  { href: "/tendencias", label: "Tendencias", match: (p: string) => p.startsWith("/tendencias") },
  {
    href: "/expertos",
    label: "Para expertos",
    short: "Expertos",
    match: (p: string) =>
      ["/expertos", "/datos", "/pdfs", "/fuentes", "/metodologia", "/analisis"].some((x) => p.startsWith(x)),
  },
];

export default function NavLinks() {
  const pathname = usePathname() ?? "/";
  return (
    <nav aria-label="Principal" className="-mx-1.5 w-[calc(100%+0.75rem)] overflow-x-auto [scrollbar-width:none] md:mx-0 md:ml-auto md:w-auto [&::-webkit-scrollbar]:hidden">
      <ul className="flex w-max min-w-full items-stretch justify-between md:h-16 md:min-w-0 md:justify-start">
        {LINKS.map((l) => {
          const active = l.match(pathname);
          return (
            <li key={l.href} className="flex">
              <Link
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex items-center whitespace-nowrap px-1.5 py-3 text-[0.9375rem] min-[380px]:px-2.5 transition-colors duration-150 md:px-3 md:py-0 ${
                  active ? "font-bold text-white" : "text-brand-100/85 hover:text-white"
                }`}
              >
                {l.short ? (
                  <>
                    <span className="md:hidden">{l.short}</span>
                    <span className="hidden md:inline">{l.label}</span>
                  </>
                ) : (
                  l.label
                )}
                {active && (
                  <span aria-hidden className="absolute inset-x-1.5 bottom-0 min-[380px]:inset-x-2.5 h-[3px] rounded-t-full bg-brand-200 md:inset-x-3" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
