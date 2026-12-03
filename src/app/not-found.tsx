import Link from "next/link";
import { Compass, House, Map as MapIcon } from "lucide-react";

export default function NotFound() {
  return (
    <div className="wrap flex flex-1 items-center justify-center py-16 md:py-24">
      <div className="max-w-md text-center">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-brand-100">
          <Compass aria-hidden className="size-8 text-brand-800" strokeWidth={1.75} />
        </div>
        <h1 className="mt-6 text-3xl font-bold text-ink md:text-4xl">No encontramos esta página</h1>
        <p className="mt-3 text-ink-2">
          Puede que el enlace esté mal escrito o que la página se haya movido. Desde el inicio puede buscar su zona o ver
          el mapa.
        </p>
        <p className="mt-2 text-sm text-ink-3">Error 404</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/" className="btn-primary">
            <House aria-hidden className="size-4" />
            Ir al inicio
          </Link>
          <Link href="/mapa" className="btn-outline">
            <MapIcon aria-hidden className="size-4" />
            Ver el mapa
          </Link>
        </div>
      </div>
    </div>
  );
}
