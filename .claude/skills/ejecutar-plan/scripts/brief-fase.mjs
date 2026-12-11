#!/usr/bin/env node
// brief-fase.mjs: escribe el brief de UNA fase de un plan en un archivo, para despacharla sin
// pegar texto en la conversación de quien coordina (lo pegado queda en su contexto el resto de
// la sesión) y sin releer el plan entero en cada fase.
//
// El brief lleva: el Contexto mínimo del plan, el tramo de la fase si el plan tiene tramos, la
// fase entera, las Decisiones que la nombran («Fase N») y las generales (las que no nombran
// ninguna fase), y una sección «Ajustes» que completa quien coordina antes del despacho.
//
// Dónde: `<padre>/.claude/docs/delivery/<tarea>/fase-<N>.md` (ignorado por git), con `<padre>` la
// carpeta de posven que contiene `.claude/sync/manifest.json`; fuera de posven, en el directorio
// temporal. Imprime la ruta absoluta y nada más.
//
// Uso: node brief-fase.mjs <ruta del plan> <N>
// Sale 1 con un mensaje si el plan o la fase no existen.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Secciones `## ` del plan como [{ titulo, lineas }].
function secciones(texto) {
  const out = [];
  let cur = { titulo: '', lineas: [] };
  for (const l of texto.split('\n')) {
    if (/^## /.test(l)) {
      out.push(cur);
      cur = { titulo: l.slice(3).trim(), lineas: [l] };
    } else cur.lineas.push(l);
  }
  out.push(cur);
  return out;
}

const recortar = (lineas) => {
  const a = [...lineas];
  while (a.length && !a[0].trim()) a.shift();
  while (a.length && !a[a.length - 1].trim()) a.pop();
  return a;
};

// Viñetas de primer nivel de una sección, cada una con sus líneas de continuación.
function vinetas(lineas) {
  const out = [];
  for (const l of lineas.slice(1)) {
    if (/^- /.test(l)) out.push([l]);
    else if (out.length && (/^\s+\S/.test(l) || (l.trim() && !/^#/.test(l)))) out[out.length - 1].push(l);
  }
  return out.map((v) => v.join('\n'));
}

// `n`: número de fase (`3`), fase insertada (`3b`), residuo (`R`) o hallazgos finales (`R2`).
export function armarBrief(texto, n, rutaPlan = '') {
  const lineas = texto.split('\n');
  const reFase = new RegExp(`^### \\[[ xX~-]\\] Fase ${n}(?![\\w])`);
  const ini = lineas.findIndex((l) => reFase.test(l));
  if (ini < 0) return null;
  let fin = lineas.findIndex((l, i) => i > ini && /^#{2,3} /.test(l));
  if (fin < 0) fin = lineas.length;
  const fase = recortar(lineas.slice(ini, fin));

  // Tramo: el `## Tramo` más cercano por encima de la fase, si lo hay.
  let tramo = null;
  for (let i = ini; i >= 0; i--) {
    if (/^## Tramo\b/i.test(lineas[i])) {
      tramo = lineas[i].slice(3).trim();
      break;
    }
    if (/^## /.test(lineas[i]) && !/^## Fases/i.test(lineas[i])) break;
  }

  const secs = secciones(texto);
  const contexto = secs.find((s) => /^Contexto m[ií]nimo/i.test(s.titulo));
  const decisiones = secs.find((s) => /^Decisiones/i.test(s.titulo));
  const propias = new RegExp(`\\bFase ${n}\\b|\\bF${n}\\b`);
  const otras = /\bFases? \d+|\bF\d+\b/;
  const dec = decisiones ? vinetas(decisiones.lineas).filter((d) => propias.test(d) || !otras.test(d)) : [];

  const titulo = (lineas.find((l) => /^# /.test(l)) || '# Plan').slice(2).trim();
  const partes = [
    `# Brief — ${titulo} · Fase ${n}`,
    '',
    rutaPlan ? `Plan: \`${rutaPlan}\` (no lo releas entero: este brief es tu tarea).` : '',
    tramo ? `Tramo: ${tramo}` : '',
    '',
    ...(contexto ? recortar(contexto.lineas) : ['## Contexto mínimo', '', '(el plan no tiene)']),
    '',
    '## Fase',
    '',
    ...fase,
    '',
    '## Decisiones que la tocan',
    '',
    ...(dec.length ? dec : ['(ninguna)']),
    '',
    '## Ajustes',
    '',
    '(ninguno)',
    '',
  ];
  return partes.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}

// Carpeta de posven (la que tiene `.claude/sync/manifest.json`) sobre el plan, o null.
export function padreDe(ruta) {
  let dir = dirname(resolve(ruta));
  for (;;) {
    if (existsSync(join(dir, '.claude', 'sync', 'manifest.json'))) return dir;
    const arriba = dirname(dir);
    if (arriba === dir) return null;
    dir = arriba;
  }
}

export function escribirBrief(rutaPlan, n) {
  const plan = resolve(rutaPlan);
  if (!existsSync(plan)) throw new Error(`brief-fase: no existe el plan ${plan}`);
  const brief = armarBrief(readFileSync(plan, 'utf8'), n, plan);
  if (brief === null) throw new Error(`brief-fase: el plan no tiene «### [ ] Fase ${n}»`);
  const tarea = basename(plan, '.md');
  const padre = padreDe(plan);
  const dir = padre ? join(padre, '.claude', 'docs', 'delivery', tarea) : join(tmpdir(), 'posven-briefs', tarea);
  mkdirSync(dir, { recursive: true });
  const salida = join(dir, `fase-${n}.md`);
  writeFileSync(salida, brief);
  return salida;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [ruta, n] = process.argv.slice(2);
  if (!ruta || !/^(\d+[a-z]?|R\d*)$/.test(n || '')) {
    console.error('Uso: node brief-fase.mjs <ruta del plan> <N | Nb | R | Rn>');
    process.exit(1);
  }
  try {
    console.log(escribirBrief(ruta, n));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
