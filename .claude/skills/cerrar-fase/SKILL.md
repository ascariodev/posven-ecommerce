---
name: cerrar-fase
description: Revisa y cierra la fase actual de un plan, guarda el estado y hace commit. Solo se invoca manualmente con /cerrar-fase.
argument-hint: <nombre-de-la-tarea>
model: sonnet
effort: low
disable-model-invocation: true
---

Cierra la fase actual del plan `$ARGUMENTS` (si no llegaron argumentos, el plan con el que se
trabajó en esta sesión). Es el flujo manual, con el usuario presente: aquí sí se espera su
decisión ante un fallo o una revisión con cambios. Nunca `cd`: `git -C <árbol>` y rutas
absolutas.

1. Descubrimiento hecho: el grafo se consultó antes de tocar y `graphify affected`, cruzado con
   el diff del plan, corrió antes de cambiar o quitar algo exportado o un campo de contrato
   (skill `discovery`). Si no se pudo, se dice en el cierre. El grafo no se actualiza entre fases:
   si era la última, propón actualizar el de cada repo tocado y el cross-repo si cruzó repos; no
   lo hagas solo.
2. Corre la verificación proporcional del repo (`.claude/CLAUDE.comun.md` §5) con salida resumida:
   posvenapp tsc y jest del área, más los dorados si fue fiscal; posveapi phpunit en Docker o "no
   verificado localmente" (nunca en una fase `[riesgo]`); posven-ecommerce lo que dice su CLAUDE.md. Si algo falla, avísame antes
   de seguir.
3. Despacha `revisor-fase` con la ruta del plan, la fase y el árbol. Si devuelve CAMBIOS
   NECESARIOS, muéstrame los problemas y espera mi decisión. Sus dudas van a "Decisiones" o, las
   `[comportamiento]`, a `<tarea>.dudas.md` (regla `plan-composition`).
4. En el plan:
   - Marca la fase `[x]` y actualiza "Fase actual" en la línea de Estado.
   - Agrega a "Decisiones" lo decidido en esta sesión que afecte fases futuras.
   - Reescribe "Notas para la próxima sesión": dónde quedamos, qué falta, trampas encontradas.
   - Si apareció trabajo nuevo que es parte del objetivo, agrégalo como fase nueva o dentro de
     una existente.
   - Las sugerencias del revisor y los pendientes que no se aplicaron: sobre código del diff de
     la rama, a `## Pendientes del cierre` (regla `plan-composition`, «Residuo»); sobre código que
     el plan no tocó y que pasan el filtro, a `## Mejoras propuestas` como `- [ ] M-<n>`,
     clasificadas con los criterios de la skill `aplicar-mejoras`. No las implementes.
   - Si era la última fase y `## Pendientes del cierre` tiene ítems, no cierres el plan todavía:
     agrega `### [ ] Fase R — Residuo del plan` con un paso concreto por ítem y sigue como en una
     fase intermedia.
   - Si era la última fase y no queda residuo: despacha `revisor-rama` (`model: opus`) con la ruta
     del plan y, por repo, árbol, rama y base. Con `CAMBIOS NECESARIOS`, muéstrame los hallazgos,
     agrégalos como `### [ ] Fase R<n>` con un paso concreto por hallazgo y no cierres el plan
     todavía. Con `LISTO`, `node ${CLAUDE_SKILL_DIR}/../ejecutar-plan/scripts/metricas-plan.mjs
     <plan>` y pega su bloque `## Métricas` al final del plan.
   - Si era la última fase y `revisor-rama` dio `LISTO`: Estado `terminado` (o `terminado · pantalla pendiente`, regla
     `plan-cobertura`) y mueve el plan y su `<tarea>.dudas.md` a
     `terminados/` de su carpeta (créala si no existe). Poda de `lessons.md` las lecciones ya
     promovidas, según la regla `lessons-authoring`.
5. Si hubo un error que costó retrabajo, agrega una lección a `docs/conventions/lessons.md` del
   repo (formato en la regla `lessons-authoring`). Si algo aprendido aplica a todo el proyecto,
   propón en una línea llevarlo a un CLAUDE.md o a una rule.
6. Pasos de deploy que aplican (migración de posveapi, `*MenuSeeder`, `queue:restart`, orden
   backend antes que TPV): nómbralos en el cierre.
7. Commit en el repo de la fase: archivos por ruta, con el plan y `<tarea>.dudas.md`
   (`git -C <árbol> add <rutas>`, nunca `-A`), el mensaje `Commit:` de la fase, sin atribución.
   En posveapi el hook corre pint en el contenedor: `--no-verify` solo sin Docker y si lo
   autoricé en esta sesión. Sin push.
8. Termina con: "Listo. Haz /clear y luego /siguiente-fase $ARGUMENTS" (o "Plan terminado" si era
   la última fase, más las dudas `[comportamiento]` de `<tarea>.dudas.md` con la opción tomada
   (el merge espera mi sí sobre ellas), las fases agregadas (`Nb`, residuo), los planes
   `propuesto` que se escribieron, la tabla de mejoras pendientes y "se aplican con
   /aplicar-mejoras $ARGUMENTS" si las hay, y la propuesta de merge y cierre de los worktrees
   con el script de `.claude/CLAUDE.comun.md` §2).
