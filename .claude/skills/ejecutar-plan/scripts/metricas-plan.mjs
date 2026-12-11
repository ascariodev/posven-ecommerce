#!/usr/bin/env node
// metricas-plan.mjs: cuánto costó un plan, para comparar planes y saber qué regla del flujo sirve.
//
// Lee las transcripciones de Claude Code (`~/.claude/projects/*posven*`, subagentes incluidos) de
// las sesiones de los últimos N días que mencionan el plan, separa planificación (sin despachos de
// `implementador-fase`) de ejecución, y suma por rol: llamadas, contexto enviado (entrada + caché
// leída + caché escrita), salida y modelo. Del plan cuenta fases hechas, agregadas (`Nb`, `R`) y,
// de las transcripciones, rondas de corrección, compactaciones y consultas al grafo.
//
// Imprime un bloque `## Métricas` en Markdown para pegar al final del plan al cerrarlo.
//
// Uso: node metricas-plan.mjs <ruta del plan> [--dias 30] [--proyectos <dir>]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const lineas = (p) =>
  readFileSync(p, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);

const clave = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 300);
const comun = (a, b) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};

// Totales de una transcripción: llamadas únicas (por id de mensaje), contexto, salida, modelos,
// compactaciones, despachos de subagentes y consultas al grafo.
export function medirTranscripcion(archivo, incluir = () => true) {
  const r = { llamadas: 0, contexto: 0, salida: 0, modelos: {}, compactaciones: 0, despachos: [], grafo: 0, affected: 0, pedido: '' };
  const vistos = new Set();
  const usos = new Set();
  const entradas = Array.isArray(archivo) ? archivo : lineas(archivo);
  for (const [i, e] of entradas.entries()) {
    if (!incluir(e, i)) continue;
    if (e.type === 'system' && e.subtype === 'compact_boundary') r.compactaciones++;
    if (!r.pedido && e.type === 'user') {
      const c = e.message?.content;
      r.pedido = clave(typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join(' ') : '');
    }
    if (e.type !== 'assistant' || !e.message) continue;
    const m = e.message;
    const id = m.id || e.uuid;
    const u = m.usage;
    if (u && !vistos.has(id)) {
      vistos.add(id);
      r.llamadas++;
      r.contexto += (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      r.salida += u.output_tokens ?? 0;
      const mod = /opus/i.test(m.model || '') ? 'opus' : /sonnet/i.test(m.model || '') ? 'sonnet' : /haiku/i.test(m.model || '') ? 'haiku' : 'otro';
      r.modelos[mod] = (r.modelos[mod] ?? 0) + 1;
    }
    for (const c of Array.isArray(m.content) ? m.content : []) {
      if (c.type !== 'tool_use' || usos.has(c.id)) continue;
      if (c.id) usos.add(c.id);
      const i = c.input || {};
      if (c.name === 'Agent' || c.name === 'Task') r.despachos.push({ tipo: i.subagent_type || 'general-purpose', pedido: clave(i.prompt) });
      if (c.name === 'Bash') {
        const cmd = String(i.command || '');
        const consultas = cmd.match(/\bgraphify\s+(explain|affected|query|path)\b/g) || [];
        r.grafo += consultas.length;
        r.affected += consultas.filter((x) => /affected/.test(x)).length;
      }
    }
  }
  return r;
}

// Nombres de plan (`AAAA-MM-DD-nombre`) en un texto; en comandos, sólo los que van en una ruta.
const NOMBRE = /\b(\d{4}-\d{2}-\d{2}-[a-z0-9-]*[a-z0-9])(?![a-z0-9-])/gi;
// Sólo rutas de planes (`docs/plans/…`, `terminados/`) o de sus briefs (`docs/delivery/<plan>/`): una
// spec con fecha en el nombre no es un plan.
const NOMBRE_RUTA = /(?:docs\/plans\/(?:terminados\/)?|docs\/delivery\/)(\d{4}-\d{2}-\d{2}-[a-z0-9-]*[a-z0-9])(?=\.dudas\.md|\.md|\/)/gi;
// Un comando que escribe o mueve el plan (no uno que sólo lo consulta).
const ESCRIBE = /(?:>|\btee\b|sed\s+-i|\bpython3?\b|\bnode\b|\bgit\b[^|;&]*\b(?:add|mv|commit|rm)\b|brief-fase|metricas-plan)/;
const nombres = (t, re = NOMBRE) => [...String(t || '').matchAll(re)].map((m) => m[1].toLowerCase());
const textoUsuario = (e) => {
  const c = e.message?.content;
  return typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join(' ') : '';
};

// Planes que una entrada de la sesión principal pone en curso: el pedido del usuario (o lo que
// reinyecta un hook) y las rutas que tocan las herramientas. El resumen de una compactación no cuenta.
// Fuertes: el pedido del usuario, los argumentos de una skill, escribir o mover el plan.
// Débiles: leer o consultar un plan; sólo cuentan si todavía no hay plan en curso (otro plan que se
// consulta de referencia no cambia el tramo).
function referencias(e, origen = []) {
  const ref = { fuertes: [], debiles: [] };
  if (e.isCompactSummary || e.isMeta) return ref;
  if (e.type === 'user') {
    const t = textoUsuario(e);
    ref.fuertes.push(...nombres(t));
    if (ref.fuertes.length) origen.push(`usuario: ${t.replace(/\s+/g, ' ').slice(0, 90)}`);
    return ref;
  }
  if (e.type !== 'assistant' || !Array.isArray(e.message?.content)) return ref;
  for (const c of e.message.content) {
    if (c.type !== 'tool_use') continue;
    const i = c.input || {};
    const rutas = [i.file_path, i.path, i.notebook_path].flatMap((v) => nombres(v, NOMBRE_RUTA));
    const cmd = nombres(i.command, NOMBRE_RUTA);
    const fuertes = [
      ...(/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(c.name) ? rutas : []),
      ...(ESCRIBE.test(String(i.command || '')) ? cmd : []),
      ...(c.name === 'Skill' ? nombres(i.args) : []),
    ];
    const debiles = [...rutas, ...cmd].filter((n) => !fuertes.includes(n));
    if (fuertes.length || debiles.length)
      origen.push(`${c.name}${fuertes.length ? '' : ' (consulta)'}: ${String(i.file_path || i.path || i.command || i.args || '').replace(/\s+/g, ' ').slice(0, 90)}`);
    ref.fuertes.push(...fuertes);
    ref.debiles.push(...debiles);
  }
  return ref;
}

// Plan en curso en cada entrada de una sesión: una sesión que ejecuta B1, B2 y B3 seguidos se
// reparte por tramos. Lo de antes de la primera referencia va al primer plan.
export function etiquetar(entradas, cambios = []) {
  const tags = [];
  let actual = null;
  for (const e of entradas) {
    const origen = [];
    const { fuertes, debiles } = referencias(e, origen);
    const r = fuertes.length ? fuertes : actual ? [] : debiles;
    if (r.length) {
      const nuevo = r.includes(actual) ? actual : r[0];
      if (nuevo !== actual) cambios.push({ hora: e.timestamp || '?', plan: nuevo, origen: origen.join(' | ') });
      actual = nuevo;
    }
    tags.push(actual);
  }
  const primera = tags.find(Boolean) ?? null;
  for (let i = 0; i < tags.length && tags[i] === null; i++) tags[i] = primera;
  return tags;
}

// Un subagente es del plan si su pedido lo nombra; si nombra otro, no; si no nombra ninguno, va
// con el plan que estaba en curso en la sesión principal cuando arrancó.
export function planDelSubagente(entradas, principal, tags) {
  const primero = entradas.find((e) => e.type === 'user');
  const n = [...new Set(primero ? nombres(textoUsuario(primero)) : [])];
  if (n.length === 1) return n;
  const ts = entradas.find((e) => e.timestamp)?.timestamp;
  let tag = tags.find(Boolean) ?? null;
  if (ts) for (const [i, e] of principal.entries()) if (e.timestamp && e.timestamp <= ts && tags[i]) tag = tags[i];
  // nombra varios planes (un revisor de los tres): va con el plan en curso, o con el primero que nombra
  if (n.length > 1) return [n.includes(tag) ? tag : n[0]];
  return tag ? [tag] : [];
}

// Sesiones principales de posven en los últimos `dias` que mencionan la tarea.
export function sesionesDelPlan(tarea, proyectos, dias) {
  const desde = Date.now() - dias * 864e5;
  const out = [];
  if (!existsSync(proyectos)) return out;
  for (const d of readdirSync(proyectos)) {
    if (!/posven/i.test(d)) continue;
    const dir = join(proyectos, d);
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (!n.endsWith('.jsonl') || statSync(p).mtimeMs < desde) continue;
      if (readFileSync(p, 'utf8').includes(tarea)) out.push({ archivo: p, id: basename(n, '.jsonl'), dir });
    }
  }
  return out;
}

export function medirPlan(rutaPlan, { dias = 30, proyectos = join(homedir(), '.claude', 'projects') } = {}) {
  const tarea = basename(rutaPlan, '.md');
  const texto = readFileSync(rutaPlan, 'utf8');
  const fases = [...texto.matchAll(/^### \[([ xX~-])\] Fase (\S+)/gm)];
  const hechas = fases.filter((f) => /[xX]/.test(f[1]));
  const agregadas = fases.filter((f) => /^\d+[a-z]$|^R\d*$/.test(f[2])).map((f) => f[2]);
  const pantalla = (texto.match(/^### \[[xX]\] Fase \S+ .*\[pantalla\]/gm) || []).length;

  const roles = {};
  const fases_ = {
    planificación: { sesiones: 0, contexto: 0, salida: 0, compartida: new Set() },
    ejecución: { sesiones: 0, contexto: 0, salida: 0, compartida: new Set() },
  };
  let compactaciones = 0;
  let grafo = 0;
  let affected = 0;
  let implementadores = 0;
  const sumar = (rol, m) => {
    const r = (roles[rol] ??= { llamadas: 0, contexto: 0, salida: 0, modelos: {} });
    r.llamadas += m.llamadas;
    r.contexto += m.contexto;
    r.salida += m.salida;
    for (const [k, v] of Object.entries(m.modelos)) r.modelos[k] = (r.modelos[k] ?? 0) + v;
  };

  const propio = tarea.toLowerCase();
  for (const s of sesionesDelPlan(tarea, proyectos, dias)) {
    const entradas = lineas(s.archivo);
    const tags = etiquetar(entradas);
    if (!tags.includes(propio)) continue; // sólo lo nombra de pasada (otro plan, un resumen)
    const otros = [...new Set(tags.filter((t) => t && t !== propio))];
    const principal = medirTranscripcion(entradas, (_, i) => tags[i] === propio);
    const todosLosDespachos = medirTranscripcion(entradas).despachos.filter((x) => x.pedido);
    const subDir = join(s.dir, s.id, 'subagents');
    const subs = (existsSync(subDir) ? readdirSync(subDir).filter((n) => n.endsWith('.jsonl')) : [])
      .map((n) => lineas(join(subDir, n)))
      .filter((es) => planDelSubagente(es, entradas, tags).includes(propio))
      .map((es) => medirTranscripcion(es));
    const ejecuta = principal.despachos.some((d) => /implementador/i.test(d.tipo));
    const etapa = ejecuta ? 'ejecución' : 'planificación';
    implementadores += principal.despachos.filter((d) => /implementador/i.test(d.tipo)).length;
    sumar(ejecuta ? 'coordinador' : 'planificador', principal);
    const totales = fases_[etapa];
    totales.sesiones++;
    for (const o of otros) totales.compartida.add(o);
    totales.contexto += principal.contexto;
    totales.salida += principal.salida;
    compactaciones += principal.compactaciones;
    grafo += principal.grafo;
    affected += principal.affected;
    for (const m of subs) {
      const d = m.pedido && [...todosLosDespachos].sort((a, b) => comun(b.pedido, m.pedido) - comun(a.pedido, m.pedido))[0];
      sumar(d && comun(d.pedido, m.pedido) > 40 ? d.tipo : 'subagente', m);
      totales.contexto += m.contexto;
      totales.salida += m.salida;
      compactaciones += m.compactaciones;
      grafo += m.grafo;
      affected += m.affected;
    }
  }
  const despachables = hechas.length - pantalla;
  return {
    tarea,
    fases: { hechas: hechas.length, total: fases.length, agregadas },
    rondas: Math.max(0, implementadores - despachables),
    compactaciones,
    grafo,
    affected,
    etapas: fases_,
    roles,
  };
}

const M = (n) => `${(n / 1e6).toFixed(1)}M`;
const compartida = (x) => (x.compartida?.size ? ` (compartida con ${[...x.compartida].map((n) => n.slice(11)).join(', ')})` : '');

export function bloqueMarkdown(r, fecha = new Date()) {
  const { planificación: p, ejecución: e } = r.etapas;
  const roles = Object.entries(r.roles)
    .sort((a, b) => b[1].contexto - a[1].contexto)
    .map(([rol, x]) => {
      const total = Object.values(x.modelos).reduce((a, b) => a + b, 0) || 1;
      const mods = Object.entries(x.modelos)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} ${Math.round((v / total) * 100)} %`)
        .join(', ');
      return `${rol} ${M(x.contexto)} (${mods})`;
    })
    .join(' · ');
  return [
    '## Métricas',
    '',
    `- Medido: ${fecha.toISOString().slice(0, 10)} con \`metricas-plan.mjs\` · sesiones: planificación ${p.sesiones}${compartida(p)}, ejecución ${e.sesiones}${compartida(e)} (cada plan cuenta sólo su tramo)`,
    `- Fases: ${r.fases.hechas} de ${r.fases.total} hechas${r.fases.agregadas.length ? ` (agregadas: ${r.fases.agregadas.join(', ')})` : ''} · rondas de corrección: ${r.rondas} · compactaciones: ${r.compactaciones}`,
    `- Contexto enviado / salida: planificación ${M(p.contexto)} / ${M(p.salida)} · ejecución ${M(e.contexto)} / ${M(e.salida)}`,
    `- Por rol (contexto, modelo): ${roles || 'sin sesiones encontradas'}`,
    `- Grafo: ${r.grafo} consultas (${r.affected} affected)`,
    '',
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const op = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
  const valores = new Set(['--dias', '--proyectos'].filter((n) => args.includes(n)).map((n) => args.indexOf(n) + 1));
  const plan = args.find((a, i) => !a.startsWith('--') && !valores.has(i));
  if (!plan || !existsSync(plan)) {
    console.error('Uso: node metricas-plan.mjs <ruta del plan> [--dias 30] [--proyectos <dir>]');
    process.exit(1);
  }
  if (args.includes('--tramos')) {
    const tarea = basename(plan, '.md');
    for (const s of sesionesDelPlan(tarea, op('--proyectos', join(homedir(), '.claude', 'projects')), Number(op('--dias', 30)))) {
      const cambios = [];
      etiquetar(lineas(s.archivo), cambios);
      console.log(`\n== ${s.id} (${basename(s.dir)})`);
      for (const c of cambios) console.log(`  ${String(c.hora).slice(0, 19)}  → ${c.plan}   [${c.origen}]`);
    }
    process.exit(0);
  }
  const r = medirPlan(resolve(plan), { dias: Number(op('--dias', 30)), proyectos: op('--proyectos', join(homedir(), '.claude', 'projects')) });
  process.stdout.write(bloqueMarkdown(r));
}
