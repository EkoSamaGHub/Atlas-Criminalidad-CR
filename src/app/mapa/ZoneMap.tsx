"use client";

// Interactive map: country → province → canton → district, over a street map.
//
// Streets and place names come from OpenFreeMap (OpenStreetMap data, free, no
// key). Borders are the official IGN district limits (public/data/map, built by
// scripts/build_map_shapes.py). Only one level is colored at a time: the
// provinces, the cantons of the chosen province, or the districts of the chosen
// canton. Everything on the map is also in the list next to it, which works
// with a keyboard and a screen reader.

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight, Info, TriangleAlert } from "lucide-react";
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  Map as MlMap,
  MapMouseEvent,
  StyleSpecification,
} from "maplibre-gl";
import { CRIMES, PER_10K, type CrimeKey, type Verdict, fmtRate, joinList, verdictFor } from "@/lib/crimes";
import { DoubtBadge, VerdictBadge } from "@/components/Verdict";
import type { ZoneMapData } from "@/lib/facts";
import {
  type Cell,
  type Selection,
  NO_SELECTION,
  breaksFor,
  cantonCell,
  cellFor,
  classOf,
  codeOf,
  districtCell,
  levelOf,
  nationalCell,
  periodFor,
  periodOptions,
  provinceCell,
  selectionFromCode,
  shownLevel,
  typicalDistrict,
} from "./zone-model";

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const CR_BOUNDS: [[number, number], [number, number]] = [
  [-85.95, 8.03],
  [-82.55, 11.22],
];
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [-89.5, 5.5],
  [-79, 13.6],
];
const ATTRIBUTION = 'Límites: <a href="https://www.snitcr.go.cr/" target="_blank" rel="noopener">IGN (SNIT)</a>';
const LOCALE: Record<string, string> = {
  "AttributionControl.ToggleAttribution": "Mostrar u ocultar los créditos",
  "AttributionControl.MapFeedback": "Avisar de un error en el mapa",
  "Map.Title": "Mapa",
  "NavigationControl.ResetBearing": "Volver al norte",
  "NavigationControl.ZoomIn": "Acercar",
  "NavigationControl.ZoomOut": "Alejar",
  "CooperativeGesturesHandler.WindowsHelpText": "Para acercar o alejar el mapa, use Ctrl y la rueda del ratón",
  "CooperativeGesturesHandler.MacHelpText": "Para acercar o alejar el mapa, use ⌘ y la rueda del ratón",
  "CooperativeGesturesHandler.MobileHelpText": "Use dos dedos para mover el mapa",
};

const RAMP_VARS = ["--color-seq-1", "--color-seq-2", "--color-seq-3", "--color-seq-4", "--color-seq-5"];
const ZERO_COLOR = "oklch(0.95 0.025 80)";
const NODATA_COLOR = "oklch(0.9 0.004 225)";
/** A doubtful value gets no color of its own: an untrusted number must not read as "high" or "low". */
const DOUBT_COLOR = "oklch(0.86 0.012 80)";
const LEVEL_WORDS = {
  provincia: { one: "provincia", many: "provincias" },
  canton: { one: "cantón", many: "cantones" },
  distrito: { one: "distrito", many: "distritos" },
} as const;

// ── Shapes ────────────────────────────────────────────────────────────────────

type Kind = "p" | "c" | "d";
type Bbox = [number, number, number, number];
interface ShapeProps {
  name: string;
  pcode: number;
  ccode?: number;
  code?: number;
  lx: number;
  ly: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface Shape {
  type: "Feature";
  properties: ShapeProps;
  geometry: unknown;
}
interface Shapes {
  type: "FeatureCollection";
  features: Shape[];
}
type GeoData = Parameters<GeoJSONSource["setData"]>[0];

const EMPTY: Shapes = { type: "FeatureCollection", features: [] };

async function getShapes(url: string): Promise<Shapes> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return (await r.json()) as Shapes;
}

// ── Colors: the site's tokens (OKLCH, served as lab()) → sRGB hex for the map ─

/** Any CSS color → "#rrggbb", by letting the browser paint one pixel. */
function cssToHex(css: string, ctx: CanvasRenderingContext2D | null): string {
  if (!ctx) return "#888888";
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = "#888888";
  ctx.fillStyle = css.trim();
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

function themeColors() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cssToHex(cs.getPropertyValue(name) || fallback, ctx);
  return {
    ramp: RAMP_VARS.map((n) => v(n, "oklch(0.6 0.1 50)")),
    zero: cssToHex(ZERO_COLOR, ctx),
    nodata: cssToHex(NODATA_COLOR, ctx),
    doubt: cssToHex(DOUBT_COLOR, ctx),
    ink: v("--color-ink", "oklch(0.235 0.025 225)"),
  };
}

/** Diagonal stripes for doubtful values, like the charts' hatching. */
function hatchImage(ink: string) {
  const size = 8;
  const data = new Uint8Array(size * size * 4);
  const r = parseInt(ink.slice(1, 3), 16);
  const g = parseInt(ink.slice(3, 5), 16);
  const b = parseInt(ink.slice(5, 7), 16);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const on = (x + y) % size < 2;
      const i = (y * size + x) * 4;
      data.set(on ? [r, g, b, 150] : [255, 255, 255, 0], i);
    }
  return { width: size, height: size, data };
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The corners of a place's shape, once its shapes have loaded. */
function bboxOf(shapes: { prov: Shapes; cant: Shapes; dist: Map<number, Shapes> }, s: Selection): Bbox | null {
  const find = (fc: Shapes, key: "pcode" | "ccode" | "code", code: number) => {
    const f = fc.features.find((x) => x.properties[key] === code);
    return f ? ([f.properties.x0, f.properties.y0, f.properties.x1, f.properties.y1] as Bbox) : null;
  };
  if (s.d !== null) return shapes.dist.has(s.p!) ? find(shapes.dist.get(s.p!)!, "code", s.d) : null;
  if (s.c !== null) return find(shapes.cant, "ccode", s.c);
  if (s.p !== null) return find(shapes.prov, "pcode", s.p);
  return null;
}

// ── The address bar holds the map's state: ?delito=robo&periodo=2025&zona=205 ─
// A link to the page opens the same view, and the Back button goes up a level.

const URL_EVENT = "zonemap:url";

function subscribeUrl(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(URL_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(URL_EVENT, onChange);
  };
}
const urlSnapshot = () => window.location.search;
/** On the server and while the page hydrates, the address is not known yet. */
const urlServerSnapshot = () => null;

/** A new place is a step the Back button undoes; a new crime or year is not. */
function writeUrl(changes: Record<string, string | null>, push: boolean) {
  const q = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) q.delete(k);
    else q.set(k, v);
  }
  const s = q.toString();
  const next = s ? `?${s}` : "";
  if (next === window.location.search) return;
  window.history[push ? "pushState" : "replaceState"](null, "", next || window.location.pathname);
  window.dispatchEvent(new Event(URL_EVENT));
}

function goTo(sel: Selection) {
  writeUrl({ zona: codeOf(sel) }, true);
}

// ── Component ─────────────────────────────────────────────────────────────────

interface Row {
  kind: Kind;
  code: number;
  name: string;
  cell: Cell;
  cls: number;
}

export default function ZoneMap({ data }: { data: ZoneMapData }) {
  const uid = useId();
  // Crime, period and place come from the address bar (see writeUrl).
  const search = useSyncExternalStore(subscribeUrl, urlSnapshot, urlServerSnapshot);
  const urlKnown = search !== null;
  const query = useMemo(() => new URLSearchParams(search ?? ""), [search]);
  const qCrime = query.get("delito");
  const crime: CrimeKey = qCrime && (data.crimes as string[]).includes(qCrime) ? (qCrime as CrimeKey) : data.crimes[0];
  const qEnd = Number(query.get("periodo"));
  const end = Number.isInteger(qEnd) && qEnd > 0 ? qEnd : null;
  const zona = query.get("zona");
  const sel = useMemo(() => selectionFromCode(zona, data), [zona, data]);

  const [mode, setMode] = useState<"loading" | "streets" | "plain" | "failed">("loading");
  const [ready, setReady] = useState(false);
  const [shapesVersion, setShapesVersion] = useState(0);
  /** Names of the districts whose shapes have loaded, by code (some have no figures). */
  const [distNames, setDistNames] = useState<Record<number, string>>({});
  /** Hover label: the place and where to draw the label inside the map. */
  const [tip, setTip] = useState<{ kind: Kind; code: number; x: number; y: number } | null>(null);

  const mapRef = useRef<MlMap | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const shapes = useRef<{ prov: Shapes; cant: Shapes; dist: Map<number, Shapes> }>({ prov: EMPTY, cant: EMPTY, dist: new Map() });
  const loadingDist = useRef(new Set<number>());
  const hovered = useRef<{ source: string; id: number } | null>(null);
  const selected = useRef<{ source: string; id: number } | null>(null);
  const lastFlown = useRef("");
  const flownOnce = useRef(false);

  const info = CRIMES[crime];
  const period = useMemo(() => periodFor(data, crime, end), [data, crime, end]);
  const options = useMemo(() => periodOptions(data, crime), [data, crime]);
  const level = levelOf(sel);
  const shown = shownLevel(sel);
  const breaks = useMemo(() => breaksFor(data, crime, shown), [data, crime, shown]);
  const allBreaks = useMemo(
    () => ({
      provincia: breaksFor(data, crime, "provincia"),
      canton: breaksFor(data, crime, "canton"),
      distrito: breaksFor(data, crime, "distrito"),
    }),
    [data, crime],
  );
  const national = useMemo(() => (period ? nationalCell(data, crime, period) : null), [data, crime, period]);
  const typical = useMemo(() => (period ? typicalDistrict(data, crime, period) : null), [data, crime, period]);

  // ── Map setup (once) ───────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    let map: MlMap | null = null;

    (async () => {
      const mod = await import("maplibre-gl");
      const ml = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
      // The street map's style: if it cannot be loaded, show the borders alone.
      let style: string | StyleSpecification = STYLE_URL;
      let streets = true;
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 10000);
        const r = await fetch(STYLE_URL, { signal: ctl.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error(String(r.status));
        style = await r.json();
      } catch {
        streets = false;
        style = { version: 8, sources: {}, layers: [{ id: "fondo", type: "background", paint: { "background-color": "#eef2f4" } }] };
      }
      if (cancelled || !boxRef.current) return;
      try {
        map = new ml.Map({
          container: boxRef.current,
          style,
          bounds: CR_BOUNDS,
          fitBoundsOptions: { padding: 16 },
          maxBounds: MAX_BOUNDS,
          minZoom: 5.5,
          cooperativeGestures: true,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          renderWorldCopies: false,
          attributionControl: { compact: true, customAttribution: ATTRIBUTION },
          locale: LOCALE,
        });
      } catch {
        setMode("failed");
        return;
      }
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      mapRef.current = map;

      map.on("load", () => {
        if (!map || cancelled) return;
        addLayers(map, streets);
        setMode(streets ? "streets" : "plain");
        setReady(true);
        getShapes("/data/map/provincias.json")
          .then((fc) => {
            shapes.current.prov = fc;
            (map?.getSource("prov") as GeoJSONSource | undefined)?.setData(fc as unknown as GeoData);
            setShapesVersion((v) => v + 1);
          })
          .catch(() => setMode("failed"));
        getShapes("/data/map/cantones.json")
          .then((fc) => {
            shapes.current.cant = fc;
            (map?.getSource("cant") as GeoJSONSource | undefined)?.setData(fc as unknown as GeoData);
            setShapesVersion((v) => v + 1);
          })
          .catch(() => setMode("failed"));
      });

      // Clicks and hover go through the visible layers, deepest first.
      const pickable = ["dist-fill", "cant-fill", "cant-ctx", "prov-fill", "prov-ctx"];
      const pick = (e: MapMouseEvent) => {
        if (!map) return null;
        const layers = pickable.filter((l) => map!.getLayer(l));
        const f = map.queryRenderedFeatures(e.point, { layers })[0];
        if (!f) return null;
        const p = f.properties as unknown as ShapeProps;
        const kind: Kind = f.layer.id.startsWith("dist") ? "d" : f.layer.id.startsWith("cant") ? "c" : "p";
        const code = kind === "d" ? p.code! : kind === "c" ? p.ccode! : p.pcode;
        return { kind, code };
      };
      map.on("click", (e) => {
        const hit = pick(e);
        if (!hit) return;
        goTo(selectionFor(hit.kind, hit.code));
      });
      let raf = 0;
      map.on("mousemove", (e) => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          if (!map) return;
          const hit = pick(e);
          const source = hit ? { p: "prov", c: "cant", d: "dist" }[hit.kind] : null;
          const prev = hovered.current;
          if (prev && (prev.source !== source || prev.id !== hit?.code)) {
            map.setFeatureState(prev, { hover: false });
            hovered.current = null;
          }
          if (hit && source) {
            map.setFeatureState({ source, id: hit.code }, { hover: true });
            hovered.current = { source, id: hit.code };
          }
          map.getCanvas().style.cursor = hit ? "pointer" : "";
          // Right of the pointer and above it, kept inside the map (the label is up to 240px wide).
          const width = map.getContainer().clientWidth;
          setTip(hit ? { ...hit, x: Math.max(Math.min(e.point.x + 14, width - 250), 8), y: Math.max(e.point.y - 64, 8) } : null);
        });
      });
      map.on("mouseout", () => {
        cancelAnimationFrame(raf);
        if (hovered.current) map?.setFeatureState(hovered.current, { hover: false });
        hovered.current = null;
        setTip(null);
      });
    })();

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  // ── Load the districts of the chosen province ─────────────────────────────
  useEffect(() => {
    if (!ready || sel.p === null) return;
    const p = sel.p;
    if (shapes.current.dist.has(p) || loadingDist.current.has(p)) return;
    loadingDist.current.add(p);
    getShapes(`/data/map/distritos-${p}.json`)
      .then((fc) => {
        shapes.current.dist.set(p, fc);
        const all: Shapes = { type: "FeatureCollection", features: [...shapes.current.dist.values()].flatMap((x) => x.features) };
        (mapRef.current?.getSource("dist") as GeoJSONSource | undefined)?.setData(all as unknown as GeoData);
        setDistNames((prev) => {
          const next = { ...prev };
          for (const f of fc.features) if (f.properties.code !== undefined) next[f.properties.code] = f.properties.name;
          return next;
        });
        setShapesVersion((v) => v + 1);
      })
      .catch(() => loadingDist.current.delete(p));
  }, [ready, sel.p]);

  // ── Colors: one feature state per place ───────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !period) return;
    const put = (source: string, code: string, cell: Cell, br: number[]) =>
      map.setFeatureState(
        { source, id: Number(code) },
        { cls: cell.doubt && cell.value !== null ? -2 : classOf(cell.value, br), doubt: !!cell.doubt },
      );
    for (const code of Object.keys(data.provinces)) put("prov", code, provinceCell(data, crime, period, code), allBreaks.provincia);
    for (const code of Object.keys(data.cantons)) put("cant", code, cantonCell(data, crime, period, code), allBreaks.canton);
    for (const code of Object.keys(data.districts)) put("dist", code, districtCell(data, crime, period, code), allBreaks.distrito);
  }, [ready, data, crime, period, allBreaks]);

  // ── What is shown for the selection ───────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const P = sel.p ?? -1;
    const C = sel.c ?? -1;
    const show = (id: string, on: boolean, filter?: FilterSpecification) => {
      if (!map.getLayer(id)) return;
      map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      if (filter) map.setFilter(id, filter);
    };
    const pc = ["==", ["get", "pcode"], P] as FilterSpecification;
    const cc = ["==", ["get", "ccode"], C] as FilterSpecification;
    show("prov-fill", sel.p === null);
    show("prov-hatch", sel.p === null);
    show("prov-ctx", sel.p !== null, ["!=", ["get", "pcode"], P] as FilterSpecification);
    show("cant-fill", sel.p !== null && sel.c === null, pc);
    show("cant-hatch", sel.p !== null && sel.c === null, pc);
    show("cant-ctx", sel.c !== null, ["all", pc, ["!=", ["get", "ccode"], C]] as FilterSpecification);
    show("cant-line", sel.p !== null, pc);
    show("cant-hi", sel.p !== null, pc);
    show("dist-fill", sel.c !== null, cc);
    show("dist-hatch", sel.c !== null, cc);
    show("dist-line", sel.c !== null, cc);
    show("dist-hi", sel.c !== null, cc);

    // The chosen place gets a dark outline.
    if (selected.current) map.setFeatureState(selected.current, { sel: false });
    const id = sel.d ?? sel.c ?? sel.p;
    selected.current = id === null ? null : { source: sel.d !== null ? "dist" : sel.c !== null ? "cant" : "prov", id };
    if (selected.current) map.setFeatureState(selected.current, { sel: true });
  }, [ready, sel]);

  // ── Camera ────────────────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !urlKnown) return;
    const key = codeOf(sel) ?? "";
    const box = bboxOf(shapes.current, sel);
    if (sel.p !== null && !box) return; // its shape is still loading
    const target = `${key}|${box ? box.join(",") : ""}`;
    if (target === lastFlown.current) return;
    lastFlown.current = target;
    const first = !flownOnce.current;
    flownOnce.current = true;
    const narrow = (boxRef.current?.clientWidth ?? 800) < 640;
    map.fitBounds(box ? [[box[0], box[1]], [box[2], box[3]]] : CR_BOUNDS, {
      padding: narrow ? 20 : 40,
      maxZoom: sel.d !== null ? 13.5 : sel.c !== null ? 12.5 : 11,
      duration: first || prefersReducedMotion() ? 0 : 900,
    });
    // shapesVersion: a place's corners are known once its shapes arrive.
  }, [ready, urlKnown, sel, shapesVersion]);

  // ── The places colored now (map and list) ─────────────────────────────────
  const rows: Row[] = useMemo(() => {
    if (!period) return [];
    const out: Row[] = [];
    if (shown === "provincia") {
      for (const [code, p] of Object.entries(data.provinces)) {
        const cell = provinceCell(data, crime, period, code);
        out.push({ kind: "p", code: Number(code), name: p.name, cell, cls: classOf(cell.value, breaks) });
      }
    } else if (shown === "canton") {
      for (const [code, c] of Object.entries(data.cantons)) {
        if (Math.floor(Number(code) / 100) !== sel.p) continue;
        const cell = cantonCell(data, crime, period, code);
        out.push({ kind: "c", code: Number(code), name: c.name, cell, cls: classOf(cell.value, breaks) });
      }
    } else {
      // Every official district of the canton, with figures or not.
      const names = new Map<number, string>();
      for (const [code, name] of Object.entries(distNames)) if (Math.floor(Number(code) / 100) === sel.c) names.set(Number(code), name);
      for (const [code, x] of Object.entries(data.districts)) if (Math.floor(Number(code) / 100) === sel.c) names.set(Number(code), x.name);
      for (const [code, fallback] of names) {
        const cell = districtCell(data, crime, period, code);
        out.push({ kind: "d", code, name: data.districts[code]?.name ?? fallback, cell, cls: classOf(cell.value, breaks) });
      }
    }
    // Trusted values first, from most to least; doubtful ones after them (they
    // are not ranked); places without data last.
    const group = (r: Row) => (r.cell.value === null ? 2 : r.cell.doubt ? 1 : 0);
    return out.sort(
      (a, b) => group(a) - group(b) || (b.cell.value ?? 0) - (a.cell.value ?? 0) || a.name.localeCompare(b.name, "es"),
    );
  }, [data, crime, period, shown, sel.p, sel.c, breaks, distNames]);

  // ── Labels on the map: name and value of each colored place ────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !map.getSource("lab")) return;
    const fcs = shown === "provincia" ? shapes.current.prov : shown === "canton" ? shapes.current.cant : shapes.current.dist.get(sel.p ?? -1) ?? EMPTY;
    const key = shown === "provincia" ? "pcode" : shown === "canton" ? "ccode" : "code";
    const byCode = new Map(rows.map((r) => [r.code, r]));
    const features = fcs.features
      .filter((f) => byCode.has(f.properties[key] as number))
      .map((f) => {
        const r = byCode.get(f.properties[key] as number)!;
        const v = r.cell.value === null ? "" : `${fmtRate(r.cell.value)}${r.cell.doubt ? "*" : ""}`;
        return {
          type: "Feature" as const,
          properties: { name: r.name, val: v, rank: -(r.cell.value ?? -1) },
          geometry: { type: "Point" as const, coordinates: [f.properties.lx, f.properties.ly] },
        };
      });
    (map.getSource("lab") as GeoJSONSource).setData({ type: "FeatureCollection", features } as unknown as GeoData);
  }, [ready, rows, shown, sel.p, shapesVersion]);

  // ── Panel ─────────────────────────────────────────────────────────────────
  const here = period ? cellFor(data, crime, period, level, level === "pais" ? null : (sel.d ?? sel.c ?? sel.p)) : null;
  const ref = level === "distrito" ? typical : (national?.doubt ? null : (national?.value ?? null));
  const verdict: Verdict | null =
    here && here.value !== null && !here.doubt && ref !== null && ref > 0 && level !== "pais"
      ? verdictFor(here.value, ref, level === "distrito" ? "typical" : "country")
      : null;
  const pName = sel.p !== null ? data.provinces[sel.p]?.name : null;
  const cData = sel.c !== null ? data.cantons[sel.c] : null;
  const dData = sel.d !== null ? data.districts[sel.d] : null;
  const dName = sel.d !== null ? (dData?.name ?? rows.find((r) => r.code === sel.d)?.name ?? "Distrito") : null;
  const title = dName ?? cData?.name ?? pName ?? "Costa Rica";
  const sub =
    level === "distrito"
      ? `Distrito de ${cData?.name}, ${pName}`
      : level === "canton"
        ? `Cantón de ${pName}`
        : level === "provincia"
          ? "Provincia"
          : "Todo el país";
  const href = level === "distrito" ? dData?.href : level === "canton" ? cData?.href : level === "provincia" ? data.provinces[sel.p!]?.href : null;
  const note = level === "distrito" ? dData?.note : level === "canton" ? cData?.note : undefined;
  const tableDoubt = period?.doubt ?? null;
  // Several years: a place may use only 2 of the 3 (one missing or set aside).
  const usedYears = here?.value !== null ? here?.years : undefined;
  const missingYears = period && usedYears ? period.years.filter((y) => !usedYears.includes(y)) : [];
  const missingReasons =
    level === "distrito" ? missingYears.flatMap((y) => (dData?.doubt?.[crime]?.[y] ? [{ y, reason: dData.doubt[crime][y] }] : [])) : [];
  const maxValue = Math.max(...rows.map((r) => (r.cell.doubt ? 0 : (r.cell.value ?? 0))), 0) || 1;
  const anyDoubt = rows.some((r) => r.cell.doubt);
  const anyNoData = rows.some((r) => r.cell.value === null);
  const anyZero = rows.some((r) => r.cell.value === 0);
  const tipRow = tip ? (tipFor(tip.kind, tip.code) ?? null) : null;

  function tipFor(kind: Kind, code: number): { name: string; cell: Cell } | null {
    if (!period) return null;
    if (kind === "p") return data.provinces[code] ? { name: data.provinces[code].name, cell: provinceCell(data, crime, period, code) } : null;
    if (kind === "c") return data.cantons[code] ? { name: data.cantons[code].name, cell: cantonCell(data, crime, period, code) } : null;
    const r = rows.find((x) => x.code === code);
    return { name: data.districts[code]?.name ?? r?.name ?? "Distrito", cell: districtCell(data, crime, period, code) };
  }

  function pickCrime(c: CrimeKey) {
    // Keep the year when the new crime has it; otherwise its latest trusted one.
    const keep = period && periodOptions(data, c).some((o) => o.end === period.end);
    writeUrl({ delito: c, periodo: keep ? String(period.end) : null }, false);
  }

  const up = level === "distrito" ? { ...sel, d: null } : level === "canton" ? { ...sel, c: null } : NO_SELECTION;
  const upLabel = level === "distrito" ? cData?.name : level === "canton" ? pName : "Costa Rica";

  return (
    <div>
      {/* Controls */}
      <div className="flex flex-wrap items-end gap-x-8 gap-y-5">
        <fieldset>
          <legend className="mb-2 font-bold">Delito</legend>
          <div className="flex flex-wrap gap-2">
            {data.crimes.map((c) => (
              <label
                key={c}
                className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-[0.9375rem] font-bold transition-colors has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600 ${
                  c === crime ? "border-brand-700 bg-brand-700 text-white" : "border-line-strong bg-surface text-ink hover:border-ink-3"
                }`}
              >
                <input type="radio" name={`${uid}-crime`} value={c} checked={c === crime} onChange={() => pickCrime(c)} className="sr-only" />
                {CRIMES[c].name}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor={`${uid}-year`} className="mb-2 block font-bold">
            {info.rare ? "Años" : "Año"}
          </label>
          <select
            id={`${uid}-year`}
            value={period?.end ?? ""}
            onChange={(e) => writeUrl({ periodo: e.target.value }, false)}
            className="min-h-11 rounded-lg border border-line-strong bg-surface px-3 pr-8 text-base"
          >
            {[...options].reverse().map((o) => (
              <option key={o.end} value={o.end}>
                {o.label}
                {o.doubt ? " (dato dudoso)" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {info.rare && period && (
        <p className="mt-4 flex max-w-3xl items-start gap-2 text-sm text-ink-2">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-3" />
          <span>
            Los {info.plural} son poco frecuentes: en un distrito pequeño, un solo caso cambia mucho la cifra de un año. Por eso
            el mapa muestra el promedio de {period.label}.
          </span>
        </p>
      )}
      {tableDoubt && (
        <p role="status" className="mt-5 flex max-w-3xl items-start gap-2.5 rounded-xl bg-warn-bg px-4 py-3 text-warn-ink">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>
            <strong>Datos dudosos.</strong> {tableDoubt} En el mapa se ven rayados y no se comparan.
          </span>
        </p>
      )}

      <div className="mt-6 grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(19rem,1fr)]">
        {/* Map */}
        <div>
          <div className="relative overflow-hidden rounded-xl border border-line bg-sunk">
            <div
              ref={boxRef}
              className="h-[min(68vh,620px)] min-h-[360px] w-full"
              aria-label={`Mapa de ${info.plural} por ${LEVEL_WORDS[shown].one}. Use la lista para recorrerlo con el teclado.`}
              role="region"
            />
            {mode === "loading" && (
              <p className="pointer-events-none absolute inset-0 grid place-items-center text-ink-2">Cargando el mapa…</p>
            )}
            {mode === "failed" && (
              <p className="absolute inset-0 grid place-items-center p-6 text-center text-ink-2">
                Este navegador no pudo mostrar el mapa. La lista de al lado tiene los mismos datos.
              </p>
            )}
            {level !== "pais" && mode !== "failed" && (
              <button
                type="button"
                onClick={() => goTo(up)}
                className="absolute left-3 top-3 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface/95 px-3.5 text-sm font-bold text-ink shadow-sm hover:border-ink-3"
              >
                <ArrowLeft aria-hidden className="size-4" />
                {upLabel}
              </button>
            )}
            {tip && tipRow && (
              <div
                aria-hidden
                className="pointer-events-none absolute z-10 max-w-60 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-md"
                style={{ left: tip.x, top: tip.y }}
              >
                <p className="font-bold text-ink">{tipRow.name}</p>
                <p className="text-ink-2">
                  {tipRow.cell.value === null ? (
                    "Sin datos"
                  ) : (
                    <>
                      <span className="num font-bold text-ink">{fmtRate(tipRow.cell.value)}</span> {info.plural} por 10 000 hab.
                    </>
                  )}
                </p>
                {tipRow.cell.doubt && <p className="text-warn-ink">Dato dudoso</p>}
              </div>
            )}
          </div>

          {/* Legend */}
          <div className="mt-3 text-sm text-ink-2">
            <p>
              {info.name} {PER_10K}
              {period ? `, ${period.label}` : ""}. Color por {LEVEL_WORDS[shown].one}
              {shown === "provincia" ? " (promedio de sus distritos)" : shown === "canton" ? " (promedio de sus distritos)" : ""}.
            </p>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
              {breaks.length > 0 &&
                [...breaks, Infinity].map((hi, i) => {
                  const lo = i === 0 ? null : breaks[i - 1];
                  return (
                    <li key={i} className="flex items-center gap-1.5">
                      <span aria-hidden className="h-3.5 w-6 rounded-sm opacity-85" style={{ background: `var(${RAMP_VARS[i]})` }} />
                      <span className="num">{lo === null ? `Menos de ${fmtRate(hi)}` : hi === Infinity ? `${fmtRate(lo)} o más` : `${fmtRate(lo)} a ${fmtRate(hi)}`}</span>
                    </li>
                  );
                })}
              {anyZero && (
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="h-3.5 w-6 rounded-sm border border-line" style={{ background: ZERO_COLOR }} />
                  Sin casos
                </li>
              )}
              {anyNoData && (
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="h-3.5 w-6 rounded-sm" style={{ background: NODATA_COLOR }} />
                  Sin datos
                </li>
              )}
              {(anyDoubt || tableDoubt) && (
                <li className="flex items-center gap-1.5">
                  <svg aria-hidden width="24" height="14" className="rounded-sm border border-line-strong">
                    <defs>
                      <pattern id={`${uid}-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                        <line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-ink)" strokeWidth="2" strokeOpacity="0.55" />
                      </pattern>
                    </defs>
                    <rect width="24" height="14" fill={DOUBT_COLOR} />
                    <rect width="24" height="14" fill={`url(#${uid}-hatch)`} />
                  </svg>
                  Rayado: dato dudoso (*), sin color porque no se compara
                </li>
              )}
            </ul>
            <p className="mt-3 max-w-2xl">
              Las cifras oficiales llegan hasta distrito. Al acercar el mapa aparecen los pueblos y barrios: son parte de su
              distrito, pero no tienen cifras propias.
            </p>
          </div>
        </div>

        {/* Panel: the selection and its places, as a list */}
        <section aria-labelledby={`${uid}-place`} className="min-w-0">
          <nav aria-label="Dónde está" className="text-sm">
            <ol className="flex flex-wrap items-center gap-1 text-ink-2">
              {[
                { label: "Costa Rica", to: NO_SELECTION, on: true },
                { label: pName, to: { p: sel.p, c: null, d: null }, on: sel.p !== null },
                { label: cData?.name, to: { p: sel.p, c: sel.c, d: null }, on: sel.c !== null },
                { label: dName, to: sel, on: sel.d !== null },
              ]
                .filter((b) => b.on)
                .map((b, i, all) => (
                  <li key={i} className="flex items-center gap-1">
                    {i > 0 && <ChevronRight aria-hidden className="size-3.5 text-ink-3" />}
                    {i === all.length - 1 ? (
                      <span aria-current="location" className="font-bold text-ink">
                        {b.label}
                      </span>
                    ) : (
                      <button type="button" onClick={() => goTo(b.to as Selection)} className="link min-h-8">
                        {b.label}
                      </button>
                    )}
                  </li>
                ))}
            </ol>
          </nav>

          <div aria-live="polite" className="mt-3 rounded-xl border border-line bg-surface p-5">
            <h2 id={`${uid}-place`} className="text-2xl font-extrabold tracking-[-0.02em] text-ink">
              {title}
            </h2>
            <p className="text-sm text-ink-2">{sub}</p>
            {here && period && (
              <>
                {here.value === null ? (
                  <p className="mt-4 text-ink-2">No hay datos de {info.plural} para {period.label}.</p>
                ) : (
                  <p className="mt-4 text-lg leading-snug">
                    <strong className="num text-2xl">{fmtRate(here.value)}</strong> {info.plural} {PER_10K}
                    <span className="block text-sm text-ink-2">
                      {period.label}
                      {level === "pais" && ", promedio de todos los distritos"}
                      {level === "provincia" && ", promedio de sus distritos"}
                      {level === "canton" &&
                        here.n !== undefined &&
                        cData &&
                        `, promedio de ${here.n === cData.districts ? `sus ${cData.districts} distritos` : `${here.n} de sus ${cData.districts} distritos (${cData.districts - here.n === 1 ? "el otro no tiene un dato que podamos usar" : `los otros ${cData.districts - here.n} no tienen un dato que podamos usar`})`}`}
                      {usedYears &&
                        missingYears.length > 0 &&
                        `; solo ${joinList(usedYears.map(String))}, porque de ${joinList(missingYears.map(String))} no hay un dato que podamos usar`}
                    </span>
                  </p>
                )}
                {verdict && (
                  <div className="mt-3">
                    <VerdictBadge verdict={verdict} long />
                  </div>
                )}
                {missingReasons.map((m) => (
                  <p key={m.y} className="mt-3 text-sm text-ink-2">
                    <strong className="font-bold text-ink">Dato de {m.y}:</strong> {m.reason}
                  </p>
                ))}
                {here.doubt && (
                  <div className="mt-3 text-sm text-warn-ink">
                    <DoubtBadge />
                    {!tableDoubt && <p className="mt-1.5">{here.doubt}</p>}
                  </div>
                )}
                {level === "distrito" && verdict && verdict.ratio >= 5 && (
                  <p className="mt-3 flex items-start gap-2 text-sm text-ink-2">
                    <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-3" />
                    <span>
                      Ojo: la cifra se calcula con las personas que viven en el distrito. En zonas comerciales o turísticas llega
                      mucha gente de paso, por eso la cifra sale muy alta aunque ahí vivan pocas personas.
                    </span>
                  </p>
                )}
              </>
            )}
            {note && (
              <p className="mt-3 flex items-start gap-2 text-sm text-ink-2">
                <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-3" />
                <span>{note}</span>
              </p>
            )}
            {href && (
              <p className="mt-4">
                <Link href={href} className="link font-bold">
                  Ver todo sobre {title}
                </Link>
              </p>
            )}
          </div>

          <h3 className="mt-6 font-bold">
            {shown === "provincia"
              ? "Provincias, de más a menos"
              : shown === "canton"
                ? `Cantones de ${pName}, de más a menos`
                : `Distritos de ${cData?.name ?? ""}, de más a menos`}
          </h3>
          <p className="text-sm text-ink-2">
            {shown === "provincia"
              ? "Elija una provincia para ver sus cantones."
              : shown === "canton"
                ? "Elija un cantón para ver sus distritos."
                : "Elija un distrito para ver su detalle."}
          </p>
          <ol className="mt-3 max-h-[26rem] space-y-1 overflow-y-auto pr-1">
            {rows.map((r, i) => {
              const active = (r.kind === "d" && sel.d === r.code) || (r.kind === "c" && sel.c === r.code);
              return (
                <li key={r.code}>
                  <button
                    type="button"
                    onClick={() => goTo(selectionFor(r.kind, r.code))}
                    aria-current={active ? "true" : undefined}
                    className={`block w-full rounded-lg px-2 py-1.5 text-left hover:bg-sunk ${active ? "bg-sunk ring-2 ring-ink/70" : ""}`}
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-bold">
                        <span className="num mr-2 text-ink-3">{r.cell.value === null || r.cell.doubt ? "–" : `${i + 1}.`}</span>
                        {r.name}
                      </span>
                      <span className="num shrink-0">
                        {r.cell.value === null ? <span className="text-ink-3">Sin datos</span> : fmtRate(r.cell.value)}
                        {r.cell.doubt ? " *" : ""}
                      </span>
                    </span>
                    {r.cell.value !== null && !r.cell.doubt && (
                      <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-sunk">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.max(1.5, (r.cell.value / maxValue) * 100)}%`,
                            background: r.cls <= 0 ? ZERO_COLOR : `var(${RAMP_VARS[r.cls - 1]})`,
                          }}
                        />
                      </span>
                    )}
                    {r.cell.doubt && <span className="sr-only"> (dato dudoso)</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          {anyDoubt && (
            <p className="mt-2 text-sm text-ink-2">* Dato dudoso: se muestra al final, sin puesto, porque no se compara.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function selectionFor(kind: Kind, code: number): Selection {
  if (kind === "p") return { p: code, c: null, d: null };
  if (kind === "c") return { p: Math.floor(code / 100), c: code, d: null };
  return { p: Math.floor(code / 10000), c: Math.floor(code / 100), d: code };
}

// ── Map layers ────────────────────────────────────────────────────────────────

function addLayers(map: MlMap, streets: boolean) {
  const colors = themeColors();
  map.addImage("rayado", hatchImage(colors.ink));
  const empty = { type: "FeatureCollection", features: [] } as unknown as GeoData;
  map.addSource("prov", { type: "geojson", data: empty, promoteId: "pcode", attribution: ATTRIBUTION });
  map.addSource("cant", { type: "geojson", data: empty, promoteId: "ccode" });
  map.addSource("dist", { type: "geojson", data: empty, promoteId: "code" });
  map.addSource("lab", { type: "geojson", data: empty });

  // Our fills go under the street map's labels, so town names stay readable.
  const before = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
  const fillColor = [
    "match",
    ["coalesce", ["feature-state", "cls"], -1],
    -2,
    colors.doubt,
    0,
    colors.zero,
    1,
    colors.ramp[0],
    2,
    colors.ramp[1],
    3,
    colors.ramp[2],
    4,
    colors.ramp[3],
    5,
    colors.ramp[4],
    colors.nodata,
  ] as ExpressionSpecification;
  // More see-through as you zoom in, so streets show under the colors.
  const opacity = ["interpolate", ["linear"], ["zoom"], 6, 0.8, 10, 0.68, 13, 0.5, 16, 0.38] as ExpressionSpecification;
  const hatchOpacity = ["case", ["boolean", ["feature-state", "doubt"], false], 1, 0] as ExpressionSpecification;
  const hiWidth = [
    "case",
    ["boolean", ["feature-state", "sel"], false],
    3.5,
    ["boolean", ["feature-state", "hover"], false],
    2.25,
    0,
  ] as ExpressionSpecification;

  for (const [src, id] of [
    ["prov", "prov"],
    ["cant", "cant"],
    ["dist", "dist"],
  ] as const) {
    map.addLayer({ id: `${id}-fill`, type: "fill", source: src, paint: { "fill-color": fillColor, "fill-opacity": opacity } }, before);
    map.addLayer(
      { id: `${id}-hatch`, type: "fill", source: src, paint: { "fill-pattern": "rayado", "fill-opacity": hatchOpacity } },
      before,
    );
    if (id !== "dist")
      map.addLayer(
        {
          id: `${id}-ctx`,
          type: "fill",
          source: src,
          layout: { visibility: "none" },
          paint: { "fill-color": "#ffffff", "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.25, 0.5] },
        },
        before,
      );
  }
  map.addLayer(
    {
      id: "dist-line",
      type: "line",
      source: "dist",
      layout: { visibility: "none", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.8, 13, 1.6] },
    },
    before,
  );
  map.addLayer(
    {
      id: "cant-line",
      type: "line",
      source: "cant",
      layout: { visibility: "none", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 7, 1, 12, 2.2] },
    },
    before,
  );
  map.addLayer(
    {
      id: "prov-line",
      type: "line",
      source: "prov",
      layout: { "line-join": "round" },
      paint: { "line-color": colors.ink, "line-opacity": 0.55, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1, 12, 2.2] },
    },
    before,
  );
  for (const id of ["prov", "cant", "dist"]) {
    map.addLayer(
      {
        id: `${id}-hi`,
        type: "line",
        source: id,
        layout: { "line-join": "round", ...(id === "prov" ? {} : { visibility: "none" as const }) },
        paint: { "line-color": colors.ink, "line-width": hiWidth },
      },
      before,
    );
  }

  // Names and values of the colored places, above everything (needs the street
  // map's fonts, so not in the plain fallback).
  if (!streets) return;
  const fonts = map.getStyle().layers.flatMap((l) => {
    const f = l.type === "symbol" ? (l as { layout?: Record<string, unknown> }).layout?.["text-font"] : null;
    return Array.isArray(f) && f.every((x) => typeof x === "string") ? [f as string[]] : [];
  });
  const regular = fonts.find((f) => f.some((x) => /regular/i.test(x))) ?? fonts[0];
  const bold = fonts.find((f) => f.some((x) => /bold/i.test(x)));
  if (!regular) return;
  map.addLayer({
    id: "lab",
    type: "symbol",
    source: "lab",
    layout: {
      "text-field": [
        "format",
        ["get", "name"],
        bold ? { "text-font": ["literal", bold] } : {},
        "\n",
        {},
        ["get", "val"],
        { "font-scale": 0.92 },
      ] as ExpressionSpecification,
      "text-font": regular,
      "text-size": ["interpolate", ["linear"], ["zoom"], 6, 11.5, 10, 13, 14, 15],
      "text-max-width": 9,
      "text-line-height": 1.15,
      "symbol-sort-key": ["get", "rank"],
      "text-padding": 3,
    },
    paint: { "text-color": colors.ink, "text-halo-color": "#ffffff", "text-halo-width": 1.6, "text-halo-blur": 0.4 },
  });
}
