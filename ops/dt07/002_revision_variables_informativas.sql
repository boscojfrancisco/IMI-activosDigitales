BEGIN;

-- Registra la revisión del cálculo. No altera observaciones ni cortes anteriores.
INSERT INTO public.digital_metodologia_historial (codigo, usuario, detalle)
VALUES (
  'DT-07-R1',
  'migracion_dt07_r1',
  '{"pesos":{"antes":{},"despues":{}},"textos":{"B1":{"0":{"antes":"No tiene expediente digital.","despues":"No tiene trámite interno digital."},"1":{"antes":"Expediente digital en prueba en un área.","despues":"Trámite interno digital en prueba en un área."},"2":{"antes":"Expediente digital en uso en varias áreas.","despues":"Trámite interno digital en uso en varias áreas."},"3":{"antes":"Expediente digital en uso en todo el organismo.","despues":"Trámite interno digital en uso en todo el organismo."}}},"variablesNuevas":[],"variablesSinPuntaje":["B1","B4","B6"],"nombres":{"B1":{"antes":"Expediente digital","despues":"Trámite interno digital"}}}'::jsonb
)
ON CONFLICT (codigo) DO NOTHING;

COMMIT;
