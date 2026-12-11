#!/usr/bin/env node
// Hook PreToolUse sobre Bash y PowerShell: pide confirmación sólo cuando un comando de base de
// datos (psql, sqlite3, artisan tinker o artisan db*) puede escribir o borrar; las lecturas siguen
// las reglas allow normales. Reemplaza a las reglas "ask" que preguntaban también por cada SELECT.
// Busca las palabras de escritura en el comando entero y no sólo en el segmento de psql, porque un
// heredoc deja el SQL en otras líneas: un falso positivo sólo cuesta una pregunta.
// Un SQL que llega desde archivo (-f, \i, <, .read) no se puede leer aquí y siempre pregunta.
// Excepción: el cuerpo de un heredoc que sólo se escribe en un archivo o lo procesa un intérprete
// (`cat > nota.md <<EOF`, `python3 - <<EOF` que edita un plan) es texto, no un comando: se ignora,
// salvo que el intérprete lance procesos (subprocess, os.system, child_process…). El de psql, sh,
// bash, docker, ssh o php se sigue leyendo entero.
// Nunca bloquea: pregunta o calla. Cualquier fallo propio sale con 0 y sin salida.
//
// Uso: node .claude/hooks/db-write-guard.mjs < carga.json
//      node .claude/hooks/db-write-guard.mjs --self-test

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { readStdin } from './hook-stdin.mjs';

const SELF = fileURLToPath(import.meta.url);

const DB_COMMAND = /\b(?:psql|sqlite3)\b|\bartisan\s+(?:tinker|db\b|db:|migrate:(?:fresh|reset|rollback|refresh)\b)/i;
const ALWAYS_ASK = [
  [/\bartisan\s+(?:db:wipe|db:seed|migrate:(?:fresh|reset|rollback|refresh))\b/i, 'borra o reescribe datos'],
  [/\bartisan\s+db(?:\s|$)/i, 'abre una consola SQL interactiva'],
  [/\bartisan\s+tinker\b(?![^|;&]*(?:--execute|\s-e\b))/i, 'abre tinker interactivo'],
  [/\bpsql\b[^|;&]*\s(?:-f|--file)\b|\\i\b|\\copy\b|\bsqlite3\b[^|;&]*\.(?:read|import|restore)\b/i, 'ejecuta SQL desde archivo'],
];
const FILE_REDIRECT = /\b(?:psql|sqlite3)\b[^|;&]*\s<\s*[^<]/i;
const QUOTED = /"(?:\\.|[^"\\])*"|'[^']*'/g;
const SQL_WRITE = /\b(?:insert|update|delete|drop|truncate|alter|create|grant|revoke|copy|merge|call|vacuum|reindex|cluster|refresh|into|upsert)\b|\bcomment\s+on\b|\bdo\s+\$/i;
const PHP_WRITE = /->\s*(?:save|forceDelete|increment|decrement|attach|detach|sync|syncWithoutDetaching|push|restore|updateOrCreate|firstOrCreate|updateQuietly|saveQuietly|fill|forceFill|forceCreate|destroy|touch|saveMany|createMany|updateExistingPivot|toggle|associate|dissociate)\s*\(|::\s*(?:destroy|forceCreate)\s*\(|\b(?:DB::(?:statement|unprepared)|Artisan::call|Schema::|dispatch(?:Sync)?)\b/i;

const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/;
// Comandos cuyo heredoc es texto: se escribe en un archivo o lo procesa un intérprete.
const INERT_OPENER = /^\s*(?:[A-Za-z_]\w*=\S*\s+)*(?:cat|tee|python3?|node|ruby|perl|git|sed|awk|wc|grep)\b/;
const RUNS_PROCESSES = /\bsubprocess\b|\bos\.(?:system|popen|exec\w*)\b|child_process|\bexecSync\b|\bspawn(?:Sync)?\b|\bsystem\s*\(|\bexec\s*\(|\bqx\b|%x\{/;
const EXECUTES = /\b(?:psql|sqlite3|bash|sh|zsh|dash|eval|ssh|docker|kubectl|xargs|php|artisan)\b/;

// El comando sin los cuerpos de heredoc que son texto.
export function withoutInertHeredocs(command) {
  const lines = command.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const m = HEREDOC.exec(lines[i]);
    if (!m) continue;
    const dashed = /<<-/.test(lines[i]);
    let end = i + 1;
    while (end < lines.length && (dashed ? lines[end].trim() : lines[end]) !== m[2]) end++;
    const body = lines.slice(i + 1, end).join('\n');
    const opener = lines[i].slice(0, m.index);
    const inert = INERT_OPENER.test(opener) && !EXECUTES.test(lines[i]) && !RUNS_PROCESSES.test(body);
    if (inert) {
      if (end < lines.length) out.push(lines[end]);
      i = end;
    }
  }
  return out.join('\n');
}

export function reasonToAsk(raw) {
  if (typeof raw !== 'string') return null;
  const command = withoutInertHeredocs(raw);
  if (!DB_COMMAND.test(command)) return null;
  for (const [pattern, reason] of ALWAYS_ASK) if (pattern.test(command)) return reason;
  if (FILE_REDIRECT.test(command.replace(QUOTED, '""'))) return 'ejecuta SQL desde archivo';
  if (SQL_WRITE.test(command) || PHP_WRITE.test(command)) return 'puede escribir o borrar datos';
  return null;
}

function selfTest() {
  const failures = [];
  const check = (title, ok) => {
    console.log(`self-test: ${ok ? 'ok   ' : 'FALLA'} ${title}`);
    if (!ok) failures.push(title);
  };
  const compose = 'docker compose -f "C:/x/docker-compose.yml" exec -T postgres psql -U postgres -d posshop_dev';
  check('SELECT no pregunta', reasonToAsk(`${compose} -c "select id, updated_at from users limit 5;"`) === null);
  check('varios -c de lectura no preguntan', reasonToAsk(`${compose} -At -c "select 1" -c "select count(*) from created_items"`) === null);
  check('DELETE pregunta', reasonToAsk(`${compose} -c "DELETE FROM users WHERE id=1"`) !== null);
  check('update en minúsculas pregunta', reasonToAsk(`docker exec posveapi_postgres psql -c "update products set x=1"`) !== null);
  check('heredoc con INSERT pregunta', reasonToAsk(`${compose} <<'SQL'\nINSERT INTO t VALUES (1);\nSQL`) !== null);
  check('psql -f pregunta', reasonToAsk(`${compose} -f /tmp/x.sql`) !== null);
  check('redirección < pregunta', reasonToAsk(`${compose} < dump.sql`) !== null);
  check('un < entre comillas no es redirección', reasonToAsk(`${compose} -c "select id from users where id < 10"`) === null);
  check('SELECT INTO pregunta', reasonToAsk(`${compose} -c "select * into copia from users"`) !== null);
  check('tinker de lectura no pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="dump(App\\Models\\User::count());"`) === null);
  check('tinker con ->save() pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="$u=User::find(1); $u->name='x'; $u->save();"`) !== null);
  check('tinker con ::create( pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="Tpv::create([])"`) !== null);
  check('tinker con ::destroy( pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="App\\Models\\User::destroy(5);"`) !== null);
  check('tinker con ->touch() pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="App\\Models\\Tpv::find(1)->touch();"`) !== null);
  check('tinker con ->saveMany( pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="$o->lines()->saveMany($l);"`) !== null);
  check('tinker con ->createMany( pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="$o->lines()->createMany([[]]);"`) !== null);
  check('tinker con ->forceFill( pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="$u->forceFill(['x'=>1]);"`) !== null);
  check('tinker con ->pluck( no pregunta', reasonToAsk(`docker compose exec app php artisan tinker --execute="dump(App\\Models\\Tpv::query()->limit(5)->pluck('id'));"`) === null);
  check('tinker interactivo pregunta', reasonToAsk('docker compose exec app php artisan tinker') !== null);
  check('db:show no pregunta', reasonToAsk('docker compose exec app php artisan db:show') === null);
  check('db:wipe pregunta', reasonToAsk('docker compose exec app php artisan db:wipe --force') !== null);
  check('migrate:fresh pregunta', reasonToAsk('docker compose exec app php artisan migrate:fresh') !== null);
  check('migrate a secas no es de este hook', reasonToAsk('docker compose exec app php artisan migrate --force') === null);
  check('un grep sin base de datos calla', reasonToAsk('grep -rn "delete" app/') === null);
  check('sqlite3 .import pregunta', reasonToAsk('sqlite3 a.db ".import x.csv t"') !== null);
  check('python que edita un plan con «artisan db:seed» en el texto calla', reasonToAsk(`F=plan.md; python3 - "$F" <<'EOF'\nimport sys\ns=s.replace("x","deploy con \`php artisan db:seed --class=S\`")\nEOF\ngit -C /w add plan.md`) === null);
  check('cat > nota con db:wipe en el texto calla', reasonToAsk(`cat > nota.md <<'EOF'\nantes: php artisan db:wipe\nEOF`) === null);
  check('bash con heredoc que corre db:seed pregunta', reasonToAsk(`bash <<'EOF'\nphp artisan db:seed\nEOF`) !== null);
  check('perl con qx de db:wipe pregunta', reasonToAsk(`perl <<'EOF'\nqx(php artisan db:wipe);\nEOF`) !== null);
  check('python que lanza db:wipe pregunta', reasonToAsk(`python3 - <<'EOF'\nimport subprocess\nsubprocess.run("php artisan db:wipe", shell=True)\nEOF`) !== null);
  check('cat | psql con DELETE pregunta', reasonToAsk(`cat <<'SQL' | docker exec -i pg psql -U postgres\nDELETE FROM t;\nSQL`) !== null);
  check('heredoc de texto y luego db:seed real pregunta', reasonToAsk(`cat > n.md <<'EOF'\nhola\nEOF\ndocker compose exec app php artisan db:seed`) !== null);
  console.log(`self-test: ${failures.length} fallas.`);
  process.exit(failures.length ? 1 : 0);
}

const isEntryPoint = process.argv[1] !== undefined && realpathSync.native(process.argv[1]) === realpathSync.native(SELF);
if (isEntryPoint) {
  if (process.argv.includes('--self-test')) selfTest();
  else {
    try {
      const payload = JSON.parse((await readStdin()) || '{}');
      const reason = reasonToAsk(payload?.tool_input?.command);
      if (reason) {
        process.stdout.write(`${JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'ask',
            permissionDecisionReason: `Comando de base de datos que ${reason}.`,
          },
        })}\n`);
      }
    } catch {
      // Un hook roto nunca interfiere con la herramienta.
    }
    process.exitCode = 0;
  }
}
