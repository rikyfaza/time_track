const path = require('path');
const express = require('express');
const { loadEnv } = require('./lib/env');
const { requireAuth, requireAuthPage, resolveRequestUser } = require('./middleware/auth');
const apiRouter = require('./routes/api');

loadEnv();

const app = express();
const publicDir = path.join(__dirname, 'public');

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

app.use('/api', apiRouter);
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan' });
});

app.get('/styles.css', (req, res) => {
  res.sendFile(path.join(publicDir, 'styles.css'));
});

app.get('/login-image.png', (req, res) => {
  res.sendFile(path.join(publicDir, 'login-image.png'));
});

app.get('/login', async (req, res, next) => {
  try {
    const user = await resolveRequestUser(req);
    if (user) return res.redirect('/');
    return res.sendFile(path.join(publicDir, 'login.html'));
  } catch (err) {
    return next(err);
  }
});

app.get('/login.html', (req, res) => {
  res.redirect('/login');
});

app.get(['/', '/index.html'], requireAuthPage, (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.get('/app.js', requireAuth, (req, res) => {
  res.sendFile(path.join(publicDir, 'app.js'));
});

app.use(requireAuthPage, express.static(publicDir));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'JSON tidak valid' });
  }
  const status = err.status || 500;
  if (status >= 500 && !err.expose) console.error(err);
  const message = err.expose || status < 500 || process.env.NODE_ENV !== 'production'
    ? err.message
    : 'Terjadi kesalahan pada server';
  res.status(status).json({ error: message });
});

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`Sprint Tracker berjalan di http://localhost:${port}`);
  });
}

module.exports = app;
