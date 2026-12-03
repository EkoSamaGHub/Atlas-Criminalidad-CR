import Link from "next/link";
import NavLinks from "./NavLinks";
import CountryMark from "./CountryMark";

export default function SiteHeader() {
  return (
    <header className="bg-brand-950 text-white">
      <div className="wrap flex flex-wrap items-center gap-x-8 gap-y-1 pt-3 md:h-16 md:flex-nowrap md:py-0">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 rounded-md py-1 text-[1.0625rem] font-bold tracking-tight"
        >
          <CountryMark className="h-6 w-auto text-brand-200" />
          <span>
            Atlas <span className="font-normal text-brand-200">Criminalidad CR</span>
          </span>
        </Link>
        <NavLinks />
      </div>
    </header>
  );
}
