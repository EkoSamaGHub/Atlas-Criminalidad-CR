import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getZoneMapData } from "@/lib/facts";
import ZoneMap from "./ZoneMap";

export const metadata: Metadata = {
  title: "Mapa por provincia, cantón y distrito",
  description:
    "Mapa de Costa Rica con calles: toque una provincia para ver sus cantones y un cantón para ver sus distritos. Robos, hurtos, homicidios y violaciones por cada 10 000 habitantes.",
};

export default function MapaPage() {
  const data = getZoneMapData();
  return (
    <>
      <PageHeader
        title="Mapa"
        sub="Toque una provincia para ver sus cantones, y un cantón para ver sus distritos. Más oscuro quiere decir más casos por cada 10 000 habitantes."
      />
      <section className="wrap py-8 md:py-10">
        <ZoneMap data={data} />
        <p className="mt-12 max-w-2xl text-ink-2">
          ¿Prefiere buscar por nombre?{" "}
          <Link href="/mi-zona" className="link font-bold">
            Busque su zona en Mi zona
          </Link>
          .
        </p>
      </section>
    </>
  );
}
