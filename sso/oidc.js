// Utilidades OIDC para el acceso con El Kuartel (OpenID Connect sobre OAuth 2.1 con PKCE).
const crypto = require('crypto');

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const randomToken = (bytes = 32) => b64url(crypto.randomBytes(bytes));

// PKCE (S256): el desafío es base64url(SHA-256(verificador))
const challengeOf = (verifier) => b64url(crypto.createHash('sha256').update(verifier).digest());
function pkcePair() {
  const verifier = randomToken(48);
  return { verifier, challenge: challengeOf(verifier) };
}

// Configuración desde el entorno. Si falta algo, el acceso con El Kuartel queda desactivado.
function ssoConfig() {
  return {
    issuer: (process.env.SSO_ISSUER || '').replace(/\/$/, ''),
    clientId: process.env.SSO_CLIENT_ID || '',
    clientSecret: process.env.SSO_CLIENT_SECRET || '',
    redirectUri: `${(process.env.APP_URL || '').replace(/\/$/, '')}/callback`,
  };
}
function ssoEnabled() {
  const c = ssoConfig();
  return Boolean(c.issuer && c.clientId && c.clientSecret && process.env.APP_URL);
}

// Redirección tras el login: solo rutas internas de la aplicación, nunca sitios externos
function safeNext(next) {
  if (typeof next !== 'string' || next.length === 0 || next.length > 300) return '/';
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/';
  return next;
}

// Valida un JWT firmado con ES256 (sin librerías externas).
// Comprueba algoritmo, firma con la clave del JWKS, emisor, audiencia (opcional), caducidad y nonce (opcional).
function verifyJwt(token, jwks, opts) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('token mal formado');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (header.alg !== 'ES256') throw new Error('algoritmo no permitido');
  const keys = (jwks.keys || []).filter(
    (k) => k.kty === 'EC' && k.crv === 'P-256' && (!header.kid || k.kid === header.kid)
  );
  if (keys.length !== 1) throw new Error('clave de firma no encontrada');
  const key = crypto.createPublicKey({ key: keys[0], format: 'jwk' });
  const valid = crypto.verify(
    'sha256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    { key, dsaEncoding: 'ieee-p1363' },
    Buffer.from(parts[2], 'base64url')
  );
  if (!valid) throw new Error('firma no válida');
  if (payload.iss !== opts.issuer) throw new Error('emisor no válido');
  if (opts.audience) {
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(opts.audience)) throw new Error('audiencia no válida');
  }
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp + 60 < now) throw new Error('token caducado');
  if (opts.nonce !== undefined && payload.nonce !== opts.nonce) throw new Error('nonce no válido');
  return payload;
}

// Nombre de usuario base a partir del nick de El Kuartel (3-30 caracteres permitidos por la aplicación)
function usernameBase(nick) {
  let s = String(nick || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // quita tildes y diacríticos (ñ -> n, ç -> c)
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 30);
  if (s.length < 3) s = `jugador_${s}`.slice(0, 30);
  return s;
}

module.exports = {
  b64url, randomToken, challengeOf, pkcePair, ssoConfig, ssoEnabled, safeNext, verifyJwt, usernameBase,
};
