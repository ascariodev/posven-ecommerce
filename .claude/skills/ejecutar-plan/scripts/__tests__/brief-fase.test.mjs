// Uso: node --test skills/ejecutar-plan/scripts/__tests__/brief-fase.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { armarBrief, escribirBrief, padreDe } from '../brief-fase.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'brief-fase.mjs');

const PLAN = `# Plan: tienda (pedido y pago)

**Estado:** en curso · Fase actual: 3

## Contexto mínimo
- Repo: posveapi.
- Restricciones: company_id siempre.

## Fases

## Tramo 1 — Carrito
### [x] Fase 1 — Esquema
- **Repo:** posveapi
- **Pasos:** crear tablas.

### [x] Fase 2 — Carrito
- **Pasos:** endpoints.

## Tramo 2 — Pago
### [ ] Fase 3 — Comprobante [riesgo]
- **Repo:** posveapi
- **Archivos:** \`app/Foo.php\`
- **Pasos:**
  1. Paso uno.
  2. Paso dos.
- **Terminado cuando:** phpunit verde.

### [ ] Fase 13 — Otra
- **Pasos:** nada.

## Decisiones
- 2026-12-10 — General: los montos van en céntimos.
- 2026-12-10 — Fase 3: el comprobante pesa hasta 5 MB,
  con MIME real.
- 2026-12-10 — Fase 2: carrito expira en 24 h.
- 2026-12-10 — F13: aparte.

## Notas para la próxima sesión
- nada
`;

const tmp = mkdtempSync(join(tmpdir(), 'brief-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

describe('armarBrief', () => {
  const b = armarBrief(PLAN, 3, '/p/plan.md');

  it('trae el contexto mínimo, el tramo y la fase entera, sin la siguiente', () => {
    assert.match(b, /## Contexto mínimo\n- Repo: posveapi\.\n- Restricciones: company_id siempre\./);
    assert.match(b, /Tramo: Tramo 2 — Pago/);
    assert.match(b, /### \[ \] Fase 3 — Comprobante \[riesgo\][\s\S]*2\. Paso dos\.[\s\S]*phpunit verde\./);
    assert.doesNotMatch(b, /Fase 13|Fase 2 — Carrito|Notas para la próxima/);
  });

  it('trae las decisiones de la fase (con su continuación) y las generales, no las de otras fases', () => {
    assert.match(b, /General: los montos van en céntimos/);
    assert.match(b, /Fase 3: el comprobante pesa hasta 5 MB,\n  con MIME real\./);
    assert.doesNotMatch(b, /24 h|F13: aparte/);
  });

  it('deja la sección Ajustes para quien coordina y cita el plan', () => {
    assert.match(b, /## Ajustes\n\n\(ninguno\)/);
    assert.match(b, /Plan: `\/p\/plan\.md`/);
  });

  it('Fase 1 no confunde con Fase 13 y una fase inexistente da null', () => {
    assert.match(armarBrief(PLAN, 13), /Fase 13 — Otra/);
    assert.match(armarBrief(PLAN, 13), /F13: aparte/);
    assert.equal(armarBrief(PLAN, 9), null);
  });

  it('acepta una fase insertada (3b) y el residuo (R) sin confundirlas con la 3', () => {
    const plan = PLAN.replace('### [ ] Fase 13', '### [ ] Fase 3b — Pieza que faltaba\n- **Pasos:** b.\n\n### [ ] Fase R — Residuo del plan\n- **Pasos:** r.\n\n### [ ] Fase 13');
    assert.match(armarBrief(plan, '3b'), /Fase 3b — Pieza que faltaba/);
    assert.match(armarBrief(plan, 'R'), /Fase R — Residuo del plan/);
    assert.doesNotMatch(armarBrief(plan, 3), /Pieza que faltaba|Residuo del plan/);
  });

  it('sin tramos no inventa uno', () => {
    assert.doesNotMatch(armarBrief(PLAN.replace(/## Tramo .*\n/g, ''), 3), /Tramo:/);
  });
});

describe('escribirBrief', () => {
  it('escribe en <padre>/.claude/docs/delivery/<tarea>/fase-N.md', () => {
    const padre = join(tmp, 'posven');
    mkdirSync(join(padre, '.claude', 'sync'), { recursive: true });
    writeFileSync(join(padre, '.claude', 'sync', 'manifest.json'), '{}');
    const dir = join(padre, '.worktrees', 'posveapi', 'tienda', 'docs', 'plans');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '2026-12-10-tienda.md'), PLAN);
    assert.equal(padreDe(join(dir, '2026-12-10-tienda.md')), padre);
    const salida = escribirBrief(join(dir, '2026-12-10-tienda.md'), 3);
    assert.equal(salida, join(padre, '.claude', 'docs', 'delivery', '2026-12-10-tienda', 'fase-3.md'));
    assert.match(readFileSync(salida, 'utf8'), /Fase 3 — Comprobante/);
  });

  it('por línea de comandos imprime la ruta, y sale 1 sin la fase', () => {
    const plan = join(tmp, 'suelto.md');
    writeFileSync(plan, PLAN);
    const ok = spawnSync(process.execPath, [SCRIPT, plan, '3'], { encoding: 'utf8' });
    assert.equal(ok.status, 0);
    assert.match(ok.stdout.trim(), /posven-briefs\/suelto\/fase-3\.md$/);
    const mal = spawnSync(process.execPath, [SCRIPT, plan, '9'], { encoding: 'utf8' });
    assert.equal(mal.status, 1);
    assert.match(mal.stderr, /no tiene «### \[ \] Fase 9»/);
  });
});
