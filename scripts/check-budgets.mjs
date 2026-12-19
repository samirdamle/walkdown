// Size + perf budgets (#403). See docs/release-engineering.md.
// Gzip per entry over its relative-import graph in dist/; bare imports
// are budgeted under their own package. Parse perf: median warm
// parseDeck on the demo deck and a 10x repeat.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const SIZE_BUDGETS = [
  { entry: 'packages/core/dist/index.js', budget: 97000 },
  { entry: 'packages/renderer/dist/index.js', budget: 122000 },
  { entry: 'packages/renderer/dist/adapters.js', budget: 6600 },
  { entry: 'packages/renderer/dist/editor.js', budget: 20000 },
  { entry: 'packages/react/dist/index.js', budget: 2400 },
];

export const PERF_BUDGETS = [
  { name: 'demo deck parse', repeats: 1, budgetMs: 25 },
  { name: '10x deck parse', repeats: 10, budgetMs: 200 },
];

export function collectGraph(entryPath) {
  const seen = new Set();
  const queue = [resolve(entryPath)];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(
      /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g,
    )) {
      let rel = m[1];
      if (!rel.endsWith('.js')) rel += '.js';
      queue.push(resolve(dirname(file), rel));
    }
  }
  return [...seen];
}

export function gzipSize(entryPath) {
  const files = collectGraph(entryPath);
  const buf = Buffer.concat(files.map((f) => readFileSync(f)));
  return { files: files.length, raw: buf.length, gzip: gzipSync(buf, { level: 9 }).length };
}

export function checkSizeBudgets(budgets, root) {
  return budgets.map(({ entry, budget }) => {
    const path = resolve(root, entry);
    if (!existsSync(path)) return { entry, budget, ok: false, error: 'missing (build first)' };
    const { files, raw, gzip } = gzipSize(path);
    return { entry, budget, files, raw, gzip, ok: gzip <= budget };
  });
}

export function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export async function checkPerfBudgets(root, budgets = PERF_BUDGETS) {
  const { parseDeck } = await import(resolve(root, 'packages/core/dist/index.js'));
  const md = readFileSync(resolve(root, 'examples/walkdown-itself.md'), 'utf8');
  return budgets.map(({ name, repeats, budgetMs }) => {
    const src = md.repeat(repeats);
    parseDeck(src);
    const times = [];
    for (let i = 0; i < 15; i++) {
      const t = performance.now();
      parseDeck(src);
      times.push(performance.now() - t);
    }
    const ms = median(times);
    return { name, budgetMs, ms, ok: ms < budgetMs };
  });
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  let failed = false;
  for (const r of checkSizeBudgets(SIZE_BUDGETS, root)) {
    if (r.error) {
      console.error(`FAIL ${r.entry}: ${r.error}`);
      failed = true;
    } else {
      console.log(
        `${r.ok ? 'ok  ' : 'FAIL'} ${relative(root, resolve(root, r.entry))}: ${r.gzip} B gzip / ${r.budget} B budget (${r.files} files, ${r.raw} B raw)`,
      );
      if (!r.ok) failed = true;
    }
  }
  for (const r of await checkPerfBudgets(root)) {
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}: ${r.ms.toFixed(2)} ms median / ${r.budgetMs} ms budget`);
    if (!r.ok) failed = true;
  }
  if (failed) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
