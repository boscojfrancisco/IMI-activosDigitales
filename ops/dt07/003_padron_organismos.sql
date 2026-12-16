BEGIN;

-- Retira del padrón vigente sin borrar observaciones ni historial.
ALTER TABLE public.organismos
  ADD COLUMN IF NOT EXISTS activo boolean NOT NULL DEFAULT true;

UPDATE public.organismos
SET activo = false, updated_at = now()
WHERE nombre = 'Lotería Correntina' AND activo = true;

INSERT INTO public.organismos (nombre, tipo, activo)
SELECT 'Jefatura de Policía', 'Organismo', true
WHERE NOT EXISTS (SELECT 1 FROM public.organismos WHERE nombre = 'Jefatura de Policía');

INSERT INTO public.organismos (nombre, tipo, activo)
SELECT 'Ministerio de Ciencia y Tecnología', 'Ministerio', true
WHERE NOT EXISTS (SELECT 1 FROM public.organismos WHERE nombre = 'Ministerio de Ciencia y Tecnología');

COMMIT;
