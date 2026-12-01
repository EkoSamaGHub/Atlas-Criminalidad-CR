/**
 * OKF Loader for Atlas-Criminalidad-CR
 *
 * Loads the generated Open Knowledge Format bundle and provides context
 * for LLM conversations about Costa Rican crime data.
 */

import fs from 'fs';
import path from 'path';

interface OKFFile {
  path: string;
  frontmatter: Record<string, unknown>;
  body: string;
}

interface LoadedOKF {
  files: OKFFile[];
  markdown: string;
}

/**
 * Parse YAML frontmatter from markdown.
 * Returns [frontmatter object, body text]
 */
function parseFrontmatter(content: string): [Record<string, unknown>, string] {
  const lines = content.split('\n');

  if (lines[0] !== '---') {
    return [{}, content];
  }

  let endIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') {
      endIdx = i;
      break;
    }
  }

  if (endIdx === -1) {
    return [{}, content];
  }

  const yamlLines = lines.slice(1, endIdx);
  const fm: Record<string, unknown> = {};

  for (const line of yamlLines) {
    const match = line.match(/^(\w+):\s*(.*)$/);
    if (match) {
      const [, key, value] = match;
      try {
        fm[key] = JSON.parse(value);
      } catch {
        fm[key] = value;
      }
    }
  }

  const body = lines.slice(endIdx + 1).join('\n').trim();
  return [fm, body];
}

/**
 * Recursively read markdown files from OKF bundle directory.
 */
function readOKFDirectory(dirPath: string): OKFFile[] {
  const files: OKFFile[] = [];

  function walk(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith('.md')) {
        const content = fs.readFileSync(fullPath, 'utf-8');
        const [frontmatter, body] = parseFrontmatter(content);
        files.push({
          path: fullPath,
          frontmatter,
          body,
        });
      }
    }
  }

  walk(dirPath);
  return files;
}

/**
 * Load OKF bundle from the knowledge directory.
 * Returns the bundle as markdown text ready for LLM context.
 */
export function loadOKFBundle(bundlePath: string = './knowledge/costa-rica-oij'): LoadedOKF {
  const fullPath = path.resolve(bundlePath);

  if (!fs.existsSync(fullPath)) {
    console.warn(`OKF bundle not found at ${fullPath}`);
    return { files: [], markdown: '' };
  }

  const files = readOKFDirectory(fullPath);

  // Sort by path for consistent output
  files.sort((a, b) => a.path.localeCompare(b.path));

  // Build markdown context
  const markdown = files
    .map(f => `## ${f.frontmatter.title || path.basename(f.path)}\n\n${f.body}`)
    .join('\n\n---\n\n');

  return { files, markdown };
}

/**
 * Create a system prompt that includes OKF context for grounded LLM responses.
 */
export function createGroundedPrompt(userMessage: string, okfMarkdown: string): string {
  return `You are analyzing Costa Rican crime data from official OIJ (Organismo de Investigación Judicial) sources.

## Reference Knowledge Base

${okfMarkdown}

## Instructions

1. Base all responses on the knowledge base above
2. Cite specific numbers, years, and provinces when available
3. If asked about 2021, note the methodology break: 2021 data is not comparable to other years
4. If information is not in the knowledge base, say so clearly
5. Provide context for anomalies (e.g., the 2021 spike in all crime categories)

## User Question

${userMessage}`;
}

/**
 * Filter OKF files by type or tag.
 */
export function filterOKFFiles(
  files: OKFFile[],
  options: { type?: string; tag?: string }
): OKFFile[] {
  return files.filter(f => {
    if (options.type && f.frontmatter.type !== options.type) {
      return false;
    }
    if (options.tag) {
      const tags = f.frontmatter.tags || '';
      if (typeof tags === 'string') {
        return tags.includes(options.tag);
      }
      if (Array.isArray(tags)) {
        return tags.includes(options.tag);
      }
    }
    return true;
  });
}
