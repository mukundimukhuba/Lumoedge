import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { firebaseRead, firebaseWrite, mergeSessionPreferLicense } from './api/_lib/clientMerge.mjs';

function walkMjs(dir, out = []) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    if (name.isDirectory()) walkMjs(path, out);
    else if (name.name.endsWith('.mjs') || name.name.endsWith('.js')) out.push(path);
  }
  return out;
}

test('api/_lib never hard-codes Firebase RTDB URLs', () => {
  const files = walkMjs(new URL('./api/_lib', import.meta.url).pathname);
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.equal(
      source.includes('firebaseio.com'),
      false,
      `${file} must not reference firebaseio.com`,
    );
    assert.equal(
      /FIREBASE_DATABASE_URL/.test(source),
      false,
      `${file} must not read FIREBASE_DATABASE_URL`,
    );
  }
});

test('firebaseRead/Write aliases are Supabase path helpers', async () => {
  const source = readFileSync(new URL('./api/_lib/clientMerge.mjs', import.meta.url), 'utf8');
  assert.match(source, /readStoredPath/);
  assert.match(source, /writeStoredPath/);
  assert.match(source, /supabasePaths\.mjs/);
  assert.equal(typeof firebaseRead, 'function');
  assert.equal(typeof firebaseWrite, 'function');
});

test('licensed phone sessions keep the key when a sync omits bot.licenseKey', () => {
  const next = mergeSessionPreferLicense(
    {
      accessStatus: 'licensed',
      bot: { licenseKey: 'LUMO-KEEP', name: 'Pulse' },
      device: { id: 'old', label: 'Android phone' },
    },
    {
      accessStatus: 'licensed',
      bot: { name: 'Pulse' },
      device: { id: 'new', label: 'Android phone' },
    },
  );
  assert.equal(next.bot.licenseKey, 'LUMO-KEEP');
  assert.equal(next.accessStatus, 'licensed');
  assert.equal(next.device.id, 'new');
});

test('explicit pending + empty licenseKey clears a leftover key (sessionGate freeload path)', () => {
  const next = mergeSessionPreferLicense(
    {
      accessStatus: 'licensed',
      bot: { licenseKey: 'LUMO-OLD' },
    },
    {
      accessStatus: 'pending',
      bot: { licenseKey: '' },
    },
  );
  assert.equal(next.bot.licenseKey, '');
  assert.equal(next.accessStatus, 'pending');
});

test('frontend Firebase client stays disabled', () => {
  const source = readFileSync(
    new URL('./assets/firebaseDb-Da6NOW1w.js', import.meta.url),
    'utf8',
  );
  assert.match(source, /function J\(\)\{return!1\}/);
});
