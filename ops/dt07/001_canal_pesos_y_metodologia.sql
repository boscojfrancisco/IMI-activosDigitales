BEGIN;

INSERT INTO public.digital_variable_estados (variable_id, estado, updated_by)
VALUES ('A6', 'en_relevamiento', 'migracion_dt07')
ON CONFLICT (variable_id) DO NOTHING;

ALTER TABLE public.digital_cortes
  ADD COLUMN IF NOT EXISTS pesos_variables jsonb NOT NULL DEFAULT '{"A1":20,"A2":18,"A3":10,"A4":7,"A5":5,"B1":12,"B2":8,"B3":8,"B4":6,"B5":3,"B6":3}'::jsonb;
ALTER TABLE public.digital_cortes
  ADD COLUMN IF NOT EXISTS metodologia_codigo varchar(20) NOT NULL DEFAULT 'DT-04';

CREATE TABLE IF NOT EXISTS public.digital_metodologia_historial (
  id serial PRIMARY KEY,
  codigo varchar(20) NOT NULL UNIQUE,
  fecha timestamptz NOT NULL DEFAULT now(),
  usuario text NOT NULL,
  detalle jsonb NOT NULL
);

GRANT SELECT ON TABLE public.digital_metodologia_historial TO imi_activos_datos_app;

INSERT INTO public.digital_metodologia_historial (codigo, usuario, detalle)
VALUES ('DT-07', 'migracion_dt07', '{"pesos":{"antes":{"A1":20,"A2":18,"A3":10,"A4":7,"A5":5,"B1":12,"B2":8,"B3":8,"B4":6,"B5":3,"B6":3},"despues":{"A1":20,"A2":16,"A3":8,"A4":5,"A5":5,"A6":4,"B1":14,"B2":6,"B3":10,"B4":6,"B5":3,"B6":3}},"textos":{"A1":{"0":{"antes":"Descripción pendiente de validar contra la metodología.","despues":"Ningún trámite en Mi Corrientes."},"1":{"antes":"Al menos un trámite online fuera de Mi Corrientes (plataforma o formulario propio).","despues":"Al menos un trámite integrado: se inicia en Mi Corrientes y deriva al sistema del organismo."},"2":{"antes":"Al menos un trámite en Mi Corrientes, o tres o más trámites online en canales propios.","despues":"Al menos un trámite nativo: se inicia y termina dentro de Mi Corrientes."},"3":{"antes":"Más de dos trámites de la guía provincial están en Mi Corrientes.","despues":"Más de dos trámites en Mi Corrientes (nativos o integrados)."}},"A4":{"3":{"antes":"Además, con trámites enlazados a Mi Corrientes.","despues":"Además, la sección explica cada trámite del organismo y enlaza directamente al lugar donde se hace, sea Mi Corrientes o su canal propio."}},"B1":{"1":{"antes":"No aplica según el criterio vigente: se registra nivel 0 o nivel 3.","despues":"Expediente digital en prueba en un área."},"2":{"antes":"No aplica según el criterio vigente: se registra nivel 0 o nivel 3.","despues":"Expediente digital en uso en varias áreas."},"3":{"antes":"Tiene expediente digital en uso en todo el organismo.","despues":"Expediente digital en uso en todo el organismo."}},"B3":{"0":{"antes":"Descripción pendiente de validar contra la metodología.","despues":"Sin certificados de firma digital vigentes."},"1":{"antes":"Al menos una persona del organismo tiene firma digital.","despues":"1 o 2 certificados de firma digital vigentes."},"2":{"antes":"La autoridad máxima tiene firma digital.","despues":"3 o más certificados de firma digital vigentes."},"3":{"antes":"Tres o más firmantes en las áreas que emiten documentos.","despues":"5 o más certificados vigentes y la máxima autoridad del organismo con firma digital vigente."}}},"variablesNuevas":[{"id":"A6","name":"Trámites online en canal propio","dimension":"A","dimensionName":"Servicios al ciudadano","points":4,"scale":"0-3","source":"W","levels":{"0":"Ningún trámite online en canal propio.","1":"Al menos un trámite que se inicia online en el sitio o plataforma del organismo.","2":"Al menos un trámite que se completa online en el sitio o plataforma del organismo.","3":"Tres o más trámites que se completan online en el sitio o plataforma del organismo."}}]}'::jsonb)
ON CONFLICT (codigo) DO NOTHING;

COMMIT;
