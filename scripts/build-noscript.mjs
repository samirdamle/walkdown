#!/usr/bin/env node
/**
 * Build-time static render for the demo page (issue #246, spec
 * §7.5 rung 5): renders examples/walkdown-itself.md to a linear
 * document with core's `renderStatic` (compiled first, so the
 * Variables section resolves from its defaults, issue #411)
 * and embeds it in
 * demo/index.html inside `<noscript>`, between the
 * `wd-static-begin` / `wd-static-end` markers — so the same URL
 * is a readable document with JS off.
 *
 * The payload is committed in demo/index.html (like the
 * generated tokens): the author regenerates it after changing
 * the deck with `npm run noscript`, and the freshness guardrail
 * is `--check` — it exits non-zero, loudly, when the committed
 * payload differs from a fresh render. The Pages workflow runs
 * `noscript:check` before staging the site, so a stale payload
 * fails the deploy build instead of shipping a blank no-JS page;
 * the renderer test suite pins the same invariant (demo.test.ts).
 * The build does NOT regenerate silently: a stale payload must
 * be a visible failure, not a quiet rewrite.
 *
 * Usage:
 *   node scripts/build-noscript.mjs          regenerate the payload
 *   node scripts/build-noscript.mjs --check  fail if the payload is stale
 *
 * Requires the core build (`npm run build` first): the script
 * imports the parser and the static renderer from
 * packages/core/dist.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DECK_PATH = resolve(root, 'examples/walkdown-itself.md');
const PAGE_PATH = resolve(root, 'demo/index.html');
const BEGIN = '<!-- wd-static-begin -->';
const END = '<!-- wd-static-end -->';

async function freshPayload() {
  let core;
  try {
    core = await import(new URL('../packages/core/dist/index.js', import.meta.url));
  } catch {
    console.error('build-noscript: packages/core/dist is missing — run `npm run build` first.');
    process.exit(1);
  }
  const deck = core.compileDeck(readFileSync(DECK_PATH, 'utf8')).deck;
  return `\n${core.renderStatic(deck)}\n`;
}

function extractPayload(page) {
  const begin = page.indexOf(BEGIN);
  const end = page.indexOf(END);
  if (begin === -1 || end === -1 || end < begin) {
    console.error(
      'build-noscript: demo/index.html has no wd-static markers — the <noscript> block is missing.',
    );
    process.exit(1);
  }
  return { committed: page.slice(begin + BEGIN.length, end), begin, end };
}

const check = process.argv.includes('--check');
const page = readFileSync(PAGE_PATH, 'utf8');
const { committed, begin, end } = extractPayload(page);
const fresh = await freshPayload();

if (check) {
  if (committed !== fresh) {
    console.error(
      'build-noscript: STALE noscript payload in demo/index.html — the deck changed since it was last generated.\n' +
        'Run `npm run noscript` and commit the result.',
    );
    process.exit(1);
  }
  console.log('build-noscript: noscript payload is fresh.');
  process.exit(0);
}

if (committed === fresh) {
  console.log('build-noscript: noscript payload is already fresh.');
  process.exit(0);
}
writeFileSync(PAGE_PATH, page.slice(0, begin + BEGIN.length) + fresh + page.slice(end));
console.log('build-noscript: regenerated the noscript payload in demo/index.html.');
