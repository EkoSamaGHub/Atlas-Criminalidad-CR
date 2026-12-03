"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { searchKey } from "@/lib/crimes";

export interface SearchItem {
  label: string;
  sub: string;
  href: string;
  kind: "provincia" | "cantón" | "distrito";
  key: string;
}

const KIND_ORDER = { provincia: 0, "cantón": 1, distrito: 2 } as const;

function rank(item: SearchItem, q: string): number {
  if (item.key === q) return 0;
  if (item.key.startsWith(q)) return 1;
  if (item.key.split(" ").some((w) => w.startsWith(q))) return 2;
  if (item.key.includes(q)) return 3;
  return -1;
}

export default function SearchBox({
  items,
  size = "lg",
  label = "Busque su cantón o distrito",
  onDark = false,
}: {
  items: SearchItem[];
  size?: "lg" | "md";
  label?: string;
  onDark?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const q = searchKey(query);
  const results = useMemo(() => {
    if (!q) return [];
    return items
      .map((item) => ({ item, r: rank(item, q) }))
      .filter((x) => x.r >= 0)
      .sort(
        (a, b) =>
          a.r - b.r ||
          KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] ||
          a.item.label.length - b.item.label.length ||
          a.item.label.localeCompare(b.item.label, "es"),
      )
      .slice(0, 8)
      .map((x) => x.item);
  }, [items, q]);

  const listId = `${id}-list`;
  const showList = open && q.length > 0;

  function go(item: SearchItem | undefined) {
    if (!item) return;
    setOpen(false);
    router.push(item.href);
  }

  return (
    <form
      role="search"
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        go(results[activeIndex] ?? results[0]);
      }}
    >
      <label htmlFor={`${id}-input`} className={`mb-2 block font-bold ${onDark ? "text-white" : "text-ink"}`}>
        {label}
      </label>
      <div className="relative">
        <Search
          aria-hidden
          className={`pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3 ${size === "lg" ? "size-6" : "size-5"}`}
        />
        <input
          ref={inputRef}
          id={`${id}-input`}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[activeIndex] ? `${id}-opt-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Por ejemplo: Pavas, Liberia, San Rafael…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (!showList) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className={`w-full rounded-xl border bg-surface text-ink placeholder:text-ink-3 focus:outline-none focus-visible:outline-3 focus-visible:outline-offset-2 ${
            onDark ? "border-transparent focus-visible:outline-brand-200" : "border-line-strong focus-visible:outline-brand-600"
          } ${size === "lg" ? "h-14 pl-13 pr-28 text-lg" : "h-12 pl-11 pr-24 text-base"}`}
        />
        <button
          type="submit"
          className={`absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg bg-brand-700 px-4 font-bold text-white hover:bg-brand-800 ${
            size === "lg" ? "h-11" : "h-9 text-sm"
          }`}
        >
          Buscar
        </button>
      </div>

      {showList && (
        <div className="absolute inset-x-0 top-full z-40 mt-2 overflow-hidden rounded-xl border border-line bg-surface text-left shadow-md">
          {results.length ? (
            <ul id={listId} role="listbox" aria-label="Resultados">
              {results.map((item, i) => (
                <li
                  key={item.href}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    go(item);
                  }}
                  onMouseEnter={() => setActiveIndex(i)}
                  className={`flex cursor-pointer items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0 ${
                    i === activeIndex ? "bg-brand-100" : ""
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block font-bold text-ink">{item.label}</span>
                    <span className="block truncate text-sm text-ink-2">{item.sub}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p id={listId} className="px-4 py-3 text-ink-2">
              No encontramos “{query.trim()}”. Pruebe con el nombre de su cantón o de su distrito, sin la dirección.
            </p>
          )}
        </div>
      )}
    </form>
  );
}
