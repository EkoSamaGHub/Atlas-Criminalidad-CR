import type { Metadata } from "next";
import Link from "next/link";
import SearchBox from "@/components/SearchBox";
import { PageHeader } from "@/components/PageHeader";
import { getCantonsByProvince, getSearchIndex } from "@/lib/facts";

export const metadata: Metadata = {
  title: "Mi zona: busque su distrito o cantón",
  description: "Busque su distrito o cantón y vea cómo se compara con el resto de Costa Rica en robos, hurtos, homicidios y violaciones.",
};

export default function MiZonaPage() {
  const items = getSearchIndex();
  const groups = getCantonsByProvince();

  return (
    <>
      <PageHeader title="Mi zona" sub="Escriba el nombre de su distrito o de su cantón.">
        <div className="mt-7 max-w-xl">
          <SearchBox items={items} size="lg" label="Su distrito o cantón" />
        </div>
      </PageHeader>

      <section className="wrap py-12 md:py-16" aria-labelledby="lista">
        <h2 id="lista" className="text-2xl font-extrabold tracking-[-0.02em]">
          O elija de la lista
        </h2>
        <p className="mt-2 text-ink-2">Todos los cantones con datos, ordenados por provincia.</p>

        <div className="mt-8 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map(({ province, cantons }) => (
            <section key={province.slug} aria-labelledby={`p-${province.slug}`}>
              <h3 id={`p-${province.slug}`} className="border-b border-line-strong pb-2 text-lg font-bold">
                <Link href={`/provincias/${province.slug}`} className="hover:underline">
                  {province.name}
                </Link>
              </h3>
              <ul className="mt-2">
                {cantons.map((c) => (
                  <li key={c.slug}>
                    <Link
                      href={`/mi-zona/${c.slug}`}
                      className="flex min-h-10 items-center justify-between gap-3 border-b border-line py-1.5 hover:text-brand-700"
                    >
                      <span className="font-bold">{c.name}</span>
                      <span className="text-sm text-ink-3">
                        {c.districts.length} {c.districts.length === 1 ? "distrito" : "distritos"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>
    </>
  );
}
