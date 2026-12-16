import { relations, sql } from 'drizzle-orm';
import { pgTable, serial, text, boolean, integer, timestamp, varchar, jsonb } from 'drizzle-orm/pg-core';

// Representa un organismo/institución en PostgreSQL
export const organismos = pgTable('organismos', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull(),
  tipo: text('tipo').notNull().default('Desconocido'),
  activo: boolean('activo').notNull().default(true),
  
  // Website
  tieneWeb: boolean('tiene_web').default(false),
  enlaceWeb: text('enlace_web'),
  enlaceWebGov: text('enlace_web_gov'),
  tieneWebPropia: boolean('tiene_web_propia').default(false),
  enlaceWebPropia: text('enlace_web_propia'),

  // Tramites
  guiaTramites: text('guia_tramites').default('No'),
  enlaceGuia: text('enlace_guia'),
  qTramitesGuia: integer('q_tramites_guia').default(0),
  
  tramitesOnline: text('tramites_online').default('No'),
  enlaceTramitesOnline: text('enlace_tramites_online'),
  qTramitesOnline: integer('q_tramites_online').default(0),

  iniciarTramOnline: text('iniciar_tram_online').default('No'),
  enlaceIniciarTramOnline: text('enlace_iniciar_tram_online'),
  qIniciarTramOnline: integer('q_iniciar_tram_online').default(0),

  // Digital
  expedienteDigital: text('expediente_digital').default('No'),
  turnosOnline: text('turnos_online').default('No'),
  enlaceTurnosOnline: text('enlace_turnos_online'),
  atencionDigital: text('atencion_digital').default('No'),
  seguimientoTramites: text('seguimiento_tramites').default('No'),

  // Extra
  capacitacion: text('capacitacion').default('No'),
  capacitacionDigital: text('capacitacion_digital').default('No'),
  usaIA: boolean('usa_ia').default(false),
  chatbot: boolean('chatbot').default(false),
  
  // Nuevas Variables
  firmaDigital: text('firma_digital').default('No'),
  analisisProcesos: text('analisis_procesos').default('No'),
  tieneDoco: text('tiene_doco').default('No'),
  usaSiif: text('usa_siif').default('No'),
  tramitesMiCorrientes: text('tramites_mi_corrientes').default('No'),

  // Reseñas y Metadatos agregados
  resenaSiif: text('resena_siif'),
  resenaFirma: text('resena_firma'),
  resenaIa: text('resena_ia'),
  chatbotNombre: text('chatbot_nombre'),
  chatbotResena: text('chatbot_resena'),

  
  fuente: text('fuente'),
  nivelConfianza: text('nivel_confianza').default('Bajo'),
  completitud: text('completitud').default('Baja'),


  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

// Representa un registro histórico de cambios de un organismo (cada vez que se actualiza)
export const indicadoresHistory = pgTable('indicadores_history', {
  id: serial('id').primaryKey(),
  organismoId: integer('organismo_id')
    .references(() => organismos.id, { onDelete: 'cascade' })
    .notNull(),
  userId: text('user_uid').notNull(),
  snapshot: text('snapshot').notNull(), // JSON string
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

export const organismosRelations = relations(organismos, ({ many }) => ({
  history: many(indicadoresHistory),
}));

export const historyRelations = relations(indicadoresHistory, ({ one }) => ({
  organismo: one(organismos, {
    fields: [indicadoresHistory.organismoId],
    references: [organismos.id],
  }),
}));

// El índice nuevo conserva cada evaluación y los cortes cerrados como snapshots.
export const digitalObservaciones = pgTable('digital_observaciones', {
  id: serial('id').primaryKey(),
  organismoId: integer('organismo_id').references(() => organismos.id, { onDelete: 'cascade' }).notNull(),
  variableId: varchar('variable_id', { length: 2 }).notNull(),
  nivel: integer('nivel').notNull(),
  fuente: varchar('fuente', { length: 1 }).notNull(),
  fechaObservacion: varchar('fecha_observacion', { length: 10 }).notNull(),
  evidencia: text('evidencia'),
  notas: text('notas'),
  usuario: text('usuario').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const digitalCortes = pgTable('digital_cortes', {
  id: serial('id').primaryKey(),
  fecha: varchar('fecha', { length: 10 }).notNull(),
  nombre: varchar('nombre', { length: 40 }).notNull(),
  snapshot: jsonb('snapshot').$type<Array<{ organismoId:number; nombre:string; niveles:Record<string,number>; dimensionA:number; dimensionB:number; total:number }>>().notNull(),
  variablesActivas: jsonb('variables_activas').$type<string[]>().notNull(),
  maximoActivo: integer('maximo_activo').notNull(),
  pesosVariables: jsonb('pesos_variables').$type<Record<string,number>>().notNull(),
  metodologiaCodigo: varchar('metodologia_codigo', { length: 20 }).notNull(),
  cerradoPor: text('cerrado_por').notNull(),
  cerradoAt: timestamp('cerrado_at', { withTimezone: true }).defaultNow().notNull(),
});

export const digitalMetodologiaHistorial = pgTable('digital_metodologia_historial', {
  id: serial('id').primaryKey(),
  codigo: varchar('codigo', { length: 20 }).notNull().unique(),
  fecha: timestamp('fecha', { withTimezone: true }).defaultNow().notNull(),
  usuario: text('usuario').notNull(),
  detalle: jsonb('detalle').$type<Record<string,unknown>>().notNull(),
});

export const digitalVariableEstados = pgTable('digital_variable_estados', {
  variableId: varchar('variable_id', { length: 2 }).primaryKey(),
  estado: varchar('estado', { length: 20 }).$type<'activa' | 'en_relevamiento'>().notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const digitalVariableEstadoHistorial = pgTable('digital_variable_estado_historial', {
  id: serial('id').primaryKey(),
  variableId: varchar('variable_id', { length: 2 }).notNull(),
  estadoAnterior: varchar('estado_anterior', { length: 20 }).notNull(),
  estadoNuevo: varchar('estado_nuevo', { length: 20 }).notNull(),
  usuario: text('usuario').notNull(),
  changedAt: timestamp('changed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const digitalTramites = pgTable('digital_detalle_tramites', {
  id: serial('id').primaryKey(),
  organismoId: integer('organismo_id').references(() => organismos.id, { onDelete: 'cascade' }).notNull(),
  fecha: varchar('fecha', { length: 10 }).notNull(),
  nativos: integer('nativos').notNull().default(0),
  integrados: integer('integrados').notNull().default(0),
  fueraMiCorrientes: integer('fuera_mi_corrientes').notNull().default(0),
  integradosLinks: jsonb('integrados_links').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  fueraMiCorrientesLinks: jsonb('fuera_mi_corrientes_links').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  usuario: text('usuario').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const digitalVisitas = pgTable('digital_visitas', {
  id: serial('id').primaryKey(),
  organismoId: integer('organismo_id').references(() => organismos.id, { onDelete: 'cascade' }).notNull(),
  fecha: varchar('fecha', { length: 10 }).notNull(),
  observaciones: text('observaciones'),
  usuario: text('usuario').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const digitalMigrations = pgTable('digital_migrations', {
  code: varchar('code', { length: 80 }).primaryKey(),
  usuario: text('usuario').notNull(),
  resumen: jsonb('resumen').$type<Record<string, number>>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const digitalVerificaciones = pgTable('digital_verificaciones', {
  organismoId: integer('organismo_id').references(() => organismos.id, { onDelete: 'cascade' }).primaryKey(),
  variables: jsonb('variables').$type<Record<string, { estado: 'confirmado' | 'sin_evidencia'; nivel: number; usuario: string; fecha: string }>>().notNull().default({}),
  cerradoPor: text('cerrado_por'),
  cerradoAt: timestamp('cerrado_at', { withTimezone: true }),
});

