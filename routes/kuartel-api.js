// Cliente de la API de jugadores de El Kuartel (partner). La clave solo se lee del entorno del servidor.
const DEFAULT_URL = 'https://elkuartel.com/api/partner/players';

// Acepta la respuesta como lista directa o dentro de un campo (players, data, items)
function extractList(data) {
  if (Array.isArray(data)) return data;
  for (const key of ['players', 'data', 'items', 'results']) {
    if (data && Array.isArray(data[key])) return data[key];
  }
  return [];
}

// Normaliza cada jugador a { sub, nickname, email } aceptando los nombres de campo más habituales
function normalizePlayers(list) {
  return list
    .map((p) => ({
      sub: String(p.sub ?? p.id ?? p.player_id ?? '').trim(),
      nickname: String(p.nickname ?? p.nick ?? p.username ?? p.name ?? '').trim().slice(0, 60),
      email: typeof p.email === 'string' && p.email.includes('@') ? p.email.trim().toLowerCase() : null,
    }))
    .filter((p) => p.sub);
}

// Devuelve los jugadores o lanza error si no hay clave o la API falla
async function fetchPlayers() {
  // Se limpia la clave por si se pegó con espacios, saltos de línea o comillas en el panel de Vercel
  const key = (process.env.EL_KUARTEL_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!key) throw new Error('Falta EL_KUARTEL_API_KEY en el servidor');
  const url = process.env.EL_KUARTEL_PLAYERS_URL || DEFAULT_URL;
  const r = await fetch(url, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      'User-Agent': 'LaMatriz/1.0 (+https://elkuartel.com)',
    },
    signal: AbortSignal.timeout(10000),
  });
  const messages = {
    401: 'La clave de la API de El Kuartel no es válida o está revocada',
    403: 'La clave existe pero no tiene permiso para listar los miembros del club. Pide a El Kuartel que revisen los permisos de la clave',
    429: 'Demasiadas consultas a El Kuartel (máximo 60 por minuto). Espera un minuto',
    500: 'Fallo interno de El Kuartel',
  };
  if (!r.ok) {
    // Fragmento de la respuesta para diagnosticar, sin la clave
    const body = (await r.text().catch(() => '')).replace(key, '***').slice(0, 160);
    throw new Error(`${messages[r.status] || `La API de El Kuartel respondió ${r.status}`}${body ? ` · ${body}` : ''}`);
  }
  return normalizePlayers(extractList(await r.json()));
}

module.exports = { fetchPlayers, normalizePlayers, extractList };
