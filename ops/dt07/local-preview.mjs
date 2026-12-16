// Local frontend with live production data. Data changes are blocked.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');
const source = 'https://appimi.corrientes.gob.ar/imi-activos';
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '8kb' }));
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

async function proxy(req, res) {
  try {
    const headers = {};
    if (req.headers.authorization) headers.authorization = req.headers.authorization;
    if (req.method === 'POST') headers['content-type'] = 'application/json';
    const response = await fetch(source + req.originalUrl, {
      method: req.method,
      headers,
      ...(req.method === 'POST' ? { body: JSON.stringify(req.body ?? {}) } : {}),
    });
    const data = await response.arrayBuffer();
    res.status(response.status)
      .type(response.headers.get('content-type') || 'application/json')
      .send(Buffer.from(data));
  } catch {
    res.status(502).json({ error: 'La fuente de datos no responde.' });
  }
}

app.get('/api/organismos', async (req, res) => {
  try {
    const response = await fetch(source + req.originalUrl);
    if (!response.ok) return res.status(response.status).json({ error: 'No se pudo leer el padrón actual.' });
    const rows = await response.json();
    const revised = rows.map(org => ({ ...org, activo: org.nombre === 'Lotería Correntina' ? false : org.activo ?? true }));
    const additions = [
      { id: -1, nombre: 'Jefatura de Policía', tipo: 'Organismo', activo: true },
      { id: -2, nombre: 'Ministerio de Ciencia y Tecnología', tipo: 'Ministerio', activo: true }
    ].filter(candidate => !revised.some(org => org.nombre === candidate.nombre));
    res.json([...revised, ...additions]);
  } catch {
    res.status(502).json({ error: 'La fuente de datos no responde.' });
  }
});

app.get('/api/digital-index/verifications', async (req, res) => {
  try {
    const response = await fetch(source + req.originalUrl, {
      headers: req.headers.authorization ? { authorization: req.headers.authorization } : {},
    });
    if (!response.ok) return res.status(response.status).json(await response.json());
    const summary = await response.json();
    const rows = summary.rows.filter(row => row.organismoId !== 18);
    res.json({ ...summary, rows, total: 42, closed: rows.filter(row => row.cerradoAt).length, cleanupReady: false });
  } catch {
    res.status(502).json({ error: 'La fuente de datos no responde.' });
  }
});

app.get('/api/*', proxy);
app.post('/api/auth/login', proxy);
app.all('/api/*', (_req, res) => res.status(403).json({ error: 'Vista local de solo lectura: los cambios de datos están deshabilitados.' }));

app.use(express.static(dist, { index: false }));
app.get('*', (_req, res) => {
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const banner = '<div style="position:sticky;top:0;z-index:9999;background:#fff3cd;color:#593f00;padding:9px 18px;font:600 13px system-ui;text-align:center">Vista local · datos actuales y padrón propuesto (2 altas, 1 baja) · solo lectura</div>';
  res.type('html').send(html.replace('<div id="root">', banner + '<div id="root">'));
});

app.listen(3002, '127.0.0.1', () => console.log('Vista local con datos actuales: http://localhost:3002'));
