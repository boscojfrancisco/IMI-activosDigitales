# DT-07: canales, niveles y pesos

Esta versión reemplaza a DT-05 y DT-06. Mantiene la fórmula y las observaciones existentes. A6 se crea en estado `en_relevamiento`; el IMI cargará sus niveles y revisará los niveles anteriores cuyo criterio cambió.

## Antes de publicar

1. Respaldar `imi_activos_digitales` y probar la migración `001_canal_pesos_y_metodologia.sql` en una copia de PostgreSQL. Requiere que DT-04 ya esté aplicada.
2. Ejecutar la migración en producción **antes** de iniciar la versión nueva. Es idempotente: no sobrescribe estados existentes, agrega A6 sólo si falta y no toca `digital_observaciones`.
3. La migración otorga `SELECT` sobre `public.digital_metodologia_historial` al rol de datos `imi_activos_datos_app`. Los permisos de DT-04 sobre `digital_variable_estados` y `digital_cortes` siguen siendo necesarios.
4. Verificar 12 estados, A6 en relevamiento y la fila `DT-07` del historial. Los cortes anteriores quedan marcados `DT-04` y con sus pesos originales; cada corte nuevo guarda los 12 pesos vigentes, las variables activas y el máximo activo.
5. Verificar índice, matriz, ficha, niveles del formulario, importación y exportación CSV. A6 no debe afectar el puntaje hasta que un administrador la active. B1 admite niveles 0, 1, 2 y 3.

Los valores 24,8 para el índice y 62,7 para DPEC corresponden a la copia del 12/11/2026 indicada en el requerimiento. Con las observaciones actuales pueden ser distintos. Los cortes cerrados conservan sus puntajes y denominadores; la evolución marca el cambio de metodología entre cortes.

## Revisión DT-07-R1 (diciembre de 2026)

- B1 se muestra como «Trámite interno digital». B1, B4 y B6 siguen visibles y sus observaciones se conservan, pero no aportan al puntaje aunque su estado sea `activa`. El total y cada dimensión se normalizan sobre las variables que sí puntúan.
- Ejecutar `002_revision_variables_informativas.sql` antes de publicar el código de esta revisión. Solo agrega la entrada de auditoría `DT-07-R1`; no modifica observaciones, estados ni cortes previos. Los cortes nuevos guardan ese código y las variables que efectivamente puntúan.
- La pestaña Historial reconstruye la evolución de los organismos desde octubre por fecha de carga de las observaciones (`created_at`). Recalcula todos los puntajes históricos con la metodología vigente para permitir la comparación. Las cargas migradas pueden representar datos anteriores y la reconstrucción no equivale a un corte oficial.
- Ejecutar `003_padron_organismos.sql` antes de publicar la versión del padrón. Agrega `activo` a `organismos`, archiva Lotería Correntina sin borrar sus observaciones y crea Jefatura de Policía y Ministerio de Ciencia y Tecnología. La matriz muestra solo el padrón vigente y lo ordena alfabéticamente.
- La vista local en `http://localhost:3002` muestra datos actuales del servidor con el padrón propuesto y bloquea las escrituras. No modifica PostgreSQL.
