#!/usr/bin/env tsx
/**
 * Scrapes XLS/XLSX files from the Observatorio de la Violencia (MJP Costa Rica),
 * converts each sheet to JSON, and updates their entries in public/data/manifest.json
 * (the manifest also lists the PDFs and other documents; their entries are kept).
 *
 * Usage: npm run scrape
 */
import * as cheerio from "cheerio";
import * as XLSX from "xlsx";
import fs from "fs";
import path from "path";

const BASE_URL = "https://observatorio.mj.go.cr";
const TOTAL_PAGES = 12;
const DATA_DIR = path.join(process.cwd(), "public", "data");
const RAW_DIR = path.join(DATA_DIR, "raw");

fs.mkdirSync(RAW_DIR, { recursive: true });

interface ManifestEntry {
  title: string;
  originalUrl: string;
  filename: string;
  year: number | null;
  sheets: string[];
  downloadedAt: string;
}

async function fetchPage(page: number): Promise<string> {
  const url = `${BASE_URL}/recursos/publicaciones?url=recursos/publicaciones&page=${page}`;
  const res = await fetch(url, { headers: { "User-Agent": "OIJ-Atlas-Scraper/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} on page ${page}`);
  // The Observatorio may serve pages as iso-8859-1 without declaring it in Content-Type.
  // Read bytes and re-decode to handle the Latin-1 / UTF-8 ambiguity correctly.
  const bytes = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get("content-type") ?? "";
  const isLatin1 = /charset=(iso-8859-1|latin-?1|windows-1252)/i.test(contentType);
  if (isLatin1) return bytes.toString("latin1");
  // Detect from meta charset in the HTML itself as fallback
  const preview = bytes.toString("utf8", 0, 2000);
  if (/charset=["']?(iso-8859-1|latin-?1|windows-1252)/i.test(preview))
    return bytes.toString("latin1");
  return bytes.toString("utf8");
}

function extractExcelLinks(html: string): Array<{ title: string; url: string }> {
  const $ = cheerio.load(html);
  const found: Array<{ title: string; url: string }> = [];

  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    if (!href.match(/\.(xls|xlsx)(\?.*)?$/i)) return;

    const fullUrl = href.startsWith("http") ? href : `${BASE_URL}${href}`;
    const title =
      $(el)
        .closest(".views-row, article, .node, li")
        .find("h2, h3, .field--name-title, .views-field-title")
        .first()
        .text()
        .trim() ||
      $(el).text().trim() ||
      decodeURIComponent(path.basename(href));

    found.push({ title: title.replace(/\s+/g, " "), url: fullUrl });
  });

  return found;
}

function guessYear(text: string): number | null {
  const m = text.match(/20\d{2}/);
  return m ? parseInt(m[0]) : null;
}

async function downloadAndConvert(
  url: string,
  title: string
): Promise<ManifestEntry | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "OIJ-Atlas-Scraper/1.0" } });
    if (!res.ok) {
      console.warn(`  ⚠ ${res.status} — ${url}`);
      return null;
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    const wb = XLSX.read(buffer, { type: "buffer", cellDates: true });

    const originalFilename = decodeURIComponent(
      path.basename(new URL(url).pathname)
    );
    const jsonFilename = originalFilename.replace(/\.(xls|xlsx)$/i, ".json");

    const sheetMap: Record<string, unknown[][]> = {};
    for (const name of wb.SheetNames) {
      sheetMap[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], {
        header: 1,
        defval: null,
        blankrows: false,
      });
    }

    fs.writeFileSync(path.join(RAW_DIR, jsonFilename), JSON.stringify(sheetMap, null, 2));

    console.log(`  ✓ ${originalFilename} (${wb.SheetNames.length} sheet(s): ${wb.SheetNames.join(", ")})`);

    return {
      title,
      originalUrl: url,
      filename: jsonFilename,
      year: guessYear(`${url} ${title}`),
      sheets: wb.SheetNames,
      downloadedAt: new Date().toISOString(),
    };
  } catch (err) {
    console.warn(`  ✗ ${url} — ${(err as Error).message}`);
    return null;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log(`\n🔍 Scanning ${TOTAL_PAGES} pages from Observatorio de la Violencia…\n`);

  const seen = new Set<string>();
  const queue: Array<{ title: string; url: string }> = [];

  for (let page = 0; page < TOTAL_PAGES; page++) {
    process.stdout.write(`  Page ${String(page).padStart(2, "0")}/${TOTAL_PAGES - 1} … `);
    try {
      const html = await fetchPage(page);
      const links = extractExcelLinks(html);
      let newCount = 0;
      for (const l of links) {
        if (!seen.has(l.url)) {
          seen.add(l.url);
          queue.push(l);
          newCount++;
        }
      }
      console.log(`${newCount} Excel file(s) found`);
    } catch (err) {
      console.log(`FAILED — ${(err as Error).message}`);
    }
    await sleep(600);
  }

  console.log(`\n📥 Downloading ${queue.length} file(s)…\n`);

  const scraped: ManifestEntry[] = [];
  for (const item of queue) {
    console.log(`  ↓ ${item.title}`);
    const entry = await downloadAndConvert(item.url, item.title);
    if (entry) scraped.push(entry);
    await sleep(400);
  }

  // The manifest lists every document the import knows about, not only these
  // Excel files: scan_documents.py downloads the PDFs it lists and reads them.
  // So update the entries of the files downloaded here, add new ones, and keep
  // the rest in their order. (Rewriting it with only the Excel files made the
  // weekly update skip every PDF.)
  const manifestPath = path.join(DATA_DIR, "manifest.json");
  const files: ManifestEntry[] = fs.existsSync(manifestPath)
    ? (JSON.parse(fs.readFileSync(manifestPath, "utf-8")).files ?? [])
    : [];
  const index = new Map(files.map((e, i) => [e.filename, i]));
  for (const entry of scraped) {
    const i = index.get(entry.filename);
    if (i === undefined) {
      index.set(entry.filename, files.length);
      files.push(entry);
    } else {
      files[i] = { ...files[i], ...entry };
    }
  }

  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ updatedAt: new Date().toISOString(), count: files.length, files }, null, 2)
  );

  console.log(`\n✅ Done — ${scraped.length} file(s) saved to public/data/ (${files.length} in the manifest)`);
  console.log(`   Run "npm run process" to normalize the data for the frontend.\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
