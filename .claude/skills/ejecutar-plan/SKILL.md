---
name: ejecutar-plan
description: Ejecuta un plan por fases aprobado de principio a fin sin parar, delegando cada fase a un subagente con contexto limpio, revisándola y haciendo commit por fase. Úsala cuando el usuario pida ejecutar, implementar o correr el plan completo o todas las fases.
argument-hint: <nombre-de-la-tarea>
model: sonnet
effort: medium
---

Ejecuta el plan `$ARGUMENTS` completo (`<repo>/docs/plans/$ARGUMENTS.md` o, en el
espacio de quien coordina, `posven/.claude/docs/plans/$ARGUMENTS.md`). Si no llegaron
argumentos, usa el plan activo (Estado "en curso"); si hay más de uno o ninguno, pregunta cuál.
Un plan `propuesto` que el usuario pide ejecutar pasa antes a `en curso` (regla `plan-composition`).

Eres **el coordinador**: analizas, despachas, revisas, registras y haces commit. **No escribes
el código** ni pegas diffs ni contenido de archivos en tu conversación. El implementador sólo
implementa: todo análisis que haga falta en la ejecución es tuyo o del revisor. La ejecución es
continua: las dudas y los arreglos que piden plan se resuelven según la regla `plan-composition`
("Dudas y planes nuevos durante la ejecución"), sin preguntar. Nunca `cd`: `git -C <árbol>` y
rutas absolutas.

## Antes de empezar
1. Lee del plan el Contexto mínimo, las Decisiones y los títulos (`grep -n '^##' <plan>`), no
   el plan entero: cada fase la lees en su brief (paso 1 del bucle). Y `docs/conventions/lessons.md`
   de cada repo que toca.
2. Por cada repo del plan, el árbol es su worktree de la tarea (si no existe, `crear` del script
   de `.claude/CLAUDE.comun.md` §2), nunca el checkout principal: `git -C <árbol> rev-parse
   --abbrev-ref HEAD` es la rama del plan y `git -C <árbol> status --short` está limpio. Si no
   cuadra, o si el plan de su "Depende de" no está `terminado`, pregunta: son las únicas otras
   preguntas permitidas.
3. Si hay fases de posveapi, comprueba tú si Docker está arriba (`docker compose -f
   "<padre>/.claude/entorno/docker-compose.yml" ps`) y, si no, levántalo (`up -d`): con el
   contenedor en marcha el hook de commit corre pint y las fases `[riesgo]` se pueden verificar
   (`.claude/CLAUDE.comun.md` §5). Sólo si no levanta pregunta esto: ¿autorizo `--no-verify` para
   los commits de este plan? Va a "Decisiones" y vale sólo para este plan.
4. Anuncia en 2–3 líneas cuántas fases pendientes hay y el orden.

## Bucle: por cada fase pendiente (`### [ ]`), en orden
1. **Preparar el brief:** `node ${CLAUDE_SKILL_DIR}/scripts/brief-fase.mjs <plan> <N>` escribe
   el brief de la fase en un archivo (Contexto mínimo, la fase, las Decisiones que la nombran y
   las generales) e imprime su ruta; léelo y comprueba que cumple el brief de la regla
   `plan-composition` contra lo que dejaron las fases anteriores (diff y "Decisiones"): un ancla
   que se movió, una firma que quedó distinta o un archivo que falta lo resuelves tú con el diff,
   el grafo (`<padre>/.graphify-workspace/`, no se actualiza entre fases; skill `discovery`) o un
   Grep dirigido, y lo escribes en su sección "Ajustes".
2. **Implementar:** despacha `implementador-fase` con repo, árbol, rama y **la ruta del brief**,
   nunca su texto pegado: lo pegado queda en tu contexto el resto de la sesión. Una ronda de
   corrección va igual: los pasos, al final del mismo archivo. Fase `[opus]`: `model: opus`; si
   no, `model: sonnet`, también en `[riesgo]` (regla `plan-composition`: `[riesgo]` endurece la
   revisión, no elige el implementador). Pasa siempre `model`. La
   fase `[pantalla]` no se despacha: la corres tú en el navegador con su escenario (regla
   `plan-cobertura`), anotas en "Notas" lo que viste y un fallo se corrige como un
   `CAMBIOS NECESARIOS` sobre la fase que lo causó.
   - `HECHO`: sigue al paso 3. Sus "Dudas resueltas" van a "Decisiones" o, las `[comportamiento]`,
     a `<tarea>.dudas.md` (regla `plan-composition`).
   - `BLOQUEADO`: analiza tú el motivo y vuelve a despachar con el brief corregido. Si lo que
     falta cambia el alcance, la parte nueva va a un plan `propuesto` y la fase sigue con lo
     suyo.
3. **Verificar:** corre la verificación proporcional del repo (`.claude/CLAUDE.comun.md` §5) con
   salida resumida. Un fallo que no causó el plan se anota en `<tarea>.dudas.md` y se sigue.
4. **Revisar:** despacha `revisor-fase` con la ruta del plan, la fase, el árbol y las "Dudas
   resueltas" del implementador, con `model: opus` sea cual sea el del implementador. Si la fase condensa
   documentación, despacha además `doc-verifier`.
   - `LISTO`: sigue al paso 5. Sus dudas van a "Decisiones" o, las `[comportamiento]`, a
     `<tarea>.dudas.md`.
   - `CAMBIOS NECESARIOS`: convierte cada problema en un paso concreto (archivo, ancla, qué
     cambiar) y despacha `implementador-fase` con eso. Hasta 2 rondas; una tercera, con opus.
     Una corrección de pocas líneas en un archivo la compruebas tú con `git -C <árbol> diff --
     <archivo>`; con varios archivos o un cambio de diseño, vuelve al revisor (mediciones `M-01`).
5. **Cerrar**, siguiendo `cerrar-fase` salvo la revisión: fase `[x]`, línea de Estado,
   "Decisiones" (incluidas las firmas distintas del plan), "Notas para la próxima sesión", lección
   si hubo retrabajo, y **un commit por fase** con el `Commit:` de la fase, archivos por ruta,
   sin atribución y sin push. Antes, las "Sugerencias menores" del revisor: sobre código del diff
   de la rama, a `## Pendientes del cierre` (regla `plan-composition`, «Residuo»); sobre código que
   el plan no tocó y que pasan el filtro, a `## Mejoras propuestas`, clasificadas con los criterios
   de `aplicar-mejoras`. No implementes ninguna aquí.
6. Informa en **una línea** (`Fase N/M lista: <nombre> (<sha7>)`) y sigue sin esperar.

## Cuándo parar (y sólo entonces)
- La acción siguiente es irreversible y el plan no la prevé: borrar datos, tocar producción,
  actualizar un snapshot fiscal, push o merge.
- Una fase `[riesgo]` cuya verificación no se pudo correr (`.claude/CLAUDE.comun.md` §5): queda
  sin commit.
- Una fase no pasa la revisión tras la ronda con opus y las siguientes dependen de ella. Si no
  dependen, revierte sus archivos (`git -C <árbol> checkout -- <rutas>` y borra los que creó),
  déjala `[ ]` con la nota en `<tarea>.dudas.md` y sigue.

Al parar: deja el plan y `<tarea>.dudas.md` al día, explica en máximo 5 líneas qué pasó y qué
necesitas, y espera. Cuando responda, retoma desde la fase pendiente.

**El tamaño no es motivo para parar.** Sin tope de fases por sesión: si el contexto se llena, se
compacta y sigue. Como cada fase cierra con el plan al día (fase `[x]`, Estado, "Notas para la
próxima sesión"), tras compactar retomas con lo que reinyecta el hook `plan-state` y el brief de
la fase pendiente. Al cerrar un tramo, una línea: `Tramo N listo: <objetivo> (suite en verde)`.

## Al terminar el plan
Si `## Pendientes del cierre` tiene ítems, antes agrega `### [ ] Fase R — Residuo del plan` (regla
`plan-composition`, «Residuo») con un paso concreto por ítem y córrela por el bucle; después borra
la sección. Luego:

1. **Revisión final de la rama:** despacha `revisor-rama` (`model: opus`) con la ruta del plan y,
   por repo, árbol, rama y base. Con `CAMBIOS NECESARIOS`, agrega `### [ ] Fase R<n> — Hallazgos
   de la revisión final` con un paso concreto por hallazgo, córrela por el bucle y vuelve a
   despacharlo; máximo 2 rondas, y si sigue con hallazgos, para («Cuándo parar»). Sus dudas siguen
   la regla `plan-composition`.
2. **Métricas:** `node ${CLAUDE_SKILL_DIR}/scripts/metricas-plan.mjs <plan>` y pega su bloque
   `## Métricas` al final del plan, antes de moverlo.
3. Cierre:
Estado `terminado` (o `terminado · pantalla pendiente`, regla `plan-cobertura`), plan y
`<tarea>.dudas.md` a `terminados/` de su carpeta, poda de lecciones
ya promovidas, commit, y resumen en máximo 8 líneas: fases, commits, decisiones relevantes,
lecciones nuevas y pasos de deploy en orden. Después presenta `<tarea>.dudas.md` (las
`[comportamiento]`, cada una con la opción tomada), las fases que se agregaron (`Nb`, residuo) y
los planes `propuesto` que se escribieron. Si hay mejoras pendientes, una
tabla corta (id, mejora, repo, complejidad, modelo) y que se aplican con `/aplicar-mejoras
<tarea>`. Cierra proponiendo en una línea, en este orden, el merge de cada repo con el script
(`merge`, `publicar` y `cerrar`, `.claude/CLAUDE.comun.md` §2) y actualizar el grafo de cada repo
tocado, y el cross-repo si el plan cruzó repos (skill `discovery`); nada de eso sin el sí, y el
merge, además, sólo tras el sí del usuario sobre las dudas `[comportamiento]`.
