import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';

import { db, client as businessClient, identityClient } from './src/db/index.ts';
import { organismos, indicadoresHistory, digitalObservaciones, digitalCortes, digitalTramites, digitalVisitas, digitalMigrations, digitalVerificaciones, digitalVariableEstados, digitalVariableEstadoHistorial, digitalMetodologiaHistorial } from './src/db/schema.ts';
import { and, eq, desc, inArray, sql } from 'drizzle-orm';
import { requireAuth, checkRole, requireGlobalAdmin, AuthRequest } from './src/middleware/auth.ts';
import { pilotLogin, initializePilot, pilotCreateUser, pilotUpdateProfile, pilotSetAccess, pilotListUsers, pilotChangePassword, pilotIssueRecovery, pilotConsumeRecovery, pilotFindGlobal, pilotGlobalLogin, pilotPersistentLimit, pilotBootstrapStart } from './src/pilot-identity.ts';
import catalog from './src/data/digital-index-catalog.json' assert { type: 'json' };
const verificationCatalog = catalog.filter(variable => variable.id !== 'A6');
const methodologyCode = 'DT-07-R1';
import { countsForScore, isNewerObservation, scoreLevels, type VariableStatus } from './src/lib/digital-score.ts';

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

app.disable('x-powered-by');
if(process.env.IMI_TRUST_PROXY==='loopback')app.set('trust proxy','loopback');
else if(process.env.IMI_TRUST_PROXY)throw new Error('Configuración de proxy inválida');
app.use(express.json({limit:'32kb'}));
app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store');next()});
// Modo de verificación local: permite autenticarse, pero no mutar datos por la API.
if(process.env.IMI_SOLO_LECTURA!=='no') app.use('/api',(req,res,next)=>{
 if(['GET','HEAD','OPTIONS'].includes(req.method)||(req.method==='POST'&&['/auth/login','/central/login'].includes(req.path)))return next();
 return res.status(403).json({error:'Operación no disponible en modo de verificación'});
});
// Durante el corte, las contraseñas y permisos permanecen congelados para permitir reversión.
if(process.env.IMI_CONGELAR_IDENTIDAD==='si') app.use('/api',(req,res,next)=>{
 const changing=!['GET','HEAD','OPTIONS'].includes(req.method);
 if(changing&&(/^\/(?:central|pilot)\/users(?:\/|$)/.test(req.path)||['/auth/password','/auth/recovery','/central/password'].includes(req.path)))return res.status(503).json({error:'La administración de usuarios está temporalmente en pausa.'});
 return next();
});
app.get('/api/health',async(_req,res)=>{
 try{const [,,statuses]=await Promise.all([identityClient.query('SELECT 1 FROM identidad.tableros LIMIT 1'),businessClient.query('SELECT 1 FROM public.organismos LIMIT 1'),businessClient.query('SELECT COUNT(*)::int AS count FROM public.digital_variable_estados')]);if(statuses.rows[0]?.count!==catalog.length)throw new Error('Estados de variables incompletos');return res.json({servicio:'imi-activos-identidad',estado:'ok'})}
 catch{return res.status(503).json({servicio:'imi-activos-identidad',estado:'no-disponible'})}
});

const JWT_SECRET = process.env.PILOTO_JWT_SECRET;
if(!JWT_SECRET || JWT_SECRET.length < 48) throw new Error('Se requiere un secreto JWT de al menos 48 caracteres');

// PILOTO AISLADO: autenticación central en base ficticia en memoria.
// Control experimental persistente en la base efímera, compartido por procesos.
async function pilotRateLimit(req:express.Request,res:express.Response,next:express.NextFunction) {
 try {
  const h=(value:string)=>crypto.createHmac('sha256',JWT_SECRET).update(value).digest('hex');
  const keys=['ip:'+h(req.ip || 'unknown')];
  if(typeof req.body?.username==='string'&&req.body.username.length<=100)keys.push('usuario:'+h(req.body.username.trim().toLowerCase()));
  if(!(await pilotPersistentLimit(keys)))return res.status(429).json({error:'Demasiados intentos'});
  next();
 } catch {return res.status(503).json({error:'Identidad no disponible'});}
}
app.post('/api/auth/login', pilotRateLimit, async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || username.length>100 || typeof password !== 'string' || password.length>256) return res.status(400).json({error: 'Credenciales requeridas'});
  try {
    const user = await pilotLogin(username, password);
    if (!user) return res.status(401).json({error:'Credenciales o acceso inválidos'});
    const token = jwt.sign({ idUsuario:user.idUsuario, versionSesion:user.versionSesion }, JWT_SECRET, { expiresIn:'12h', algorithm:'HS256', audience:'activos-piloto' });
    return res.json({token,user});
  } catch { return res.status(503).json({error:'Identidad no disponible'}); }
});
app.post('/api/auth/password', pilotRateLimit, requireAuth, async (req:AuthRequest,res) => { try { const result=await pilotChangePassword(req.user!.idUsuario,req.body?.actual,req.body?.nueva); return res.status(result.status).json(result); } catch { return res.status(503).json({error:'Identidad no disponible'}); } });
app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => res.json(req.user));
// No permitir que el administrador del tablero modifique cuentas globales por accidente.
app.use('/api/admin/users', requireAuth, checkRole(['admin']), (_req,res) => res.status(503).json({error:'Administración central aún no implementada en el piloto'}));
// API de administración experimental; no reemplaza aún el panel existente.
app.get('/api/pilot/users', requireAuth, checkRole(['admin']), async (_req,res) => { try { res.json(await pilotListUsers()); } catch { res.status(503).json({error:'Identidad no disponible'}); } });
app.patch('/api/pilot/users/:id/access', requireAuth, checkRole(['admin']), async (req:AuthRequest,res) => { try { const result=await pilotSetAccess(Number(req.params.id),req.user!.idUsuario,req.body); res.status(result.status).json(result); } catch { res.status(503).json({error:'Identidad no disponible'}); } });
app.post('/api/auth/recovery', pilotRateLimit, async (req,res) => { try { const result=await pilotConsumeRecovery(req.body?.codigo,req.body?.nueva); res.status(result.status).json(result); } catch { res.status(503).json({error:'Identidad no disponible'}); } });
app.get('/pilot-recovery', (_req,res) => res.sendFile(path.join(process.cwd(),'piloto-recovery.html')));
// Administración global independiente; solo entorno efímero de prueba.
async function globalAuth(req:AuthRequest,res:express.Response,next:express.NextFunction) {
 const token=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]; if(!token)return res.status(401).json({error:'Falta sesión'});
 try {const value=jwt.verify(token,JWT_SECRET,{algorithms:['HS256'],audience:'central-piloto'}) as any; if(!Number.isSafeInteger(value.idUsuario)||!Number.isSafeInteger(value.versionSesion)) return res.status(401).json({error:'Sesión inválida'});
  try{const user=await pilotFindGlobal(value.idUsuario);if(!user||user.versionSesion!==value.versionSesion)return res.status(403).json({error:'Acceso inactivo'});req.user=user;next();}catch{return res.status(503).json({error:'Identidad no disponible'});}
 }catch{return res.status(401).json({error:'Sesión inválida'});}
}
app.post('/api/central/login',pilotRateLimit,async(req,res)=>{try{const {username,password}=req.body||{};if(typeof username!=='string'||username.length>100||typeof password!=='string'||password.length>256)return res.status(400).json({error:'Credenciales requeridas'});const user=await pilotGlobalLogin(username,password);if(!user)return res.status(401).json({error:'Credenciales inválidas'});const token=jwt.sign({idUsuario:user.idUsuario,versionSesion:user.versionSesion},JWT_SECRET,{algorithm:'HS256',audience:'central-piloto',expiresIn:'12h'});return res.json({token,user});}catch{return res.status(503).json({error:'Identidad no disponible'});}});
// Registro de reemplazo de MFA: sesión central + contraseña y segundo factor vigente.
app.post('/api/central/password',pilotRateLimit,globalAuth,async(req:AuthRequest,res)=>{try{const x=await pilotChangePassword(req.user!.idUsuario,req.body?.actual,req.body?.nueva);res.status(x.status).json(x)}catch{res.status(503).json({error:'Identidad no disponible'})}});
app.get('/api/central/users',globalAuth,async(_req,res)=>{try{res.json(await pilotListUsers(true))}catch{res.status(503).json({error:'Identidad no disponible'})}});
app.post('/api/central/users',globalAuth,async(req:AuthRequest,res)=>{try{const x=await pilotCreateUser(req.body,req.user!.idUsuario);res.status(x.status).json(x)}catch{res.status(503).json({error:'Identidad no disponible'})}});
app.patch('/api/central/users/:id/profile',globalAuth,async(req:AuthRequest,res)=>{try{const x=await pilotUpdateProfile(Number(req.params.id),req.user!.idUsuario,req.body);res.status(x.status).json(x)}catch{res.status(503).json({error:'Identidad no disponible'})}});
app.patch('/api/central/users/:id/access',globalAuth,async(req:AuthRequest,res)=>{try{const x=await pilotSetAccess(Number(req.params.id),req.user!.idUsuario,req.body);res.status(x.status).json(x)}catch{res.status(503).json({error:'Identidad no disponible'})}});
app.post('/api/central/users/:id/recovery',pilotRateLimit,globalAuth,async(req:AuthRequest,res)=>{try{res.set('Cache-Control','no-store');const x=await pilotIssueRecovery(Number(req.params.id),req.user!.idUsuario);res.status(x.status).json(x)}catch{res.status(503).json({error:'Identidad no disponible'})}});
if(process.env.IMI_PRUEBA_LOCAL==='si'&&process.env.IMI_PERMITIR_ALTA_INICIAL==='si')app.get('/pilot-alta',(_req,res)=>res.sendFile(path.join(process.cwd(),'piloto-alta.html')));
app.get('/pilot-central',(_req,res)=>res.sendFile(path.join(process.cwd(),'piloto-central.html')));
app.get('/pilot-password', (_req,res) => res.sendFile(path.join(process.cwd(),'piloto-password.html')));
// El alta inicial solo se habilita explícitamente en bases locales descartables.
if(process.env.IMI_PRUEBA_LOCAL==='si'&&process.env.IMI_PERMITIR_ALTA_INICIAL==='si')app.post('/api/bootstrap/start',pilotRateLimit,async(req,res)=>{try{const result=await pilotBootstrapStart(req.body);res.set('Cache-Control','no-store');if(!result)return res.status(400).json({error:'No se pudo preparar el alta'});res.json(result)}catch{return res.status(503).json({error:'Identidad no disponible'})}});

app.get('/api/organismos', async (req, res) => {
  try {
    const existing = await db.select().from(organismos);
    // Cast numeric to number since PG might return some int as strings
    const formatted = existing.map(org => ({
      ...org,
      qTramitesGuia: Number(org.qTramitesGuia)
    }));
    return res.json(formatted);
  } catch (err: any) {
    console.error("Falló la consulta de organismos.");
    res.status(500).json({ error: 'No se pudieron cargar los organismos.' });
  }
});

// Índice de madurez digital provincial (observaciones append-only y cortes inmutables).
app.get('/api/digital-index/catalog', (_req, res) => res.json(catalog));

app.get('/api/digital-index/methodology-history', requireAuth, checkRole(['admin']), async (_req, res) => {
  try { res.json(await db.select().from(digitalMetodologiaHistorial).orderBy(desc(digitalMetodologiaHistorial.fecha))); }
  catch { res.status(500).json({ error: 'No se pudo cargar el historial de metodología.' }); }
});

app.get('/api/digital-index/variable-status', async (_req, res) => {
  try {
    res.json(await db.select().from(digitalVariableEstados));
  } catch {
    res.status(500).json({ error: 'No se pudo cargar el estado de las variables.' });
  }
});

app.get('/api/digital-index/variable-status/history', requireAuth, checkRole(['admin']), async (_req, res) => {
  try {
    res.json(await db.select().from(digitalVariableEstadoHistorial).orderBy(desc(digitalVariableEstadoHistorial.changedAt), desc(digitalVariableEstadoHistorial.id)));
  } catch {
    res.status(500).json({ error: 'No se pudo cargar el historial de estados.' });
  }
});

app.patch('/api/digital-index/variable-status/:id', requireAuth, checkRole(['admin']), async (req: AuthRequest, res) => {
  const variableId = String(req.params.id || '').toUpperCase();
  const estado = req.body?.estado as VariableStatus;
  if (!catalog.some(variable => variable.id === variableId) || !['activa', 'en_relevamiento'].includes(estado)) {
    return res.status(400).json({ error: 'Variable o estado inválido.' });
  }
  try {
    const result = await db.transaction(async tx => {
      const currentRows = await tx.select().from(digitalVariableEstados).for('update');
      const previous = currentRows.find(row => row.variableId === variableId);
      if (!previous) return null;
      if (previous.estado === estado) return previous;
      if (estado === 'en_relevamiento' && countsForScore(variableId, previous.estado) && currentRows.filter(row => countsForScore(row.variableId, row.estado as VariableStatus)).length <= 1) {
        throw new Error('Debe quedar al menos una variable que puntúe.');
      }
      const usuario = req.user?.username || 'Usuario';
      const [updated] = await tx.update(digitalVariableEstados).set({ estado, updatedBy: usuario, updatedAt: new Date() }).where(eq(digitalVariableEstados.variableId, variableId)).returning();
      await tx.insert(digitalVariableEstadoHistorial).values({ variableId, estadoAnterior: previous.estado, estadoNuevo: estado, usuario });
      return updated;
    });
    if (!result) return res.status(404).json({ error: 'Estado de variable no inicializado.' });
    res.json(result);
  } catch (error:any) {
    if(error.message === 'Debe quedar al menos una variable que puntúe.') return res.status(409).json({error:error.message});
    res.status(500).json({ error: 'No se pudo actualizar el estado.' });
  }
});

const LEGACY_BASELINE_CODE = 'monitor-anterior-2026-01';
const LEGACY_COMPLETE_CODE = 'monitor-anterior-completo-2026-02';
function legacyBaselineCandidates(orgs: any[]) {
  const rows: Array<{ organismoId:number; variableId:string; nivel:number; fuente:'W'|'S'|'V'; fechaObservacion:string; evidencia:string|null; notas:string; usuario:string }> = [];
  const yes = (value: unknown) => ['si','sí','tiene'].includes(String(value || '').trim().toLowerCase());
  const no = (value: unknown) => ['no','no tiene','no disponible / no aplica'].includes(String(value || '').trim().toLowerCase());
  for (const org of orgs) {
    const date = org.updatedAt ? new Date(org.updatedAt).toISOString().slice(0,10) : new Date().toISOString().slice(0,10);
    const add = (variableId:string,nivel:number,fuente:'W'|'S'|'V',evidencia:string|null,field:string) => rows.push({
      organismoId: org.id, variableId, nivel, fuente, fechaObservacion: date, evidencia,
      notas: `[base monitor anterior] Migrado desde ${field}; fecha tomada de la última actualización del registro anterior. Se infiere solo este nivel.`,
      usuario: 'Migración del monitor anterior'
    });
    if (org.tramitesMiCorrientes === 'Plataforma/sitio autónomo') add('A1',1,'W',org.enlaceTramitesOnline || null,'tramitesMiCorrientes');
    if (yes(org.atencionDigital)) add('A2',1,'W',null,'atencionDigital');
    else if (no(org.atencionDigital)) add('A2',0,'W',null,'atencionDigital');
    // La marca binaria antigua solo respalda nivel 1 cuando se conserva el enlace del sitio oficial.
    if (org.tieneWeb && org.enlaceWebGov) add('A4',1,'W',org.enlaceWebGov,'tieneWeb + enlaceWebGov');
    if (yes(org.guiaTramites)) add('A5',3,'W',org.enlaceGuia || null,'guiaTramites');
    else if (no(org.guiaTramites)) add('A5',0,'W',org.enlaceGuia || null,'guiaTramites');
    if (yes(org.firmaDigital)) add('B3',1,'S',org.resenaFirma || null,'firmaDigital');
    else if (no(org.firmaDigital)) add('B3',0,'S',org.resenaFirma || null,'firmaDigital');
  }
  return rows;
}

// Segunda pasada solicitada: usar todas las señales legadas que se puedan
// aproximar al índice, con notas explícitas para que los organismos las validen.
function legacyCompleteCandidates(orgs: any[]) {
  const rows: Array<{ organismoId:number; variableId:string; nivel:number; fuente:'W'|'S'|'V'; fechaObservacion:string; evidencia:string|null; notas:string; usuario:string }> = [];
  const normalized = (value: unknown) => String(value ?? '').trim().toLowerCase();
  const yes = (value: unknown) => ['si','sí','tiene','hizo'].includes(normalized(value));
  const no = (value: unknown) => ['no','no tiene','no disponible / no aplica'].includes(normalized(value));
  for (const org of orgs) {
    const date = org.updatedAt ? new Date(org.updatedAt).toISOString().slice(0,10) : new Date().toISOString().slice(0,10);
    const add = (variableId:string,nivel:number,fuente:'W'|'S'|'V',evidencia:string|null,fields:string[]) => rows.push({
      organismoId:org.id, variableId, nivel, fuente, fechaObservacion:date, evidencia,
      notas:`[base monitor anterior] [carga integral] Conversión orientativa desde ${fields.join(', ')}. Revisar y corregir con el organismo; la fecha es la última actualización del registro anterior.`,
      usuario:'Migración integral del monitor anterior'
    });

    // A1: status de Mi Corrientes y/o cantidad de trámites online legados.
    const miCorrientes = normalized(org.tramitesMiCorrientes);
    const onlineCount = Number(org.qTramitesOnline || 0);
    let a1: number | null = null;
    let a1Fields = ['tramitesMiCorrientes'];
    if (miCorrientes.includes('digitalizado imi')) a1 = 2;
    else if (miCorrientes.includes('autónomo') || miCorrientes.includes('autonomo')) a1 = 1;
    else if (no(org.tramitesMiCorrientes)) a1 = 0;
    if (onlineCount > 0) {
      a1 = Math.max(a1 ?? 0, onlineCount >= 3 ? 2 : 1);
      a1Fields = ['qTramitesOnline', 'tramitesMiCorrientes'];
    } else if (yes(org.tramitesOnline)) {
      a1 = Math.max(a1 ?? 0, 1);
      a1Fields = ['tramitesOnline', 'tramitesMiCorrientes'];
    }
    if (a1 !== null) add('A1',a1,'W',org.enlaceTramitesOnline || null,a1Fields);

    // A2: canal de atención; el chatbot es evidencia de atención automatizada.
    if (yes(org.atencionDigital) || no(org.atencionDigital) || org.chatbot === true) {
      const level = org.chatbot === true ? 3 : yes(org.atencionDigital) ? 1 : 0;
      add('A2',level,'W',org.chatbotResena || null,org.chatbot === true ? ['atencionDigital','chatbot'] : ['atencionDigital']);
    }

    // A3: la marca antigua no distingue el tipo de turnero; se importa como nivel inicial.
    if (yes(org.turnosOnline) || no(org.turnosOnline)) add('A3',yes(org.turnosOnline)?1:0,'W',org.enlaceTurnosOnline || null,['turnosOnline']);

    // A4: presencia web legada, sin inferir actualización ni autoridades.
    if (org.tieneWeb === true || org.tieneWeb === false || org.tieneWebPropia === true || org.tieneWebPropia === false) {
      const hasSite = org.tieneWeb === true || org.tieneWebPropia === true;
      add('A4',hasSite?1:0,'W',org.enlaceWebGov || org.enlaceWebPropia || org.enlaceWeb || null,['tieneWeb','tieneWebPropia']);
    }

    if (yes(org.guiaTramites) || no(org.guiaTramites) || Number(org.qTramitesGuia || 0)>0) {
      const hasGuide = yes(org.guiaTramites) || Number(org.qTramitesGuia || 0)>0;
      add('A5',hasGuide?3:0,'W',org.enlaceGuia || null,Number(org.qTramitesGuia || 0)>0?['guiaTramites','qTramitesGuia']:['guiaTramites']);
    }

    if (yes(org.expedienteDigital) || no(org.expedienteDigital) || yes(org.tieneDoco) || no(org.tieneDoco)) {
      const hasExpediente = yes(org.expedienteDigital) || yes(org.tieneDoco);
      add('B1',hasExpediente?3:0,'S',yes(org.tieneDoco)?'DOCO registrado':null,yes(org.tieneDoco)?['expedienteDigital','tieneDoco']:['expedienteDigital']);
    }
    if (yes(org.usaSiif) || no(org.usaSiif)) add('B2',yes(org.usaSiif)?1:0,'S',org.resenaSiif || null,['usaSiif']);
    if (yes(org.firmaDigital) || no(org.firmaDigital)) add('B3',yes(org.firmaDigital)?1:0,'S',org.resenaFirma || null,['firmaDigital']);
  }
  return rows;
}

async function legacyCompletePlan(orgs:any[], observations:any[]) {
  const candidates = legacyCompleteCandidates(orgs);
  const insert: typeof candidates = [];
  const update: Array<{ id:number; value:typeof candidates[number] }> = [];
  for (const candidate of candidates) {
    const matching = observations.filter(row => row.organismoId === candidate.organismoId && row.variableId === candidate.variableId);
    const legacy = matching.find(row => String(row.notas || '').includes('[base monitor anterior]') && row.usuario === 'Migración del monitor anterior');
    if (legacy) {
      if (legacy.nivel !== candidate.nivel || legacy.evidencia !== candidate.evidencia || !String(legacy.notas || '').includes('[carga integral]')) update.push({id:legacy.id,value:candidate});
    } else if (matching.length === 0) insert.push(candidate);
  }
  return { candidates, insert, update };
}

app.get('/api/digital-index/legacy-baseline', requireAuth, checkRole(['admin', 'editor']), async (_req, res) => {
  try {
    const [allOrgs, priorMigrations, allObservations] = await Promise.all([
      db.select().from(organismos).where(eq(organismos.activo, true)), db.select().from(digitalMigrations), db.select().from(digitalObservaciones)
    ]);
    const eligible = legacyBaselineCandidates(allOrgs).filter(candidate => !allObservations.some(row => row.organismoId === candidate.organismoId && row.variableId === candidate.variableId));
    const byVariable = Object.fromEntries(catalog.map((variable:any) => [variable.id, eligible.filter(row => row.variableId === variable.id).length]));
    res.json({ applied: priorMigrations.some(item => item.code === LEGACY_BASELINE_CODE), candidates: eligible.length, byVariable });
  } catch (error: any) { res.status(500).json({ error: 'No se pudo revisar la línea de base.' }); }
});

app.post('/api/digital-index/legacy-baseline', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  try {
    const result = await db.transaction(async tx => {
      const [prior] = await tx.select().from(digitalMigrations).where(eq(digitalMigrations.code, LEGACY_BASELINE_CODE)).limit(1);
      if (prior) throw new Error('La línea de base del monitor anterior ya fue migrada.');
      const [allOrgs, allObservations] = await Promise.all([tx.select().from(organismos).where(eq(organismos.activo, true)), tx.select().from(digitalObservaciones)]);
      const eligible = legacyBaselineCandidates(allOrgs).filter(candidate => !allObservations.some(row => row.organismoId === candidate.organismoId && row.variableId === candidate.variableId));
      const byVariable = Object.fromEntries(catalog.map((variable:any) => [variable.id, eligible.filter(row => row.variableId === variable.id).length]));
      if (eligible.length) await tx.insert(digitalObservaciones).values(eligible);
      await tx.insert(digitalMigrations).values({ code: LEGACY_BASELINE_CODE, usuario: req.user?.username || 'Usuario', resumen: byVariable });
      return { inserted: eligible.length, byVariable };
    });
    res.status(201).json(result);
  } catch (error: any) {
    res.status(error.message?.includes('ya fue migrada') ? 409 : 500).json({ error: 'No se pudo migrar la línea de base.' });
  }
});

app.get('/api/digital-index/legacy-complete', requireAuth, checkRole(['admin', 'editor']), async (_req, res) => {
  try {
    const [allOrgs, allObservations, prior] = await Promise.all([
      db.select().from(organismos).where(eq(organismos.activo, true)), db.select().from(digitalObservaciones), db.select().from(digitalMigrations).where(eq(digitalMigrations.code, LEGACY_COMPLETE_CODE)).limit(1)
    ]);
    const plan = await legacyCompletePlan(allOrgs, allObservations);
    const summary = Object.fromEntries(catalog.map((variable:any) => [variable.id, plan.insert.filter(row=>row.variableId===variable.id).length + plan.update.filter(item=>item.value.variableId===variable.id).length]));
    res.json({ applied:prior.length>0, candidates:plan.insert.length+plan.update.length, byVariable:summary });
  } catch (error:any) { res.status(500).json({error:'No se pudo revisar la migración integral.'}); }
});

app.post('/api/digital-index/legacy-complete', requireAuth, checkRole(['admin', 'editor']), async (req:AuthRequest, res) => {
  try {
    const result = await db.transaction(async tx => {
      const [prior] = await tx.select().from(digitalMigrations).where(eq(digitalMigrations.code, LEGACY_COMPLETE_CODE)).limit(1);
      if (prior) throw new Error('La migración integral ya fue aplicada.');
      const [allOrgs, allObservations] = await Promise.all([tx.select().from(organismos).where(eq(organismos.activo, true)),tx.select().from(digitalObservaciones)]);
      const plan = await legacyCompletePlan(allOrgs,allObservations);
      if (plan.insert.length) await tx.insert(digitalObservaciones).values(plan.insert);
      for (const item of plan.update) await tx.update(digitalObservaciones).set(item.value).where(eq(digitalObservaciones.id,item.id));
      const byVariable = Object.fromEntries(catalog.map((variable:any) => [variable.id, plan.insert.filter(row=>row.variableId===variable.id).length + plan.update.filter(item=>item.value.variableId===variable.id).length]));
      await tx.insert(digitalMigrations).values({code:LEGACY_COMPLETE_CODE,usuario:req.user?.username || 'Usuario',resumen:byVariable});
      return {inserted:plan.insert.length,updated:plan.update.length,byVariable};
    });
    res.status(201).json(result);
  } catch (error:any) { res.status(error.message?.includes('ya fue aplicada')?409:500).json({error:'No se pudo completar la migración.'}); }
});

app.get('/api/digital-index/observations', async (_req, res) => {
  try {
    const rows = await db.select().from(digitalObservaciones).orderBy(desc(digitalObservaciones.fechaObservacion), desc(digitalObservaciones.id));
    res.json(rows);
  } catch (error: any) {
    res.status(500).json({ error: 'No se pudieron cargar las observaciones.' });
  }
});

app.get('/api/digital-index/verifications', requireAuth, checkRole(['admin', 'editor']), async (_req, res) => {
  try {
    const rows = await db.select().from(digitalVerificaciones);
    const organizations = await db.select({ id: organismos.id }).from(organismos).where(eq(organismos.activo, true));
    const activeIds = new Set(organizations.map(org => org.id));
    const activeRows = rows.filter(row => activeIds.has(row.organismoId));
    const closed = activeRows.filter(row => row.cerradoAt).length;
    const complete = organizations.length > 0 && closed === organizations.length;
    res.json({ rows: activeRows, total: organizations.length, closed, cleanupReady: complete });
  } catch (error:any) { res.status(500).json({error:'No se pudieron cargar las verificaciones.'}); }
});

app.post('/api/digital-index/organismos/:id/verification', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  const organismoId = Number(req.params.id);
  const { variableId, estado } = req.body || {};
  if (!verificationCatalog.some((item:any) => item.id === variableId) || !['confirmado', 'sin_evidencia'].includes(estado)) return res.status(400).json({error:'Verificación inválida.'});
  try {
    const [org] = await db.select().from(organismos).where(eq(organismos.id, organismoId)).limit(1);
    if (!org || !org.activo) return res.status(404).json({error:'Organismo no encontrado.'});
    const observations = await db.select().from(digitalObservaciones).where(eq(digitalObservaciones.organismoId, organismoId));
    const latest = observations.filter(row => row.variableId === variableId).sort((a,b)=>
      b.fechaObservacion.localeCompare(a.fechaObservacion) ||
      (a.fuente === 'V' && b.fuente !== 'V' ? -1 : b.fuente === 'V' && a.fuente !== 'V' ? 1 : b.id - a.id)
    )[0];
    const username = req.user?.username || 'Usuario';
    const txResult = await db.transaction(async tx => {
      let level = latest?.nivel ?? 0;
      if (estado === 'sin_evidencia') level = 0;
      if (estado === 'confirmado' && !latest) return {error:'No hay un nivel observado para confirmar.'};
      if (latest && (estado === 'sin_evidencia' || latest.notas?.includes('[base monitor anterior]'))) {
        await tx.insert(digitalObservaciones).values({ organismoId, variableId, nivel:level, fuente:latest.fuente, fechaObservacion:new Date().toISOString().slice(0,10), evidencia:estado === 'confirmado' ? latest.evidencia : null, notas:`Verificación ${estado === 'confirmado' ? 'confirmada' : 'sin evidencia'} por ${username}.${latest.notas ? ` Dato de origen: ${latest.notas.replaceAll('[base monitor anterior]','').replaceAll('[carga integral]','').trim()}` : ''}`, usuario:username });
      }
      const reviewEntry = {estado,nivel:level,usuario:username,fecha:new Date().toISOString()};
      const variablePatch = {[variableId]:reviewEntry};
      const [saved] = await tx.insert(digitalVerificaciones).values({organismoId,variables:variablePatch,cerradoPor:null,cerradoAt:null}).onConflictDoUpdate({
        target:digitalVerificaciones.organismoId,
        set:{variables:sql`${digitalVerificaciones.variables} || ${JSON.stringify(variablePatch)}::jsonb`,cerradoPor:null,cerradoAt:null}
      }).returning();
      return {variables:saved.variables};
    });
    if ('error' in txResult) return res.status(400).json({error:txResult.error});
    res.json(txResult);
  } catch (error:any) { res.status(500).json({error:'No se pudo guardar la verificación.'}); }
});

app.post('/api/digital-index/organismos/:id/verification/close', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  const organismoId = Number(req.params.id);
  try {
    const [org] = await db.select({ id: organismos.id }).from(organismos).where(and(eq(organismos.id, organismoId), eq(organismos.activo, true))).limit(1);
    if (!org) return res.status(404).json({error:'Organismo no encontrado.'});
    const [record] = await db.select().from(digitalVerificaciones).where(eq(digitalVerificaciones.organismoId, organismoId)).limit(1);
    const allReviewed = verificationCatalog.every((item:any) => ['confirmado','sin_evidencia'].includes(record?.variables?.[item.id]?.estado));
    if (!allReviewed) return res.status(409).json({error:`Completá la verificación de las ${verificationCatalog.length} variables migradas antes de cerrar.`});
    const [closed] = await db.insert(digitalVerificaciones).values({organismoId,variables:record!.variables,cerradoPor:req.user?.username || 'Usuario',cerradoAt:new Date()}).onConflictDoUpdate({target:digitalVerificaciones.organismoId,set:{cerradoPor:req.user?.username || 'Usuario',cerradoAt:new Date()}}).returning();
    res.json(closed);
  } catch (error:any) { res.status(500).json({error:'No se pudo cerrar la verificación.'}); }
});

app.delete('/api/digital-index/provisional-observations', requireAuth, checkRole(['admin']), async (_req, res) => {
  try {
    const [orgs, records] = await Promise.all([db.select({id:organismos.id}).from(organismos).where(eq(organismos.activo, true)),db.select().from(digitalVerificaciones)]);
    const activeIds = new Set(orgs.map(org => org.id));
    const activeRecords = records.filter(record => activeIds.has(record.organismoId));
    const ready = orgs.length > 0 && activeRecords.length === orgs.length && activeRecords.every(record => Boolean(record.cerradoAt) && verificationCatalog.every((item:any)=>['confirmado','sin_evidencia'].includes(record.variables?.[item.id]?.estado)));
    if (!ready) return res.status(409).json({error:`La limpieza requiere cerrar la verificación de todos los organismos y sus ${verificationCatalog.length} variables migradas.`});
    const deleted = await db.delete(digitalObservaciones).where(and(sql`${digitalObservaciones.notas} LIKE '%[base monitor anterior]%'`, inArray(digitalObservaciones.organismoId, orgs.map(org => org.id)))).returning({id:digitalObservaciones.id});
    res.json({deleted:deleted.length});
  } catch (error:any) { res.status(500).json({error:'No se pudieron retirar los registros provisorios.'}); }
});

app.post('/api/digital-index/observations', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  const { organismoId, variableId, nivel, fuente, fechaObservacion, evidencia, notas } = req.body || {};
  const variable = catalog.find((item: any) => item.id === variableId);
  if (!variable || !Number.isInteger(Number(organismoId)) || !Number.isInteger(nivel) || nivel < 0 || nivel > 3 || !['W', 'S', 'V'].includes(fuente) || !/^\d{4}-\d{2}-\d{2}$/.test(fechaObservacion || '')) {
    return res.status(400).json({ error: 'Datos inválidos. Revisá organismo, variable, nivel, fuente y fecha.' });
  }
  if (variableId === 'A6' && fuente !== 'W') return res.status(400).json({ error: 'A6 requiere fuente W.' });
  if (variable.scale === 'binary' && nivel !== 0 && nivel !== 3) {
    return res.status(400).json({ error: 'La variable A5 solo admite los niveles 0 y 3.' });
  }
  if (variableId === 'A3' && nivel === 3) {
    return res.status(400).json({ error: 'El criterio del nivel 3 de A3 está pendiente de definición.' });
  }
  try {
    const [org] = await db.select({ id: organismos.id }).from(organismos).where(and(eq(organismos.id, Number(organismoId)), eq(organismos.activo, true))).limit(1);
    if (!org) return res.status(404).json({ error: 'Organismo fuera del padrón vigente.' });
    const row = await db.transaction(async tx => {
      const [inserted] = await tx.insert(digitalObservaciones).values({
        organismoId: Number(organismoId), variableId, nivel, fuente, fechaObservacion,
        evidencia: evidencia || null, notas: notas || null, usuario: req.user?.username || 'Usuario'
      }).returning();
      const [review] = await tx.select().from(digitalVerificaciones).where(eq(digitalVerificaciones.organismoId, Number(organismoId))).limit(1);
      if (review) {
        const variables = {...review.variables};
        delete variables[variableId];
        await tx.update(digitalVerificaciones).set({variables,cerradoPor:null,cerradoAt:null}).where(eq(digitalVerificaciones.organismoId, Number(organismoId)));
      }
      return inserted;
    });
    res.status(201).json(row);
  } catch (error: any) {
    res.status(500).json({ error: 'No se pudo guardar la observación.' });
  }
});

app.post('/api/digital-index/observations/import', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
    return res.status(400).json({ error: 'El archivo debe incluir entre 1 y 1000 observaciones.' });
  }
  try {
    const allOrgs = await db.select({ id: organismos.id }).from(organismos).where(eq(organismos.activo, true));
    const orgIds = new Set(allOrgs.map(org => org.id));
    const invalid: string[] = [];
    const values = rows.map((row: any, index: number) => {
      const variable = catalog.find((item: any) => item.id === row.variableId);
      const date = row.fechaObservacion;
      const rawLevel = row.nivel;
      const level = rawLevel === null || rawLevel === undefined || String(rawLevel).trim() === '' ? NaN : Number(rawLevel);
      const valid = variable && orgIds.has(Number(row.organismoId)) && Number.isInteger(level) && level >= 0 && level <= 3 &&
        ['W', 'S', 'V'].includes(row.fuente) && /^\d{4}-\d{2}-\d{2}$/.test(date || '') &&
        !(variable.scale === 'binary' && level !== 0 && level !== 3) &&
        !(row.variableId === 'A6' && row.fuente !== 'W') &&
        !(row.variableId === 'A3' && level === 3);
      if (!valid) { invalid.push(`Fila ${index + 2}: datos inválidos o nivel no admitido.`); return null; }
      return { organismoId: Number(row.organismoId), variableId: row.variableId, nivel: level, fuente: row.fuente, fechaObservacion: date, evidencia: row.evidencia || null, notas: row.notas || null, usuario: req.user?.username || 'Usuario' };
    });
    if (invalid.length) return res.status(400).json({ error: invalid.slice(0, 20).join(' '), invalidCount: invalid.length });
    const validValues = values as Array<NonNullable<typeof values[number]>>;
    await db.transaction(async tx => {
      await tx.insert(digitalObservaciones).values(validValues);
      for (const key of new Set(validValues.map(row=>`${row.organismoId}:${row.variableId}`))) {
        const [organismoId, variableId] = key.split(':');
        const [review] = await tx.select().from(digitalVerificaciones).where(eq(digitalVerificaciones.organismoId, Number(organismoId))).limit(1);
        if (review) { const variables = {...review.variables}; delete variables[variableId]; await tx.update(digitalVerificaciones).set({variables,cerradoPor:null,cerradoAt:null}).where(eq(digitalVerificaciones.organismoId, Number(organismoId))); }
      }
    });
    res.status(201).json({ inserted: validValues.length });
  } catch (error: any) {
    res.status(500).json({ error: 'No se pudo importar el archivo.' });
  }
});

app.get('/api/digital-index/cuts', async (_req, res) => {
  try {
    const rows = await db.select().from(digitalCortes).orderBy(desc(digitalCortes.fecha), desc(digitalCortes.id));
    res.json(rows);
  } catch (error: any) {
    res.status(500).json({ error: 'No se pudieron cargar los cortes.' });
  }
});

app.get('/api/digital-index/organismos/:id/extra', async (req, res) => {
  const organismoId = Number(req.params.id);
  try {
    const [tramites, visitas] = await Promise.all([
      db.select().from(digitalTramites).where(eq(digitalTramites.organismoId, organismoId)).orderBy(desc(digitalTramites.fecha), desc(digitalTramites.id)),
      db.select().from(digitalVisitas).where(eq(digitalVisitas.organismoId, organismoId)).orderBy(desc(digitalVisitas.fecha), desc(digitalVisitas.id))
    ]);
    res.json({ tramites, visitas });
  } catch (error: any) {
    res.status(500).json({ error: 'No se pudieron cargar los datos complementarios.' });
  }
});

app.post('/api/digital-index/organismos/:id/tramites', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  const organismoId = Number(req.params.id), { fecha, nativos, integrados, fueraMiCorrientes } = req.body || {};
  const { integradosLinks = [], fueraMiCorrientesLinks = [] } = req.body || {};
  const counts = [nativos, integrados, fueraMiCorrientes].map(Number);
  if (!Number.isInteger(organismoId) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '') || counts.some(n => !Number.isInteger(n) || n < 0)) return res.status(400).json({ error: 'Fecha y cantidades inválidas.' });
  const validLinks = (links:unknown) => Array.isArray(links) && links.length <= 20 && links.every((value:unknown) => {
    if (typeof value !== 'string' || value.length > 2000) return false;
    try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol); } catch { return false; }
  });
  if (!validLinks(integradosLinks) || !validLinks(fueraMiCorrientesLinks)) return res.status(400).json({ error: 'Los enlaces deben ser URLs completas http o https (máximo 20 por categoría).' });
  try {
    const [row] = await db.insert(digitalTramites).values({ organismoId, fecha, nativos: counts[0], integrados: counts[1], fueraMiCorrientes: counts[2], integradosLinks, fueraMiCorrientesLinks, usuario: req.user?.username || 'Usuario' }).returning();
    res.status(201).json(row);
  } catch (error: any) { res.status(500).json({ error: 'No se pudo guardar el detalle de trámites.' }); }
});

app.post('/api/digital-index/organismos/:id/visitas', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  const organismoId = Number(req.params.id), { fecha, observaciones } = req.body || {};
  if (!Number.isInteger(organismoId) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return res.status(400).json({ error: 'Fecha inválida.' });
  try {
    const [row] = await db.insert(digitalVisitas).values({ organismoId, fecha, observaciones: observaciones || null, usuario: req.user?.username || 'Usuario' }).returning();
    res.status(201).json(row);
  } catch (error: any) { res.status(500).json({ error: 'No se pudo guardar la visita.' }); }
});

app.post('/api/digital-index/cuts', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  const { fecha, nombre } = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '') || !nombre?.trim()) {
    return res.status(400).json({ error: 'Indicá el nombre y la fecha del corte.' });
  }
  try {
    const existingCuts = await db.select().from(digitalCortes);
    if (existingCuts.some(cut => cut.nombre.toLowerCase() === nombre.trim().toLowerCase())) {
      return res.status(409).json({ error: 'Ya existe un corte con ese nombre.' });
    }
    const [cut] = await db.transaction(async tx => {
      const [allOrgs, allObservations, statusRows] = await Promise.all([
        tx.select().from(organismos).where(eq(organismos.activo, true)),
        tx.select().from(digitalObservaciones),
        tx.select().from(digitalVariableEstados)
      ]);
      const variables = catalog as Array<{id:string;points:number;dimension:string;scale:string}>;
      const statuses = Object.fromEntries(statusRows.map(row => [row.variableId, row.estado])) as Record<string, VariableStatus>;
      if (variables.some(variable => !statuses[variable.id])) throw new Error('Faltan estados de variables');
      const scoringVariables = variables.filter(variable => countsForScore(variable.id, statuses[variable.id]));
      const variablesActivas = scoringVariables.map(variable => variable.id);
      const maximoActivo = scoringVariables.reduce((sum, variable) => sum + variable.points, 0);
      const pesosVariables = Object.fromEntries(variables.map(variable => [variable.id, variable.points]));
      const snapshot = allOrgs.map(org => {
        const latest: Record<string, typeof allObservations[number]> = {};
        for (const observation of allObservations.filter(item => item.organismoId === org.id && item.fechaObservacion <= fecha)) {
          const previous = latest[observation.variableId];
          if (isNewerObservation(observation, previous)) latest[observation.variableId] = observation;
        }
        const levels = Object.fromEntries(variables.map(variable => [variable.id, latest[variable.id]?.nivel ?? 0]));
        const { dimensionA, dimensionB, total } = scoreLevels(levels, variables, statuses);
        return { organismoId: org.id, nombre: org.nombre, niveles: levels, dimensionA, dimensionB, total };
      });
      return tx.insert(digitalCortes).values({ fecha, nombre: nombre.trim(), snapshot, variablesActivas, maximoActivo, pesosVariables, metodologiaCodigo: methodologyCode, cerradoPor: req.user?.username || 'Usuario' }).returning();
    }, { isolationLevel: 'repeatable read' });
    res.status(201).json(cut);
  } catch (error: any) {
    res.status(500).json({ error: 'No se pudo cerrar el corte.' });
  }
});

// Update Organismo (requiere autenticación con rol admin o editor)
app.put('/api/organismos/:id', requireAuth, checkRole(['admin', 'editor']), async (req: AuthRequest, res) => {
  const { id } = req.params;
  const data = req.body;

  try {
    // Sanitize data - extract only valid, updatable columns
    const allowedKeys = [
      'nombre', 'tipo', 'tieneWeb', 'enlaceWeb', 'enlaceWebGov',
      'tieneWebPropia', 'enlaceWebPropia', 'guiaTramites', 'enlaceGuia',
      'qTramitesGuia', 'tramitesOnline', 'enlaceTramitesOnline', 'qTramitesOnline',
      'iniciarTramOnline', 'enlaceIniciarTramOnline', 'qIniciarTramOnline',
      'expedienteDigital', 'usaIA', 'chatbot', 'turnosOnline', 'enlaceTurnosOnline',
      'seguimientoTramites', 'atencionDigital', 'capacitacion', 'capacitacionDigital',
      'fuente', 'nivelConfianza', 'completitud',
      'firmaDigital', 'analisisProcesos', 'tieneDoco', 'usaSiif',
      'tramitesMiCorrientes', 'resenaSiif', 'resenaFirma', 'resenaIa', 'chatbotResena',
      'updatedAt'
    ];

    const updateFields: any = {};
    for (const key of allowedKeys) {
      if (data[key] !== undefined) {
        // Handle conversion of empty strings to null for text fields
        if (typeof data[key] === 'string' && data[key].trim() === '') {
          updateFields[key] = null;
        } else {
          updateFields[key] = data[key];
        }
      }
    }

    updateFields.updatedAt = new Date();

    const updatedResult = await db.update(organismos)
      .set(updateFields)
      .where(eq(organismos.id, Number(id)))
      .returning();

    if (updatedResult.length === 0) {
      return res.status(404).json({ error: "Organismo not found" });
    }

    // Registrar en el historial de cambios de forma local
    try {
      await db.insert(indicadoresHistory).values({
        organismoId: Number(id),
        userId: req.user?.username || 'Usuario Desconocido',
        snapshot: JSON.stringify(updatedResult[0])
      });
      console.log("History log saved for organism:", id);
    } catch (e) {
      console.error("Falló el registro de historial.");
    }

    const formatted = {
      ...updatedResult[0],
      qTramitesGuia: Number(updatedResult[0].qTramitesGuia)
    };
    res.json(formatted);
  } catch (error: any) {
    console.error("Falló la actualización.");
    res.status(500).json({ error: 'No se pudo completar la operación.' });
  }
});

// GET History of a single organism
app.get('/api/organismos/:id/history', requireAuth, checkRole(['admin', 'editor']), async (req, res) => {
  const { id } = req.params;
  try {
    const history = await db.select()
      .from(indicadoresHistory)
      .where(eq(indicadoresHistory.organismoId, Number(id)));
    
    // Sort in memory to avoid needing desc import if preferred, but we will sort it desc by date
    history.sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return dateB - dateA;
    });

    res.json(history);
  } catch (error: any) {
    res.status(500).json({ error: 'No se pudo completar la operación.' });
  }
});

// GET general history across all organisms
app.get('/api/history', requireAuth, checkRole(['admin', 'editor']), async (req, res) => {
  try {
    const history = await db.select().from(indicadoresHistory);
    const allOrgs = await db.select().from(organismos);

    // Map organism names for fast lookup
    const orgsMap = allOrgs.reduce((acc: any, o) => {
      acc[o.id] = o.nombre;
      return acc;
    }, {});

    const enriched = history.map(item => ({
      ...item,
      organismoNombre: orgsMap[item.organismoId] || 'Desconocido'
    }));

    // Sort descending by date
    enriched.sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return dateB - dateA;
    });

    res.json(enriched);
  } catch (error: any) {
    res.status(500).json({ error: 'No se pudo completar la operación.' });
  }
});


// Configure Vite middleware in development or serve static build files in production
async function startServer() {
  // Ensure database is seeded on start
  await initializePilot();

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const bindHost=process.env.IMI_BIND_HOST||'127.0.0.1';
  if(!['127.0.0.1','0.0.0.0'].includes(bindHost))throw new Error('Dirección de escucha inválida');
  app.listen(PORT, bindHost, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
