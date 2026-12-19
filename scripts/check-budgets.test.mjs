import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  collectGraph,
  gzipSize,
  checkSizeBudgets,
  median,
  SIZE_BUDGETS,
} from './check-budgets.mjs';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'wd-budgets-'));
  writeFileSync(join(dir, 'a.js'), "import './b.js';\nimport x from 'bare-pkg';\nexport const a = x;\n");
  writeFileSync(join(dir, 'b.js'), "import './c';\nexport const b = 1;\n");
  writeFileSync(join(dir, 'c.js'), 'export const c = 2;\n');
  writeFileSync(join(dir, 'unrelated.js'), 'export const z = 9;\n');
  return dir;
}

test('collectGraph follows relative imports, skips bare and unrelated', () => {
  const dir = fixture();
  const files = collectGraph(join(dir, 'a.js')).map((f) => f.split('/').pop());
  assert.deepEqual(files.sort(), ['a.js', 'b.js', 'c.js']);
});

test('gzipSize reports raw and gzip of the graph', () => {
  const dir = fixture();
  const { files, raw, gzip } = gzipSize(join(dir, 'a.js'));
  assert.equal(files, 3);
  assert.ok(raw > 0 && gzip > 0 && gzip < raw + 100);
});

test('checkSizeBudgets fails over budget and on missing entry', () => {
  const dir = fixture();
  const [over] = checkSizeBudgets([{ entry: 'a.js', budget: 1 }], dir);
  assert.equal(over.ok, false);
  const [missing] = checkSizeBudgets([{ entry: 'nope.js', budget: 1 }], dir);
  assert.equal(missing.ok, false);
  assert.match(missing.error, /missing/);
  const [under] = checkSizeBudgets([{ entry: 'a.js', budget: 100000 }], dir);
  assert.equal(under.ok, true);
});

test('median picks the middle value', () => {
  assert.equal(median([9, 1, 5]), 5);
  assert.equal(median([4]), 4);
});

test('every published entry has a budget', () => {
  const entries = SIZE_BUDGETS.map((b) => b.entry);
  for (const e of [
    'packages/core/dist/index.js',
    'packages/renderer/dist/index.js',
    'packages/renderer/dist/adapters.js',
    'packages/renderer/dist/editor.js',
    'packages/react/dist/index.js',
  ]) assert.ok(entries.includes(e), e);
});
