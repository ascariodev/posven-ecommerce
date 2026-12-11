// repos.mjs: el registro único de los repos del espacio posven, `.claude/repos.json`. Antes la
// lista vivía copiada en sync-repos, lib/common, plan-state, instalar y census, y un repo nuevo
// quedaba fuera de alguna sin que nada avisara.
//
// Cada entrada: nombre del repo (= carpeta del checkout principal en posven/) →
//   base     rama de la que salen las tareas y a la que vuelven (worktree.mjs exige que el
//            checkout principal esté en ella);
//   marcador cómo reconocer el repo desde dentro de un repo suelto o un worktree con otro nombre
//            de carpeta: {archivo} que existe, o {archivo, nombre} cuyo JSON trae ese `name`;
//   remoto   URL de origin para instalar.mjs, o null si aún no existe;
//   codigo   globs del código propio para census.mjs.
// Dar de alta un repo = agregar su entrada aquí y correr sync-repos con él. Un repo registrado
// que todavía no está clonado se ignora donde se recorren los repos presentes.
//
// Sin el archivo (una copia vieja de .claude en un repo) vale LEGADO, la lista de antes, sin base.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REGISTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'repos.json');

export const LEGADO = {
  posveapi: { marcador: { archivo: 'artisan' } },
  'posven-ecommerce': { marcador: { archivo: 'next.config.ts' } },
  posvenapp: { marcador: { archivo: 'app.json' } },
};

export function loadRepos(path = REGISTRY_PATH) {
  try {
    const registry = JSON.parse(readFileSync(path, 'utf8'));
    return registry && typeof registry === 'object' && Object.keys(registry).length ? registry : LEGADO;
  } catch {
    return LEGADO;
  }
}

function matches(dir, marcador) {
  if (!marcador?.archivo) return false;
  const file = join(dir, marcador.archivo);
  if (!existsSync(file)) return false;
  if (!marcador.nombre) return true;
  try {
    return JSON.parse(readFileSync(file, 'utf8'))?.name === marcador.nombre;
  } catch {
    return false;
  }
}

/** Nombre del repo cuyo marcador está en `dir`, o null. Los marcadores con `nombre` van primero. */
export function detectRepo(dir, registry = loadRepos()) {
  const entries = Object.entries(registry).sort(([, a], [, b]) => Number(!!b.marcador?.nombre) - Number(!!a.marcador?.nombre));
  return entries.find(([, info]) => matches(dir, info.marcador))?.[0] ?? null;
}

/** Rama base declarada del repo, o null si no está registrado o no la declara. */
export function baseOf(name, registry = loadRepos()) {
  return registry[name]?.base ?? null;
}
