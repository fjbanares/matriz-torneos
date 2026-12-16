// Acceso con El Kuartel: inicio de sesión (PKCE, state, nonce) y callback en /callback.
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { issueSession } = require('../auth');
const {
  ssoConfig, ssoEnabled, randomToken, pkcePair, safeNext, verifyJwt, usernameBase,
} = require('../sso/oidc');

const router = express.Router();
const TX_COOKIE = 'sso_tx';
const TX_MINUTES = 10;
const txCookieOpts = {
  httpOnly: true,
  sameSite: 'lax', // el navegador vuelve de El Kuartel con una navegación de nivel superior
  secure: process.env.NODE_ENV === 'production',
  maxAge: TX_MINUTES * 60 * 1000,
};

let jwksCache = null;
let jwksAt = 0;
async function getJwks(issuer, force = false) {
  if (!force && jwksCache && Date.now() - jwksAt < 60 * 60 * 1000) return jwksCache;
  const r = await fetch(`${issuer}/.well-known/jwks.json`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('JWKS no disponible');
  jwksCache = await r.json();
  jwksAt = Date.now();
  return jwksCache;
}

// Estado de configuración para la pantalla de login (no expone secretos)
router.get('/status', (req, res) => res.json({ enabled: ssoEnabled() }));

// Paso 1: redirige a El Kuartel con PKCE, state y nonce
router.get('/login', (req, res) => {
  if (!ssoEnabled()) return res.status(503).json({ error: 'El acceso con El Kuartel no está configurado' });
  const c = ssoConfig();
  const { verifier, challenge } = pkcePair();
  const state = randomToken(24);
  const nonce = randomToken(24);
  const next = safeNext(req.query.next);
  const tx = jwt.sign({ state, nonce, verifier, next }, process.env.JWT_SECRET, { expiresIn: `${TX_MINUTES}m` });
  res.cookie(TX_COOKIE, tx, txCookieOpts);
  const url = new URL(`${c.issuer}/oauth/authorize`);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    scope: 'openid email', // openid y email; no pedir profile ni phone
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return res.redirect(url.toString());
});

// Crea un usuario SSO con un nombre de usuario libre; la contraseña es aleatoria y no se puede usar
// El email solo se guarda si no lo usa ya otra cuenta (el correo es único)
async function emailFree(email) {
  if (!email) return null;
  const { rows } = await pool.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email]);
  return rows.length ? null : email;
}

async function createSsoUser(sub, nickname, email = null) {
  const base = usernameBase(nickname || 'jugador');
  const hash = await bcrypt.hash(randomToken(32), 10);
  const mail = await emailFree(email);
  for (let i = 0; i < 50; i += 1) {
    const candidate = i === 0 ? base : `${base.slice(0, 30 - String(i + 1).length - 1)}_${i + 1}`;
    try {
      const { rows } = await pool.query(
        `INSERT INTO users (username, password_hash, role, must_change_password, source, sso_sub, display_name, email)
         VALUES ($1, $2, 'user', false, 'sso', $3, $4, $5)
         RETURNING id, username, role, token_version, active`,
        [candidate, hash, sub, nickname || null, mail]
      );
      return rows[0];
    } catch (err) {
      if (err.code !== '23505') throw err; // solo se reintenta si el nombre ya existe
    }
  }
  throw new Error('No se pudo asignar un nombre de usuario');
}

// Paso 2: El Kuartel devuelve a /callback con code (o con error)
async function callback(req, res) {
  const fail = (code) => {
    res.clearCookie(TX_COOKIE);
    return res.redirect(`/?sso_error=${encodeURIComponent(code)}`);
  };
  if (!ssoEnabled()) return fail('no_configurado');
  if (req.query.error) return fail(req.query.error === 'access_denied' ? 'access_denied' : 'token_error');

  let tx;
  try {
    tx = jwt.verify(req.cookies?.[TX_COOKIE] || '', process.env.JWT_SECRET);
  } catch {
    return fail('sesion_caducada');
  }
  if (!req.query.code || req.query.state !== tx.state) return fail('estado_invalido');

  const c = ssoConfig();
  let tokens;
  try {
    const tokenRes = await fetch(`${c.issuer}/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${encodeURIComponent(c.clientId)}:${encodeURIComponent(c.clientSecret)}`).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(req.query.code),
        redirect_uri: c.redirectUri,
        code_verifier: tx.verifier,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (tokenRes.status === 403) return fail('sin_plan'); // sin plan fundador al canjear el código
    if (!tokenRes.ok) return fail('token_error');
    tokens = await tokenRes.json();
  } catch {
    return fail('token_error');
  }

  // Valida ID token (con nonce) y token de acceso; si cambió la clave, se reintenta con el JWKS actualizado
  let idClaims;
  let access;
  try {
    const check = (jwks) => ({
      id: verifyJwt(tokens.id_token, jwks, { issuer: c.issuer, audience: c.clientId, nonce: tx.nonce }),
      access: verifyJwt(tokens.access_token, jwks, { issuer: c.issuer }),
    });
    let result;
    try {
      result = check(await getJwks(c.issuer));
    } catch (err) {
      if (!/clave de firma/.test(err.message)) throw err;
      result = check(await getJwks(c.issuer, true));
    }
    idClaims = result.id;
    access = result.access;
  } catch {
    return fail('token_invalido');
  }

  const sub = idClaims.sub;
  if (!sub) return fail('token_invalido');
  // El email viene en el ID token si el jugador lo acepta; se guarda para comunicaciones
  const email = typeof idClaims.email === 'string' && idClaims.email.includes('@') && idClaims.email_verified !== false
    ? idClaims.email.trim().toLowerCase()
    : null;
  const nickname = String(access.nickname || '').trim().slice(0, 60);

  try {
    const { rows } = await pool.query(
      'SELECT id, username, role, token_version, active FROM users WHERE sso_sub = $1',
      [sub]
    );
    let user = rows[0];
    if (user) {
      if (!user.active) return fail('cuenta_desactivada');
      // El nick puede cambiar en El Kuartel: se actualiza en cada inicio de sesión
      await pool.query(
        "UPDATE users SET display_name = COALESCE(NULLIF($2, ''), display_name) WHERE id = $1",
        [user.id, nickname]
      );
      const mail = await emailFree(email);
      if (mail) await pool.query('UPDATE users SET email = $2 WHERE id = $1 AND email IS NULL', [user.id, mail]);
    } else {
      user = await createSsoUser(sub, nickname, email);
    }
    res.clearCookie(TX_COOKIE);
    issueSession(res, user);
    return res.redirect(safeNext(tx.next));
  } catch {
    return fail('error_interno');
  }
}

module.exports = { router, callback, createSsoUser };
