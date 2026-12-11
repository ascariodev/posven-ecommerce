import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  MAX_STATE_BYTES,
  deliveryStateForSession,
  deliveryStateFromTranscript,
  renderDeliveryState,
} from '../lib/delivery-state.mjs';

const use = (name, file_path) =>
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input: { file_path } }] } });

const A = '/u/posven/.claude/docs/delivery/tarea-a/state.md';
const B = '/u/posven/.claude/docs/delivery/tarea-b/state.md';

test('gana el último state.md escrito, aunque después se lea otro', () => {
  const jsonl = [use('Read', B), use('Write', A), use('Edit', A), use('Read', B)].join('\n');
  assert.equal(deliveryStateFromTranscript(jsonl), A);
});

test('sin escrituras vale el último leído', () => {
  assert.equal(deliveryStateFromTranscript([use('Read', A), use('Read', B)].join('\n')), B);
});

test('ignora otros archivos de delivery, planes y líneas que no son JSON', () => {
  const jsonl = [
    '{roto state.md',
    use('Write', '/u/posven/.claude/docs/delivery/tarea-a/fase-3.md'),
    use('Write', '/u/posven/posveapi/docs/plans/state.md'),
    JSON.stringify({ type: 'user', message: { content: 'ver docs/delivery/x/state.md' } }),
  ].join('\n');
  assert.equal(deliveryStateFromTranscript(jsonl), null);
});

test('reconoce rutas de Windows', () => {
  const win = 'C:\\Users\\x\\posven\\.claude\\docs\\delivery\\tarea-a\\state.md';
  assert.equal(deliveryStateFromTranscript(use('Write', win)), win);
});

test('sólo actúa al compactar o retomar, con transcripción y state.md existentes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delivery-'));
  const state = join(dir, 'docs', 'delivery', 'tarea-a', 'state.md');
  mkdirSync(join(dir, 'docs', 'delivery', 'tarea-a'), { recursive: true });
  writeFileSync(state, '# Estado\n- hecho');
  const transcript = join(dir, 't.jsonl');
  writeFileSync(transcript, use('Write', state) + '\n');
  assert.equal(deliveryStateForSession({ source: 'compact', transcript_path: transcript }), state);
  assert.equal(deliveryStateForSession({ source: 'resume', transcript_path: transcript }), state);
  assert.equal(deliveryStateForSession({ source: 'startup', transcript_path: transcript }), null);
  assert.equal(deliveryStateForSession({ source: 'compact', transcript_path: join(dir, 'no.jsonl') }), null);
  writeFileSync(transcript, use('Write', join(dir, 'docs', 'delivery', 'borrada', 'state.md')) + '\n');
  assert.equal(deliveryStateForSession({ source: 'compact', transcript_path: transcript }), null);
});

test('reinyecta entero un estado corto y recorta uno largo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delivery-'));
  const corto = join(dir, 'corto.md');
  writeFileSync(corto, '# Estado\n- uno\n- dos\n');
  const out = renderDeliveryState(corto, 'corto.md');
  assert.match(out, /Tarea de esta sesión sin plan en curso: corto\.md/);
  assert.match(out, /- dos$/);
  const largo = join(dir, 'largo.md');
  writeFileSync(largo, Array.from({ length: 2000 }, (_, i) => `- línea ${i} ${'x'.repeat(20)}`).join('\n'));
  const cut = renderDeliveryState(largo, 'largo.md');
  assert.ok(Buffer.byteLength(cut) < MAX_STATE_BYTES);
  assert.match(cut, /recortado: lee el resto de largo\.md/);
  assert.doesNotMatch(cut, /línea 61 /);
});
