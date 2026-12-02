'use strict';

const express = require('express');
const { Pool } = require('pg');

const PORT = Number(process.env.PORT || 3000);

// All connection details come from environment variables (set by Docker Compose).
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

pool.on('error', (err) => console.error('Unexpected database error:', err.message));

const app = express();
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '10kb' }));
app.use(express.json({ limit: '10kb' }));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const wantsJson = (req) =>
  Boolean(req.is('application/json')) || (req.get('accept') || '').includes('application/json');

// Health check: confirms the API can reach PostgreSQL
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

// Contact form: validate and store the message
app.post('/api/contact', async (req, res) => {
  const body = req.body || {};
  const name = String(body.name ?? '').trim();
  const email = String(body.email ?? '').trim();
  const message = String(body.message ?? '').trim();

  const valid =
    name.length > 0 && name.length <= 100 &&
    email.length <= 254 && EMAIL_RE.test(email) &&
    message.length > 0 && message.length <= 2000;

  if (!valid) {
    return wantsJson(req)
      ? res.status(400).json({ error: 'Invalid input' })
      : res.redirect(303, '/#contact-error');
  }

  try {
    await pool.query(
      'INSERT INTO contact_messages (name, email, message) VALUES ($1, $2, $3)',
      [name, email, message]
    );
    return wantsJson(req)
      ? res.status(201).json({ status: 'saved' })
      : res.redirect(303, '/#contact-success');
  } catch (err) {
    console.error('Insert failed:', err.message);
    return wantsJson(req)
      ? res.status(500).json({ error: 'Could not save message' })
      : res.redirect(303, '/#contact-error');
  }
});

// Create the table on startup; retry while PostgreSQL is still starting
async function initSchema() {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS contact_messages (
          id         SERIAL PRIMARY KEY,
          name       VARCHAR(100) NOT NULL,
          email      VARCHAR(254) NOT NULL,
          message    TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      console.log('Database ready.');
      return;
    } catch (err) {
      console.log(`Database not ready (${attempt}/30): ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  console.error('Could not connect to the database. Exiting.');
  process.exit(1);
}

initSchema().then(() => {
  const server = app.listen(PORT, () => console.log(`API listening on port ${PORT}`));

  process.on('SIGTERM', () => {
    server.close(() => pool.end().then(() => process.exit(0)));
  });
});
