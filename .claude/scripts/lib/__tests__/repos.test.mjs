import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { LEGADO, REGISTRY_PATH, baseOf, detectRepo, loadRepos } from '../repos.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'repos-'));
const registry = {
  api: { base: 'dev', marcador: { archivo: 'artisan' } },
  shop: { base: 'main', marcador: { archivo: 'package.json', nombre: 'shop' } },
  tiendas: { base: 'dev', marcador: { archivo: 'package.json', nombre: 'tiendas' } },
};

test('el registro real se lee y declara base y marcador de cada repo', () => {
  const real = loadRepos(REGISTRY_PATH);
  assert.ok(Object.keys(real).length >= 3);
  for (const [name, info] of Object.entries(real)) {
    assert.ok(info.base, `${name} sin base`);
    assert.ok(info.marcador?.archivo, `${name} sin marcador`);
  }
});

test('sin archivo o con uno roto vale la lista legada', () => {
  assert.equal(loadRepos(join(tmp(), 'no.json')), LEGADO);
  const roto = join(tmp(), 'r.json');
  writeFileSync(roto, '{');
  assert.equal(loadRepos(roto), LEGADO);
});

test('dos repos Next con package.json se distinguen por su name', () => {
  const a = tmp();
  writeFileSync(join(a, 'package.json'), JSON.stringify({ name: 'tiendas' }));
  writeFileSync(join(a, 'next.config.ts'), '');
  assert.equal(detectRepo(a, registry), 'tiendas');
  const b = tmp();
  writeFileSync(join(b, 'package.json'), JSON.stringify({ name: 'shop' }));
  assert.equal(detectRepo(b, registry), 'shop');
});

test('el marcador de sólo archivo y la carpeta sin marcador', () => {
  const a = tmp();
  writeFileSync(join(a, 'artisan'), '');
  assert.equal(detectRepo(a, registry), 'api');
  assert.equal(detectRepo(tmp(), registry), null);
});

test('baseOf da la base declarada o null', () => {
  assert.equal(baseOf('shop', registry), 'main');
  assert.equal(baseOf('otro', registry), null);
  assert.equal(baseOf('posveapi', LEGADO), null);
});
