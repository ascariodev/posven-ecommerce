---
paths:
  - "**/docs/plans/**"
  - ".claude/docs/plans/**"
---

# Composición de un plan

Copia única del criterio para `planificar`, la ejecución y los agentes de fase.

## Dónde vive y cuánto mide

`<repo>/docs/plans/<tarea>.md`; si cruza repos, `posven/.claude/docs/plans/<tarea>.md` (si no
existe, un plan por repo). Se crea desde `.claude/docs/plans/_plantilla.md`; cerrado, va con su
`<tarea>.dudas.md` a `terminados/`. Contexto mínimo hasta ~30 líneas y cada fase ~15-25.

**Un plan por entregable** (lo que se integra junto: la rama de la tarea en cada repo), sin tope
de fases: quien coordina no relee el plan entero, despacha cada fase con su brief en un archivo
(`ejecutar-plan`) y, tras compactar, retoma desde el Estado y las Notas que reinyecta el hook
`plan-state`. Pasadas ~8 fases, se agrupan en **tramos** (`## Tramo N — <objetivo>`, dentro de
`## Fases`) que cierran con un hito verificable: la suite del repo en verde. Se divide en planes
encadenados (`Depende de`) sólo por una de estas razones, anotada en "Decisiones":

1. **Integración o despliegue aislado:** la parte se integra o se despliega sola y aporta por sí
   misma, o debe poder revertirse sola.
2. **Compuerta externa:** una parte espera algo fuera del plan (visto bueno del contador, una
   prueba en hardware) y el resto no.
3. **Decisión sin cerrar:** una parte depende de algo que el usuario no ha decidido.
4. **Revisión del PR:** el usuario pide PR más chicos para revisarlos.

Si para entender o revisar una parte hace falta la otra, no se divide.

Estado: nace `propuesto`; pasa a `en curso · Fase actual: 1` cuando el usuario lo aprueba o pide
ejecutarlo, y a `terminado` al cerrarlo, o a `terminado · pantalla pendiente` si su fase
`[pantalla]` quedó sin correr (regla `plan-cobertura`). El hook `plan-state` reinyecta los
`en curso` y lista los de pantalla pendiente: un plan sin aprobar no cuenta.

## Brief de fase

El implementador no analiza: ejecuta el brief. Cada fase trae, resuelto al planificar:

1. **Archivos** con ruta y ancla (`archivo:línea`, método o símbolo), incluidos los llamadores
   de `graphify affected`, el README del módulo y los tests.
2. **Pasos** en imperativo y concretos: firmas, nombres, columnas, valores, mensajes, la regla
   `.claude/rules/` de cada archivo nuevo y las lecciones `L-n` que aplican. Ningún verbo de
   análisis ("revisar", "evaluar", "decidir", "investigar", "si hace falta").
3. **Terminado cuando** con el comando exacto y lo que debe dar, y **Commit**.

Las líneas Vías, Transición y Arrastres del Contexto mínimo y la fase `[pantalla]`: regla
`plan-cobertura`.

## Tamaño y separación de fases

Una fase cumple todo: máximo ~5 archivos sin contar tests; un solo objetivo (si el nombre
necesita un "y", son dos); un criterio verificable, idealmente un test; el repo queda compilando
y en verde. Se separa aunque quepa si es **otro repo** (una fase commitea en uno solo; el
backend va primero y el TPV tolera el campo ausente) o si necesita **reversión aislada** (una
migración, o un endpoint o payload que el TPV consume). Va junto lo que depende entre sí o
comparte test o fixture, y un módulo con su README: si revisar la fase N pide el diff de la
N+1, son una sola.

`[riesgo]` en el título si toca integridad fiscal, multiempresa (`company_id`), el contrato
API-TPV, migraciones, pagos o dinero real: esas fases se hacen más chicas, su revisión va con
opus y no se cierran "no verificado localmente". `[riesgo]` no elige el modelo del implementador:
con el brief completo, sonnet ejecuta. `[opus]` en el título, además, sólo donde ejecutar bien
exige razonar más allá de los pasos: cálculo fiscal o de dinero con redondeos, concurrencia y
locks, estado que cruza caminos (una tasa fijada, una reserva), o una migración de datos
existentes. Es la excepción: si casi todas las fases la piden, el brief está incompleto.

## Dudas y planes nuevos durante la ejecución

La ejecución no se detiene por una duda: se decide con la primera regla que responde, en este
orden, y se registra.

1. **Lo que fijan el plan o la spec** se aplica.
2. **Un desajuste:** si es descriptivo (un documento o un ancla que no coincide), gana el código y
   el documento se corrige en la misma fase; si es normativo (una regla, una lección, el contrato
   vigente), gana la regla y el código es el defecto.
3. **Lo que nadie decidió:** el default de la spec y, sin default, la opción más conservadora: la
   que menos datos expone, la que menos concede y la más barata de revertir.
4. **El patrón del módulo vecino** que ya hace lo mismo, y las `.claude/rules/` de su ruta.
5. **Un empate:** lo más simple y reversible.

Una `.claude/rules/`, la integridad fiscal o `company_id` nunca son opciones: obligan.

Dónde queda:
- **Sin marca** (firmas, nombres internos, forma de los tests, lo que nadie ve fuera del código):
  en "Decisiones" del plan, `- Fase N: <duda> → <opción> (regla <n>)`. No se le presenta al usuario.
- **`[comportamiento]`**: la opción cambia lo que ve o recibe un usuario, el TPV u otro consumidor
  (mensaje, código HTTP, dato, campo), deja una vía o un caso sin cubrir o acepta un riesgo
  (pérdida, duplicado, ventana de fallo). Va a `<tarea>.dudas.md` junto al plan
  (`- Fase N: [comportamiento] <duda> → <opción> (alternativa: <otra>)`), se presenta al terminar
  y el merge espera el sí del usuario sobre ella.

Según su alcance:
- **Local** (dentro de los archivos de la fase): se decide y se anota.
- **Estructural** (falta una pieza que el objetivo del plan necesita, o una fase no cabe en su
  despacho): se inserta `### [ ] Fase Nb` con su brief completo, tras la fase cuya salida falta y
  antes de la primera que la consume, y se ejecuta con su revisión. A plan nuevo `propuesto` va
  sólo lo que cambia el objetivo del plan.
- **Sensible** (integridad fiscal, `company_id`, contrato API-TPV, migraciones, pagos): el default
  más restrictivo o el comportamiento de la spec; la fase que lo lleva es `[riesgo]` (revisión con opus) y, si
  cambia lo que alguien recibe, la duda es `[comportamiento]`. Nunca cambia un contrato público ni
  el API-TPV que el plan no prevé: eso va a plan nuevo.

## Residuo: lo que deja la ejecución se cierra en el plan

Un defecto en código que el plan escribió o cambió (está en el diff de su rama) no va a mejoras:
se arregla antes de cerrar. Un problema de la revisión va al ciclo de la fase; una sugerencia
menor del revisor sobre ese código, o un pendiente que la fase no alcanzó, se anota en
`## Pendientes del cierre` del plan (`- Fase N: <defecto> (<archivo>)`) y, terminadas las fases,
se agrega `### [ ] Fase R — Residuo del plan` con un paso concreto por ítem, que se implementa,
verifica y revisa como cualquier fase; después la sección se borra. Nunca un `TODO`, un
comentario de "pendiente" ni una mejora en lugar del trabajo que la fase posee. Queda sin
arreglar sólo lo que la revisión no confirma como defecto, en "Decisiones" con el motivo.

## Mejoras propuestas

Lo que surge sobre código que el plan no tocó (fuera del diff de su rama) y no se implementa va
a `## Mejoras propuestas` como `- [ ] M-<n>` clasificada,
nunca como fase, sólo si es un defecto que puede ocurrir hoy, con su escenario (entrada o estado
y resultado erróneo). Un test, un documento o un ajuste de una línea va en el mismo commit o se
descarta; lo defensivo, lo inalcanzable, el estilo y la optimización sin medición se descartan,
porque sin este filtro la lista no converge. Descartada: `- [-] M-<n>` con `Descartada:
<motivo>`. Clasificación y aplicación: skill `aplicar-mejoras`.
