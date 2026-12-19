import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportedNames, diffReport } from './check-api.mjs';

test('extracts value, type, aliased and declared exports', () => {
  const dts = [
    "export { parseDeck, type Deck, internal as publicName } from './x.js';",
    'export declare function defineThing(): void;',
    'export interface Props { a: string }',
    'export type Alias = string;',
  ].join('\n');
  assert.deepEqual(exportedNames(dts), ['Alias', 'Deck', 'Props', 'defineThing', 'parseDeck', 'publicName']);
});

test('diff catches accidental added export', () => {
  assert.deepEqual(
    diffReport({ '@walkdown/core': ['parseDeck'] }, { '@walkdown/core': ['parseDeck', 'sneaky'] }),
    ['@walkdown/core: added export sneaky'],
  );
});

test('diff catches removed export and new entry', () => {
  assert.deepEqual(
    diffReport({ a: ['x'] }, { b: ['y'] }),
    ['a: removed export x', 'b: added export y'],
  );
});

test('identical reports diff clean', () => {
  assert.deepEqual(diffReport({ a: ['x'] }, { a: ['x'] }), []);
});
