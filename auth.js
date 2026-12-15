// Acceso con una única contraseña para el salón.
// La sesión viaja en una cookie HttpOnly firmada con HMAC; no hay usuarios ni base de datos.

const crypto = require('crypto');
const express = require('express');

const COOKIE_NAME = 'salon_sesion';
const SESSION_SECONDS = 90 * 24 * 60 * 60;
const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 4096;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const cut = part.indexOf('=');
    if (cut < 0) continue;
    const key = part.slice(0, cut).trim();
    if (!key) continue;
    let value = part.slice(cut + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      value = '';
    }
    out[key] = value;
  }
  return out;
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loginPage({ error = '', password = '' } = {}) {
  const errorBlock = error
    ? `<p class="error" role="alert">${esc(error)}</p>`
    : '';
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#12281f">
  <meta name="robots" content="noindex">
  <title>Salón · Entrar</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    html, body { margin: 0; }
    body {
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 24px 16px;
      font-family: "Segoe UI", "Helvetica Neue", sans-serif;
      color: #f3e6c8;
      background-color: #12281f;
      background-image:
        radial-gradient(rgba(255, 255, 255, .045) 0.6px, transparent 0.6px),
        radial-gradient(980px 520px at 50% -12%, rgba(47, 122, 86, .5), transparent 56%),
        radial-gradient(640px 380px at 110% 110%, rgba(0, 0, 0, .38), transparent 50%);
      background-size: 3px 3px, auto, auto;
    }
    main { width: min(380px, 100%); text-align: center; }
    .eyebrow {
      margin: 0 0 6px;
      text-transform: uppercase;
      letter-spacing: .16em;
      font-size: 12px;
      color: #e8c36a;
    }
    h1 {
      margin: 0 0 8px;
      font-family: Georgia, "Times New Roman", serif;
      font-size: 64px;
      line-height: .9;
    }
    .lede { margin: 0 0 24px; color: #b7c6bb; line-height: 1.45; }
    form {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 18px;
      text-align: left;
      background: rgba(0, 0, 0, .2);
      border-radius: 18px;
    }
    label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: #b7c6bb; }
    input {
      width: 100%;
      min-height: 52px;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid rgba(243, 230, 200, .22);
      background: rgba(0, 0, 0, .28);
      color: #f3e6c8;
      font: inherit;
      font-size: 18px;
    }
    input:focus-visible { outline: 2px solid #e8c36a; outline-offset: 2px; }
    button {
      min-height: 52px;
      border: 0;
      border-radius: 14px;
      padding: 12px 16px;
      background: linear-gradient(180deg, #f0d388, #c79f45);
      color: #2a1c08;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .error {
      margin: 0 0 16px;
      padding: 10px 12px;
      border-radius: 12px;
      background: rgba(165, 40, 40, .28);
      border: 1px solid rgba(255, 140, 140, .35);
      color: #ffd7d7;
      font-size: 14px;
      text-align: center;
    }
    .fine { margin: 18px 0 0; color: #b7c6bb; font-size: 13px; }
  </style>
</head>
<body>
  <main>
    <p class="eyebrow">Bingo, baraja y palabras</p>
    <h1>Salón</h1>
    <p class="lede">Escribe la contraseña de la familia para entrar.</p>
    ${errorBlock}
    <form method="post" action="/login">
      <label for="password">Contraseña
        <input id="password" name="password" type="password" autocomplete="current-password"
          required autofocus value="${esc(password)}">
      </label>
      <button type="submit">Entrar</button>
    </form>
    <p class="fine">Solo para jugar en familia.</p>
  </main>
</body>
</html>`;
}

function createAuth({ password, secret, cookieSecure = false }) {
  const passwordHash = sha256(password);
  const signingKey = crypto.createHash('sha256').update(String(secret)).digest();
  const failures = new Map();

  function sign(value) {
    return crypto.createHmac('sha256', signingKey).update(value).digest('base64url');
  }

  function makeToken(now = Date.now()) {
    const expires = now + SESSION_SECONDS * 1000;
    return `${expires}.${sign(String(expires))}`;
  }

  function verifyToken(token) {
    if (typeof token !== 'string') return false;
    const cut = token.indexOf('.');
    if (cut < 1) return false;
    const expiresRaw = token.slice(0, cut);
    const given = Buffer.from(token.slice(cut + 1));
    const expected = Buffer.from(sign(expiresRaw));
    if (given.length !== expected.length) return false;
    if (!crypto.timingSafeEqual(given, expected)) return false;
    const expires = Number(expiresRaw);
    return Number.isFinite(expires) && expires > Date.now();
  }

  function isAuthenticated(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    return verifyToken(token);
  }

  function cookieHeader(value, maxAge) {
    const bits = [
      `${COOKIE_NAME}=${value}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${maxAge}`,
    ];
    if (cookieSecure) bits.push('Secure');
    return bits.join('; ');
  }

  function clientKey(req) {
    return (req.socket && req.socket.remoteAddress) || 'unknown';
  }

  function failuresLeft(req) {
    const entry = failures.get(clientKey(req));
    if (!entry) return MAX_FAILURES;
    if (entry.resetAt <= Date.now()) {
      failures.delete(clientKey(req));
      return MAX_FAILURES;
    }
    return Math.max(0, MAX_FAILURES - entry.count);
  }

  function recordFailure(req) {
    const key = clientKey(req);
    const now = Date.now();
    const entry = failures.get(key);
    if (!entry || entry.resetAt <= now) failures.set(key, { count: 1, resetAt: now + FAILURE_WINDOW_MS });
    else entry.count += 1;
  }

  for (const [key, entry] of failures) {
    if (entry.resetAt <= Date.now()) failures.delete(key);
  }
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of failures) {
      if (entry.resetAt <= now) failures.delete(key);
    }
  }, 5 * 60 * 1000);
  if (typeof cleanup.unref === 'function') cleanup.unref();

  const router = express.Router();

  // El healthcheck de Docker no necesita sesión.
  router.get('/healthz', (_req, res) => {
    res.type('text/plain').status(200).send('ok');
  });

  router.get('/login', (req, res) => {
    if (isAuthenticated(req)) return res.redirect('/');
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(loginPage());
  });

  router.post('/login', express.urlencoded({ extended: false, limit: MAX_BODY_BYTES }), (req, res) => {
    const given = req.body && typeof req.body.password === 'string' ? req.body.password : '';
    const left = failuresLeft(req);
    if (left <= 0) {
      res.setHeader('Retry-After', String(Math.ceil(FAILURE_WINDOW_MS / 1000)));
      return res.status(429).type('html').send(loginPage({
        error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.',
      }));
    }
    const ok = given.length > 0 && crypto.timingSafeEqual(sha256(given), passwordHash);
    if (!ok) {
      recordFailure(req);
      res.setHeader('Cache-Control', 'no-store');
      const remaining = left - 1;
      return res.status(401).type('html').send(loginPage({
        error: remaining > 0
          ? `Contraseña incorrecta. Te quedan ${remaining} intentos.`
          : 'Demasiados intentos. Espera unos minutos y vuelve a probar.',
      }));
    }
    failures.delete(clientKey(req));
    res.setHeader('Set-Cookie', cookieHeader(makeToken(), SESSION_SECONDS));
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(303, '/');
  });

  router.post('/logout', (_req, res) => {
    res.setHeader('Set-Cookie', cookieHeader('', 0));
    res.redirect(303, '/login');
  });

  // Todo lo demás (web, API y descarga del cliente de Socket.IO) exige sesión.
  function middleware(req, res, next) {
    if (isAuthenticated(req)) return next();
    if (req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/socket.io/')) {
      return res.redirect('/login');
    }
    return res.status(401).json({ ok: false, error: 'No autorizado' });
  }

  function socketMiddleware(socket, next) {
    const token = parseCookies(socket.handshake.headers.cookie)[COOKIE_NAME];
    if (verifyToken(token)) return next();
    return next(new Error('unauthorized'));
  }

  return { router, middleware, socketMiddleware, isAuthenticated, makeToken };
}

module.exports = { createAuth, parseCookies, COOKIE_NAME };
