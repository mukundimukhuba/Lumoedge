import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('both Vercel entries only re-export the shared serveApi router', () => {
  const index = readFileSync(new URL('./api/index.js', import.meta.url), 'utf8');
  const catchAll = readFileSync(new URL('./api/[...path].js', import.meta.url), 'utf8');
  assert.match(index, /serveApi\.mjs/);
  assert.match(catchAll, /serveApi\.mjs/);
  assert.equal(index.includes('mergeSessionPreferLicense'), false);
  assert.equal(catchAll.includes('mergeSessionPreferLicense'), false);
  assert.equal(index.includes('loadDb'), false);
  assert.equal(catchAll.includes('loadDb'), false);
});

test('serveApi always prefers handlers.mjs before residual routes', () => {
  const source = readFileSync(new URL('./api/_lib/serveApi.mjs', import.meta.url), 'utf8');
  assert.match(source, /handleApi/);
  assert.match(source, /handlers\.mjs/);
  const handlerCall = source.indexOf("await import('./handlers.mjs')");
  const residualCall = source.indexOf('await handleResidual(');
  assert.ok(handlerCall > 0, 'must dynamic-import handlers');
  assert.ok(residualCall > handlerCall, 'handlers must run before residual routes');
});

test('index.html does not preload firebaseDb (first-paint freeze)', () => {
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  assert.equal(/modulepreload[^>]+firebaseDb/.test(html), false);
  assert.match(html, /do not preload firebase|never preload firebase/i);
  assert.match(html, /lumo-purge-v18/);
});
