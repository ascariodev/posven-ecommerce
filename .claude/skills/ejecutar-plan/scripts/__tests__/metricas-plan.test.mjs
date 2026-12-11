// Uso: node --test skills/ejecutar-plan/scripts/__tests__/metricas-plan.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { bloqueMarkdown, medirPlan, medirTranscripcion } from '../metricas-plan.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'metricas-plan.mjs');
const raiz = mkdtempSync(join(tmpdir(), 'met-'));
after(() => rmSync(raiz, { recursive: true, force: true }));

const TAREA = '2026-12-10-tienda';
const proyectos = join(raiz, 'projects');
const dir = join(proyectos, '-Users-x-Development-work-posven');
mkdirSync(dir, { recursive: true });

let n = 0;
const asis = (model, uso, contenido = []) => ({
  type: 'assistant',
  message: { id: `m${++n}`, model, usage: uso, content: contenido },
});
const uso = (ctx, out = 100) => ({ input_tokens: 0, cache_read_input_tokens: ctx, cache_creation_input_tokens: 0, output_tokens: out });
const despacho = (tipo, prompt) => ({ type: 'tool_use', id: `t${++n}`, name: 'Agent', input: { subagent_type: tipo, prompt } });
const bash = (command) => ({ type: 'tool_use', id: `t${++n}`, name: 'Bash', input: { command } });
const escribir = (p, filas) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, `${filas.map((f) => JSON.stringify(f)).join('\n')}\n`);
};
const pedido = (t) => ({ type: 'user', message: { content: t } });
const LARGO = ' '.repeat(0) + 'x'.repeat(60);

// Planificación: un Explore.
escribir(join(dir, 'plan.jsonl'), [
  pedido(`/planificar ${TAREA}`),
  asis('claude-opus-5-5', uso(100_000), [despacho('Explore', `Explora el checkout ${LARGO}`)]),
]);
escribir(join(dir, 'plan', 'subagents', 'agent-e.jsonl'), [pedido(`Explora el checkout ${LARGO}`), asis('claude-sonnet-5-5', uso(40_000))]);

// Ejecución: 3 implementadores para 2 fases (1 ronda), un revisor, una compactación, el grafo.
const msg = asis('claude-sonnet-5-5', uso(200_000), [
  despacho('implementador-fase', `Fase 1 ${LARGO}`),
  despacho('implementador-fase', `Fase 1 ronda ${LARGO}`),
  despacho('implementador-fase', `Fase 2 ${LARGO}`),
  despacho('revisor-fase', `Revisa la fase 1 ${LARGO}`),
]);
escribir(join(dir, 'ejec.jsonl'), [
  pedido(`/ejecutar-plan ${TAREA}`),
  msg,
  msg, // la misma llamada repetida en la transcripción no se cuenta dos veces
  { type: 'system', subtype: 'compact_boundary' },
  asis('claude-sonnet-5-5', uso(50_000), [bash('graphify affected "Foo" --graph /g && graphify explain "Bar" --graph /g')]),
]);
escribir(join(dir, 'ejec', 'subagents', 'agent-i.jsonl'), [pedido(`Fase 1 ${LARGO}`), asis('claude-sonnet-5-5', uso(30_000))]);
escribir(join(dir, 'ejec', 'subagents', 'agent-r.jsonl'), [pedido(`Revisa la fase 1 ${LARGO}`), asis('claude-opus-5-5', uso(60_000))]);

// Una sesión de otro plan no cuenta.
escribir(join(dir, 'otro.jsonl'), [pedido('/ejecutar-plan otro-plan'), asis('claude-opus-5-5', uso(999_000))]);

const plan = join(raiz, `${TAREA}.md`);
writeFileSync(
  plan,
  `# Plan\n\n## Fases\n### [x] Fase 1 — A\n### [x] Fase 2 — B\n### [x] Fase 2b — Pieza\n### [ ] Fase 3 — C [pantalla]\n### [x] Fase R — Residuo del plan\n`,
);

describe('medirTranscripcion', () => {
  it('cuenta cada llamada una vez y suma contexto, salida, compactaciones y grafo', () => {
    const m = medirTranscripcion(join(dir, 'ejec.jsonl'));
    assert.equal(m.llamadas, 2);
    assert.equal(m.contexto, 250_000);
    assert.equal(m.compactaciones, 1);
    assert.equal(m.grafo, 2);
    assert.equal(m.affected, 1);
    assert.equal(m.despachos.length, 4);
  });
});

describe('medirPlan', () => {
  const r = medirPlan(plan, { proyectos, dias: 30 });

  it('separa planificación de ejecución y deja fuera otros planes', () => {
    assert.equal(r.etapas.planificación.sesiones, 1);
    assert.equal(r.etapas.ejecución.sesiones, 1);
    assert.equal(r.etapas.planificación.contexto, 140_000);
    assert.equal(r.etapas.ejecución.contexto, 340_000);
  });

  it('atribuye cada subagente a su rol y cuenta modelos', () => {
    assert.equal(r.roles['implementador-fase'].contexto, 30_000);
    assert.deepEqual(r.roles['revisor-fase'].modelos, { opus: 1 });
    assert.equal(r.roles.Explore.contexto, 40_000);
    assert.equal(r.roles.coordinador.llamadas, 2);
  });

  it('fases hechas, agregadas y rondas de corrección', () => {
    assert.deepEqual(r.fases, { hechas: 4, total: 5, agregadas: ['2b', 'R'] });
    assert.equal(r.rondas, 0); // 3 implementadores para 4 fases despachables
    assert.equal(r.compactaciones, 1);
  });

  it('arma el bloque de Markdown', () => {
    const b = bloqueMarkdown(r, new Date('2026-12-10T12:00:00Z'));
    assert.match(b, /^## Métricas/);
    assert.match(b, /sesiones: planificación 1, ejecución 1/);
    assert.match(b, /agregadas: 2b, R/);
    assert.match(b, /planificación 0\.1M \/ 0\.0M · ejecución 0\.3M/);
    assert.match(b, /revisor-fase 0\.1M \(opus 100 %\)/);
    assert.match(b, /Grafo: 2 consultas \(1 affected\)/);
  });
});

describe('línea de comandos', () => {
  it('imprime el bloque; sin plan, sale 1', () => {
    const ok = spawnSync(process.execPath, [SCRIPT, plan, '--proyectos', proyectos], { encoding: 'utf8' });
    assert.equal(ok.status, 0);
    assert.match(ok.stdout, /## Métricas/);
    assert.equal(spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).status, 1);
  });
});

describe('sesión que ejecuta varios planes seguidos', () => {
  const proy2 = join(raiz, 'projects2');
  const d2 = join(proy2, '-Users-x-Development-work-posven');
  const B1 = '2026-12-10-tienda-b1';
  const B2 = '2026-12-10-tienda-b2';
  const ts = (m) => `2026-12-10T22:${String(m).padStart(2, '0')}:00.000Z`;
  const con = (e, m) => ({ ...e, timestamp: ts(m) });
  escribir(join(d2, 'ejec.jsonl'), [
    con(pedido(`/ejecutar-plan ${B1}`), 0),
    con(asis('claude-sonnet-5-5', uso(100_000), [despacho('implementador-fase', `Fase 1 ${LARGO}`)]), 1),
    con({ type: 'system', subtype: 'compact_boundary' }, 2),
    // el resumen de la compactación nombra los dos planes y no cambia el tramo
    con({ type: 'user', isCompactSummary: true, message: { content: `seguimos ${B1}, luego ${B2}` } }, 3),
    con(asis('claude-sonnet-5-5', uso(10_000)), 4),
    con(pedido(`ahora /ejecutar-plan ${B2}`), 10),
    con(asis('claude-sonnet-5-5', uso(300_000), [despacho('implementador-fase', `Fase 1 de B2 ${LARGO}`), bash(`git -C /w add docs/plans/${B2}.md`)]), 11),
    con(asis('claude-sonnet-5-5', uso(1_000), [bash('graphify affected "X" --graph /g')]), 12),
  ]);
  // sin nombre en el pedido: va por la hora; con nombre: por el nombre
  escribir(join(d2, 'ejec', 'subagents', 'agent-1.jsonl'), [con(pedido(`Fase 1 ${LARGO}`), 1), asis('claude-sonnet-5-5', uso(20_000))]);
  escribir(join(d2, 'ejec', 'subagents', 'agent-2.jsonl'), [con(pedido(`Fase 1 de B2 ${LARGO}`), 11), asis('claude-sonnet-5-5', uso(70_000))]);
  escribir(join(d2, 'ejec', 'subagents', 'agent-3.jsonl'), [con(pedido(`Revisa docs/plans/${B1}.md ${LARGO}`), 12), asis('claude-opus-5-5', uso(5_000))]);
  const planB = (n, nombre) => {
    const p = join(raiz, `${nombre}.md`);
    writeFileSync(p, `# Plan\n\n## Fases\n### [x] Fase 1 — A\n`);
    return medirPlan(p, { proyectos: proy2, dias: 30 });
  };
  const r1 = planB(1, B1);
  const r2 = planB(2, B2);

  it('cada plan cuenta sólo su tramo de la sesión principal', () => {
    assert.equal(r1.roles.coordinador.contexto, 110_000);
    assert.equal(r2.roles.coordinador.contexto, 301_000);
    assert.equal(r1.compactaciones, 1);
    assert.equal(r2.compactaciones, 0);
    assert.equal(r1.grafo, 0);
    assert.equal(r2.grafo, 1);
  });

  it('reparte los subagentes por nombre o por hora', () => {
    assert.equal(r1.roles['implementador-fase'].contexto, 20_000);
    assert.equal(r2.roles['implementador-fase'].contexto, 70_000);
    assert.equal(r1.roles.subagente.contexto, 5_000); // nombra B1 aunque arrancó en el tramo de B2
    assert.equal(r2.roles.subagente, undefined);
  });

  it('marca la sesión como compartida', () => {
    assert.equal(r1.etapas.ejecución.sesiones, 1);
    assert.match(bloqueMarkdown(r1), /ejecución 1 \(compartida con tienda-b2\)/);
    assert.match(bloqueMarkdown(r2), /ejecución 1 \(compartida con tienda-b1\)/);
  });
});

describe('subagente que nombra varios planes', () => {
  const proy3 = join(raiz, 'projects3');
  const d3 = join(proy3, '-Users-x-Development-work-posven');
  const [A, B] = ['2026-12-10-p-a', '2026-12-10-p-b'];
  const con = (e, m) => ({ ...e, timestamp: `2026-12-10T20:0${m}:00.000Z` });
  escribir(join(d3, 'plan.jsonl'), [
    con(pedido(`/planificar ${A} y ${B}`), 0),
    con(asis('claude-opus-5-5', uso(10_000), [despacho('revisor-plan', `Revisa docs/plans/${A}.md y docs/plans/${B}.md ${LARGO}`)]), 1),
  ]);
  escribir(join(d3, 'plan', 'subagents', 'agent-r.jsonl'), [con(pedido(`Revisa docs/plans/${A}.md y docs/plans/${B}.md ${LARGO}`), 2), asis('claude-opus-5-5', uso(50_000))]);
  const medir = (nombre) => {
    const p = join(raiz, `${nombre}.md`);
    writeFileSync(p, `# Plan\n\n## Fases\n### [ ] Fase 1 — A\n`);
    return medirPlan(p, { proyectos: proy3, dias: 30 });
  };
  it('cuenta en un solo plan y conserva su rol', () => {
    assert.equal(medir(A).roles['revisor-plan'].contexto, 50_000);
    assert.equal(medir(B).roles['revisor-plan'], undefined);
  });
});

describe('qué cambia de plan', () => {
  const proy4 = join(raiz, 'projects4');
  const d4 = join(proy4, '-Users-x-Development-work-posven');
  const [A, B] = ['2026-12-10-q-a', '2026-12-10-q-b'];
  const con = (e, m) => ({ ...e, timestamp: `2026-12-10T21:0${m}:00.000Z` });
  escribir(join(d4, 's.jsonl'), [
    con(pedido(`/ejecutar-plan ${A}`), 0),
    // consultar otro plan o una spec con fecha no cambia el tramo
    con(asis('claude-sonnet-5-5', uso(1_000), [bash(`grep -n "P" docs/plans/terminados/${B}.md`)]), 1),
    con(asis('claude-sonnet-5-5', uso(2_000), [bash('grep -n 422 docs/specs/2026-12-09-q-saas-design.md')]), 2),
    con(asis('claude-sonnet-5-5', uso(4_000), [{ type: 'tool_use', id: 'rd', name: 'Read', input: { file_path: `/w/docs/plans/${B}.md` } }]), 3),
    // escribir en el otro plan sí
    con(asis('claude-sonnet-5-5', uso(8_000), [bash(`cat >> docs/plans/${B}.dudas.md <<'EOF2'\nx\nEOF2`)]), 4),
  ]);
  const medir = (nombre) => {
    const p = join(raiz, `${nombre}.md`);
    writeFileSync(p, `# Plan\n\n## Fases\n### [ ] Fase 1 — A\n`);
    return medirPlan(p, { proyectos: proy4, dias: 30 });
  };
  it('las consultas no cambian el tramo; escribir sí', () => {
    assert.equal(medir(A).roles.planificador.contexto, 7_000);
    assert.equal(medir(B).roles.planificador.contexto, 8_000);
  });
});
