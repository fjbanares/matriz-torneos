const express = require('express');
const { pool } = require('../db');
const { parseId } = require('../auth');
const { GAMES, DISPOSITIONS, MIN_PLAYERS, MAX_PLAYERS } = require('../config');
const { validateTournamentInput, validateState } = require('../validate');
const { replaceState } = require('../store');
const { isBcpEventUrl } = require('../validate');
const { fetchEvent, BcpError } = require('../bcp/fetch');
const { sanitizeBcpEvent } = require('../validate');
const { buildExplainPrompt } = require('../ai/prompt');
const { computePlan, visibleState } = require('../ai/engine');
const { computeSigmarPlan } = require('../ai/engine-sigmar');
const { shareEmail } = require('../mail/templates');
const { buildTemplate } = require('./matrix-xlsx-template');
const { applyImport } = require('./matrix-xlsx-import');
const { sendMail } = require('../mail/brevo');
const { fetchPlayers } = require('./kuartel-api');
const { createSsoUser } = require('./sso');
const { callOpenRouter, parseJsonAnswer } = require('../ai/openrouter');
const { buildFromImport, summarize } = require('../bcp/normalize');

// Montado en /api/tournaments con requireAuth. Cada usuario solo accede a sus torneos.
const router = express.Router();

const summary = (t) => ({
  id: t.id,
  title: t.name,
  teamName: t.team_name,
  game: t.game,
  gameLabel: GAMES[t.game]?.label ?? t.game,
  playersPerTeam: t.players_per_team,
  matrixCount: t.matrix_count,
  createdAt: t.created_at,
  isOwner: !!t.is_owner,
  ownerName: t.owner_name ?? null,
});

// Acceso a un torneo: propietario o editor compartido. Devuelve null si no tiene acceso.
async function accessTo(id, user) {
  const { rows } = await pool.query(
    `SELECT t.*, (t.owner_id = $2) AS is_owner,
            COALESCE(u.display_name, u.username) AS owner_name
     FROM tournaments t
     JOIN users u ON u.id = t.owner_id
     WHERE t.id = $1 AND (t.owner_id = $2 OR EXISTS (
       SELECT 1 FROM tournament_members m WHERE m.tournament_id = t.id AND m.user_id = $2))`,
    [id, user.id]
  );
  if (!rows[0]) return null;
  return { t: rows[0], isOwner: rows[0].is_owner };
}

// ---------- Catálogo ----------

router.get('/meta', (req, res) => {
  res.json({
    games: Object.entries(GAMES).map(([key, g]) => ({ key, label: g.label, available: g.available, factions: g.factions, dispositions: g.dispositions !== false, suggestBy: g.suggestBy ?? null })),
    dispositions: DISPOSITIONS,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
  });
});

// ---------- Torneos ----------

router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT t.*, (SELECT COUNT(*)::int FROM matrices m WHERE m.tournament_id = t.id) AS matrix_count,
            (t.owner_id = $1) AS is_owner,
            COALESCE(u.display_name, u.username) AS owner_name
     FROM tournaments t
     JOIN users u ON u.id = t.owner_id
     WHERE t.owner_id = $1 OR EXISTS (
       SELECT 1 FROM tournament_members m WHERE m.tournament_id = t.id AND m.user_id = $1)
     ORDER BY t.created_at DESC`,
    [req.user.id]
  );
  res.json({ tournaments: rows.map(summary) });
});

router.post('/', async (req, res) => {
  const v = validateTournamentInput(req.body ?? {});
  if (v.error) return res.status(400).json({ error: v.error });
  const { name, teamName, game, playersPerTeam, link } = v.value;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO tournaments (owner_id, name, team_name, game, setup_mode, link, players_per_team)
       VALUES ($1, $2, $3, $4, 'manual', $5, $6) RETURNING id`,
      [req.user.id, name, teamName, game, link, playersPerTeam]
    );
    await client.query(
      `INSERT INTO tournament_players (tournament_id, slot)
       SELECT $1, generate_series(0, $2::int - 1)`,
      [rows[0].id, playersPerTeam]
    );
    await client.query('COMMIT');
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// Estado completo del torneo: jugadores propios y todas sus matrices
async function loadState(id, access) {
  const t = access.t;

  const n = t.players_per_team;
  const [players, matrices] = await Promise.all([
    pool.query('SELECT slot, name, faction, disposition FROM tournament_players WHERE tournament_id = $1', [id]),
    pool.query('SELECT id, position, rival_name FROM matrices WHERE tournament_id = $1 ORDER BY position', [id]),
  ]);

  const mids = matrices.rows.map((m) => m.id);
  const empty = { rows: [] };
  const [rivals, rowFlags, cells, mapFlags] = mids.length
    ? await Promise.all([
        pool.query('SELECT matrix_id, slot, name, faction, disposition, hidden, list_text, list_url FROM matrix_rivals WHERE matrix_id = ANY($1::int[])', [mids]),
        pool.query('SELECT matrix_id, slot, hidden FROM matrix_rows WHERE matrix_id = ANY($1::int[])', [mids]),
        pool.query('SELECT matrix_id, row_slot, col_slot, score FROM matrix_cells WHERE matrix_id = ANY($1::int[])', [mids]),
        pool.query('SELECT matrix_id, row_slot, col_slot FROM matrix_map_flags WHERE matrix_id = ANY($1::int[])', [mids]),
      ])
    : [empty, empty, empty, empty];

  const slotList = Array.from({ length: n }, (_, s) => s);
  const own = slotList.map((s) => {
    const p = players.rows.find((r) => r.slot === s);
    return { name: p?.name ?? '', faction: p?.faction ?? '', disposition: p?.disposition ?? '' };
  });

  const out = matrices.rows.map((m) => {
    const rv = rivals.rows.filter((r) => r.matrix_id === m.id);
    const rw = rowFlags.rows.filter((r) => r.matrix_id === m.id);
    const cl = cells.rows.filter((c) => c.matrix_id === m.id);
    const mf = mapFlags.rows.filter((f) => f.matrix_id === m.id);

    const grid = slotList.map(() => Array(n).fill(null));
    cl.forEach((c) => { grid[c.row_slot][c.col_slot] = c.score; });
    const mapGrid = slotList.map(() => Array(n).fill(false));
    mf.forEach((f) => { mapGrid[f.row_slot][f.col_slot] = true; });

    return {
      id: m.id,
      rivalName: m.rival_name,
      rivals: slotList.map((s) => {
        const r = rv.find((x) => x.slot === s);
        return { name: r?.name ?? '', faction: r?.faction ?? '', disposition: r?.disposition ?? '', listText: r?.list_text ?? '', listUrl: r?.list_url ?? null };
      }),
      hiddenCols: slotList.map((s) => rv.find((x) => x.slot === s)?.hidden ?? false),
      hiddenRows: slotList.map((s) => rw.find((x) => x.slot === s)?.hidden ?? false),
      cells: grid,
      mapCells: mapGrid,
    };
  });

  return {
    id: t.id,
    title: t.name,
    teamName: t.team_name,
    game: t.game,
    gameLabel: GAMES[t.game]?.label ?? t.game,
    playersPerTeam: n,
    own,
    matrices: out,
    version: t.version,
    isOwner: access.isOwner,
    ownerName: t.owner_name,
  };
}

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Identificador no válido' });

  const access = await accessTo(id, req.user);
  if (!access) return res.status(404).json({ error: 'Torneo no encontrado' });
  res.json(await loadState(id, access));
});

// Exporta el torneo a XLSX: una hoja por equipo rival
router.get('/:id/xlsx/export', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Identificador no válido' });
  const access = await accessTo(id, req.user);
  if (!access) return res.status(404).json({ error: 'Torneo no encontrado' });
  const state = await loadState(id, access);
  const file = buildTemplate({ ...state, id });
  const base = String(state.title || 'torneo').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'torneo';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  res.send(file);
});

// Lee una plantilla rellena y devuelve el estado con los cambios válidos y el informe (no guarda nada)
router.post('/:id/xlsx/import', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Identificador no válido' });
  const access = await accessTo(id, req.user);
  if (!access) return res.status(404).json({ error: 'Torneo no encontrado' });
  const b64 = typeof req.body?.file === 'string' ? req.body.file.replace(/^data:.*;base64,/, '') : '';
  if (!b64) return res.status(400).json({ error: 'Elige un fichero XLSX' });
  const buffer = Buffer.from(b64, 'base64');
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) return res.status(400).json({ error: 'El fichero no es válido (máximo 2 MB)' });
  let XLSX;
  try { XLSX = require('xlsx'); } catch { return res.status(500).json({ error: 'Falta la librería de hojas de cálculo en el servidor' }); }
  try {
    const state = await loadState(id, access);
    const { state: merged, report } = applyImport(buffer, state, XLSX);
    if (report.error) return res.status(400).json({ error: report.error });
    const toSave = {
      title: merged.title,
      teamName: merged.teamName,
      playersPerTeam: merged.playersPerTeam,
      own: merged.own.map((p) => ({ name: p.name, faction: p.faction, disposition: p.disposition })),
      matrices: merged.matrices.map((m) => ({
        rivalName: m.rivalName,
        rivals: m.rivals.map((r) => ({ name: r.name, faction: r.faction, disposition: r.disposition, listText: r.listText ?? '', listUrl: r.listUrl ?? null })),
        hiddenCols: m.hiddenCols,
        hiddenRows: m.hiddenRows,
        cells: m.cells,
        mapCells: m.mapCells,
      })),
    };
    res.json({ report, state: toSave, version: state.version });
  } catch (err) {
    console.error('[importar matriz]', err.message);
    res.status(400).json({ error: 'No se pudo leer el fichero. Comprueba que es la plantilla descargada de La Matriz.' });
  }
});

// Guarda el estado completo (la pantalla envía todo cada vez que hay cambios)
router.put('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Identificador no válido' });

  const access = await accessTo(id, req.user);
  if (!access) return res.status(404).json({ error: 'Torneo no encontrado' });
  const t = access.t;

  const v = validateState(req.body ?? {}, t.game);
  if (v.error) return res.status(400).json({ error: v.error });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Solo se guarda si nadie ha guardado desde la versión que tenía el cliente
    const base = Number.isInteger(req.body?.baseVersion) ? req.body.baseVersion : null;
    const { rows: bumped } = await client.query(
      'UPDATE tournaments SET version = version + 1 WHERE id = $1 AND ($2::int IS NULL OR version = $2) RETURNING version',
      [id, base]
    );
    if (bumped.length === 0) {
      await client.query('ROLLBACK');
      const { rows: cur } = await pool.query('SELECT version FROM tournaments WHERE id = $1', [id]);
      return res.status(409).json({
        error: 'Otra persona ha guardado cambios en este torneo. Vuelve a abrirlo para ver la versión actual.',
        version: cur[0]?.version ?? null,
      });
    }
    await replaceState(client, id, v.value);
    await client.query('COMMIT');
    res.json({ ok: true, savedAt: new Date().toISOString(), version: bumped[0].version });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// ---------- Importación desde Best Coast Pairings ----------

const BCP_LINK_ERROR = 'El enlace debe ser de un evento de Best Coast Pairings (https://www.bestcoastpairings.com/event/...)';

// Paso 1: leer el evento y devolver sus equipos para que el usuario elija el suyo
router.post('/bcp/preview', async (req, res) => {
  const link = String(req.body?.link ?? '').trim();
  if (!isBcpEventUrl(link)) return res.status(400).json({ error: BCP_LINK_ERROR });
  try {
    const data = await fetchEvent(link);
    // Se devuelven también los datos completos: la importación no tiene que volver a leer BCP
    res.json({ ...summarize(data), event: { title: data.title, teams: data.teams } });
  } catch (err) {
    if (err instanceof BcpError) return res.status(err.status).json({ error: err.message, details: err.details });
    throw err;
  }
});

// Paso 2: crear el torneo con las matrices generadas a partir del equipo elegido
router.post('/bcp/import', async (req, res) => {
  const link = String(req.body?.link ?? '').trim();
  const teamName = String(req.body?.teamName ?? '').trim();
  if (!isBcpEventUrl(link)) return res.status(400).json({ error: BCP_LINK_ERROR });
  if (!teamName || teamName.length > 80) return res.status(400).json({ error: 'Elige tu equipo' });

  // Si el cliente envía los datos leídos al validar, se usan (sin abrir el navegador)
  let data = req.body?.event ? sanitizeBcpEvent(req.body.event) : null;
  if (req.body?.event && !data) {
    return res.status(400).json({ error: 'Los datos del evento no son válidos. Vuelve a leer el evento.' });
  }
  if (!data) {
    try {
      data = await fetchEvent(link);
    } catch (err) {
      if (err instanceof BcpError) return res.status(err.status).json({ error: err.message, details: err.details });
      throw err;
    }
  }

  const built = buildFromImport(data, teamName, '40k');
  if (built.error) return res.status(400).json({ error: built.error });
  const check = validateState(built.value, '40k');
  if (check.error) return res.status(400).json({ error: check.error });
  const v = check.value;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO tournaments (owner_id, name, team_name, game, setup_mode, link, players_per_team)
       VALUES ($1, $2, $3, '40k', 'bcp', $4, $5) RETURNING id`,
      [req.user.id, v.title, v.teamName, link, v.playersPerTeam]
    );
    await replaceState(client, rows[0].id, v);
    await client.query('COMMIT');
    res.status(201).json({ id: rows[0].id, warnings: built.warnings });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

router.delete('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Identificador no válido' });

  const { rowCount } = await pool.query('DELETE FROM tournaments WHERE id = $1 AND owner_id = $2', [id, req.user.id]);
  if (rowCount === 0) return res.status(404).json({ error: 'Torneo no encontrado' });
  res.status(204).end();
});

// ---------- Compartir (solo el propietario) ----------

async function shareState(id) {
  const { rows: members } = await pool.query(
    `SELECT u.id, u.username, u.display_name
     FROM tournament_members m JOIN users u ON u.id = m.user_id
     WHERE m.tournament_id = $1 ORDER BY u.username`,
    [id]
  );
  const { rows: candidates } = await pool.query(
    `SELECT u.id, u.username, u.display_name FROM users u
     WHERE u.active
       AND u.id <> (SELECT owner_id FROM tournaments WHERE id = $1)
       AND NOT EXISTS (SELECT 1 FROM tournament_members m WHERE m.tournament_id = $1 AND m.user_id = u.id)
     ORDER BY u.username`,
    [id]
  );
  const shape = (u) => ({ key: `u:${u.id}`, id: u.id, username: u.username, displayName: u.display_name ?? u.username, source: 'manual' });
  // Jugadores de El Kuartel que aún no tienen cuenta aquí: se identifican por su sub
  let remote = [];
  let remoteError = null;
  try {
    const players = await fetchPlayers();
    const { rows: linked } = await pool.query('SELECT sso_sub FROM users WHERE sso_sub IS NOT NULL');
    const known = new Set(linked.map((r) => r.sso_sub));
    remote = players
      .filter((p) => !known.has(p.sub))
      .map((p) => ({ key: `s:${p.sub}`, id: null, username: p.nickname, displayName: p.nickname, source: 'kuartel' }));
  } catch (err) {
    console.error('[El Kuartel] jugadores:', err.message);
    remoteError = err.message;
  }
  return {
    members: members.map(shape),
    candidates: [...candidates.map(shape), ...remote],
    remoteError,
  };
}

// Devuelve el id del torneo si quien pide es su propietario; si no, responde y devuelve null
async function ownerOnly(req, res) {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: 'Identificador no válido' }); return null; }
  const access = await accessTo(id, req.user);
  if (!access) { res.status(404).json({ error: 'Torneo no encontrado' }); return null; }
  if (!access.isOwner) { res.status(403).json({ error: 'Solo el propietario puede compartir este torneo' }); return null; }
  return id;
}

router.get('/:id/share', async (req, res) => {
  const id = await ownerOnly(req, res);
  if (id) res.json(await shareState(id));
});

// Avisa por correo al destinatario de una matriz compartida. Si no tiene email, no se envía nada.
async function notifyShare(tournamentId, userId) {
  const { rows: rec } = await pool.query('SELECT email, username, display_name, team_name FROM users WHERE id = $1', [userId]);
  const r = rec[0];
  if (!r || !r.email || !r.email.trim()) return;
  const { rows: t } = await pool.query(
    `SELECT t.title, u.username AS owner_username, u.display_name AS owner_display,
            (SELECT COUNT(*) FROM matrices m WHERE m.tournament_id = t.id) AS matrix_count
       FROM tournaments t JOIN users u ON u.id = t.owner_id WHERE t.id = $1`,
    [tournamentId]
  );
  const info = t[0];
  if (!info) return;
  const mail = shareEmail({
    recipientName: r.display_name || r.username,
    sharerName: info.owner_display || info.owner_username,
    tournamentTitle: info.title,
    matrixCount: Number(info.matrix_count),
    link: `${process.env.APP_URL}/#torneo=${tournamentId}`,
    needsProfile: !r.display_name || !r.team_name,
  });
  await sendMail({ to: r.email, subject: mail.subject, text: mail.text, html: mail.html });
}

router.post('/:id/share', async (req, res) => {
  const id = await ownerOnly(req, res);
  if (!id) return;
  let userId = parseId(req.body?.userId);
  const ssoSub = typeof req.body?.ssoSub === 'string' ? req.body.ssoSub.trim() : '';
  if (!userId && ssoSub) {
    // Jugador de El Kuartel sin cuenta aquí: se crea su usuario SSO al compartir
    const { rows: found } = await pool.query('SELECT id FROM users WHERE sso_sub = $1', [ssoSub]);
    if (found[0]) {
      userId = found[0].id;
    } else {
      let player;
      try {
        player = (await fetchPlayers()).find((p) => p.sub === ssoSub);
      } catch (err) {
        return res.status(502).json({ error: 'No se pudo consultar El Kuartel. Inténtalo de nuevo.' });
      }
      if (!player) return res.status(404).json({ error: 'Jugador no encontrado en El Kuartel' });
      const created = await createSsoUser(ssoSub, player.nickname, player.email);
      userId = created.id;
    }
  }
  if (!userId) return res.status(400).json({ error: 'Elige un usuario' });
  const { rows } = await pool.query('SELECT id FROM users WHERE id = $1', [userId]);
  if (!rows[0]) return res.status(404).json({ error: 'Usuario no encontrado' });
  // No se puede añadir al propietario como editor
  const added = await pool.query(
    `INSERT INTO tournament_members (tournament_id, user_id)
     SELECT $1, $2 WHERE $2 <> (SELECT owner_id FROM tournaments WHERE id = $1)
     ON CONFLICT DO NOTHING`,
    [id, userId]
  );
  if (added.rowCount > 0) await notifyShare(id, userId).catch((err) => console.error('[correo] compartir:', err.message));
  res.json(await shareState(id));
});

router.delete('/:id/share/:userId', async (req, res) => {
  const id = await ownerOnly(req, res);
  if (!id) return;
  const userId = parseId(req.params.userId);
  if (!userId) return res.status(400).json({ error: 'Usuario no válido' });
  await pool.query('DELETE FROM tournament_members WHERE tournament_id = $1 AND user_id = $2', [id, userId]);
  res.json(await shareState(id));
});

// ---------- Predicción de la IA (por torneo y matriz) ----------

// Lanza la consulta a la IA para la matriz indicada y guarda el resultado (sobrescribe el anterior)
router.post('/:id/predict', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Identificador no válido' });
  const access = await accessTo(id, req.user);
  if (!access) return res.status(404).json({ error: 'Torneo no encontrado' });

  if (!['40k', 'sigmar'].includes(access.t.game)) return res.status(400).json({ error: 'La predicción todavía no está disponible para este juego.' });
  const position = Number(req.body?.position);
  const v = validateState(req.body?.state ?? {}, access.t.game);
  if (v.error) return res.status(400).json({ error: v.error });
  if (!Number.isInteger(position) || !v.value.matrices[position]) {
    return res.status(400).json({ error: 'La matriz indicada no existe' });
  }

  // 1) Cálculo exacto solo con jugadores y rivales visibles (no depende de la IA)
  const vis = visibleState(v.value, position);
  if (vis.error) return res.status(400).json({ error: vis.error });
  const plan = access.t.game === 'sigmar' ? computeSigmarPlan(vis.state, 0) : computePlan(vis.state, 0);
  if (plan.error) return res.status(400).json({ error: plan.error });

  // 2) La IA solo explica el resultado. Si no está configurada o falla, se guarda el cálculo igualmente
  let explanation = null;
  let explanationError = null;
  let model = 'cálculo local';
  if (process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_MODEL) {
    try {
      const out = await callOpenRouter(buildExplainPrompt(plan));
      explanation = out.text;
      model = out.model;
    } catch (err) {
      explanationError = err.message;
    }
  } else {
    explanationError = 'La IA no está configurada en el servidor.';
  }

  const result = { plan, explanation, explanationError };
  try {
    const { rows } = await pool.query(
      `INSERT INTO tournament_predictions (tournament_id, position, model, result, requested_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tournament_id, position) DO UPDATE
       SET model = EXCLUDED.model, result = EXCLUDED.result, requested_by = EXCLUDED.requested_by, created_at = now()
       RETURNING created_at`,
      [id, position, model, JSON.stringify(result), req.user.id]
    );
    res.json({ position, model, result, createdAt: rows[0].created_at });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// Devuelve la última predicción guardada para una matriz, o null si no hay ninguna
router.get('/:id/predict/:position', async (req, res) => {
  const id = parseId(req.params.id);
  const position = Number(req.params.position);
  if (!id || !Number.isInteger(position)) return res.status(400).json({ error: 'Parámetros no válidos' });
  const access = await accessTo(id, req.user);
  if (!access) return res.status(404).json({ error: 'Torneo no encontrado' });
  const { rows } = await pool.query(
    'SELECT model, result, created_at FROM tournament_predictions WHERE tournament_id = $1 AND position = $2',
    [id, position]
  );
  res.json({
    prediction: rows[0]
      ? { position, model: rows[0].model, result: rows[0].result, createdAt: rows[0].created_at }
      : null,
  });
});

module.exports = router;
