// delivery-state.mjs: el `docs/delivery/<tarea>/state.md` en que trabajaba esta sesión.
// Sirve a plan-state tras compactar o retomar: mientras se planifica no hay plan «en curso», y el
// estado guardado en docs/delivery/ no volvía solo al contexto.
//
// La tarea sale de la transcripción propia (`transcript_path` del hook, que sigue entera tras
// compactar): el último state.md escrito por Write/Edit/MultiEdit, o, si nunca se escribió uno,
// el último leído con Read. Sólo se mira la cola de la transcripción.
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';

const TAIL_BYTES = 8 * 1024 * 1024;
export const MAX_STATE_BYTES = 16 * 1024;
const HEAD_LINES = 60;
const STATE = /[\\/]docs[\\/]delivery[\\/][^\\/]+[\\/]state\.md$/;
const WRITES = new Set(['Write', 'Edit', 'MultiEdit']);

function tail(file, bytes = TAIL_BYTES) {
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    const text = buffer.toString('utf8');
    // Si se cortó a mitad de línea, la primera no es JSON.
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  } finally {
    closeSync(fd);
  }
}

/** Ruta del state.md de la sesión según el texto JSONL de su transcripción, o null. */
export function deliveryStateFromTranscript(jsonl) {
  let written = null;
  let read = null;
  for (const line of jsonl.split('\n')) {
    if (!line.includes('state.md')) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const content = entry?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type !== 'tool_use') continue;
      const path = String(block.input?.file_path ?? '');
      if (!STATE.test(path)) continue;
      if (WRITES.has(block.name)) written = path;
      else if (block.name === 'Read') read = path;
    }
  }
  return written ?? read;
}

/** Texto a reinyectar para un state.md; completo hasta MAX_STATE_BYTES, si no su cabeza. */
export function renderDeliveryState(path, shown = path) {
  const text = readFileSync(path, 'utf8').trimEnd();
  const out = [`[plan-state] Tarea de esta sesión sin plan en curso: ${shown}. Retoma desde aquí; no repitas lo que ya dice.`];
  if (Buffer.byteLength(text) <= MAX_STATE_BYTES) {
    out.push(text);
  } else {
    out.push(...text.split('\n').slice(0, HEAD_LINES));
    out.push(`[plan-state] (recortado: lee el resto de ${shown} por rangos antes de seguir)`);
  }
  return out.join('\n');
}

/** Desde la carga del hook SessionStart: el texto a reinyectar, o null. */
export function deliveryStateForSession(payload) {
  const { source, transcript_path: transcript } = payload ?? {};
  if (!['compact', 'resume'].includes(source) || !transcript || !existsSync(transcript)) return null;
  const path = deliveryStateFromTranscript(tail(transcript));
  return path && existsSync(path) ? path : null;
}
