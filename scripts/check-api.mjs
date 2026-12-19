// API report snapshot (#404). See docs/api-surface.md.
// Extracts exported names from each package's built .d.ts entries
// (per its exports map) and diffs against api-report.json.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function exportedNames(dts) {
  const names = new Set();
  for (const m of dts.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()?.trim();
      if (name) names.add(name);
    }
  }
  for (const m of dts.matchAll(/export\s+(?:declare\s+)?(?:abstract\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g)) {
    names.add(m[1]);
  }
  return [...names].sort();
}

export function collectReport(root) {
  const report = {};
  for (const pkg of ['core', 'renderer', 'react']) {
    const dir = resolve(root, 'packages', pkg);
    const manifest = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
    for (const [subpath, entry] of Object.entries(manifest.exports)) {
      const types = typeof entry === 'string' ? entry : entry.types;
      const path = resolve(dir, types);
      if (!existsSync(path)) throw new Error(`missing ${path} (build first)`);
      report[manifest.name + (subpath === '.' ? '' : subpath.slice(1))] =
        exportedNames(readFileSync(path, 'utf8'));
    }
  }
  return report;
}

export function diffReport(expected, actual) {
  const problems = [];
  for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    const e = new Set(expected[key] ?? []);
    const a = new Set(actual[key] ?? []);
    for (const n of a) if (!e.has(n)) problems.push(`${key}: added export ${n}`);
    for (const n of e) if (!a.has(n)) problems.push(`${key}: removed export ${n}`);
  }
  return problems;
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const reportPath = resolve(root, 'api-report.json');
  const actual = collectReport(root);
  if (process.argv.includes('--update')) {
    writeFileSync(reportPath, JSON.stringify(actual, null, 2) + '\n');
    console.log(`api-report.json updated (${Object.keys(actual).length} entries)`);
    return;
  }
  const expected = JSON.parse(readFileSync(reportPath, 'utf8'));
  const problems = diffReport(expected, actual);
  if (problems.length) {
    console.error('API surface changed (run npm run api:update if intentional):');
    for (const p of problems) console.error('  ' + p);
    process.exit(1);
  }
  console.log(`API surface matches api-report.json (${Object.keys(actual).length} entries)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
