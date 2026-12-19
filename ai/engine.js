// Cálculo exacto del emparejamiento para equipos de 3 a 8 jugadores.
// Módulos según el tamaño del equipo (reglas oficiales del emparejamiento):
//   3 = ME | 4 = ME+CH | 5 = IS+ME | 6 = IS+ME+CH | 7 = IS+IS+ME | 8 = IS+IS+ME+CH
// IS = Initial Skirmish (consume defensor y atacante elegido), ME = Main Engagement (consume 3),
// CH = Champion System (el último jugador de cada equipo juega entre sí).
// M[p][q] = valor de nuestro jugador p contra el rival q (1-7). Para el rival: 8 - M[p][q].
// Cada partida suma 8 entre ambos equipos: el juego es de suma constante, así que es de suma cero.
// Regla de la estrella: al elegir defensor, si hay jugadores con estrella disponibles, solo ellos pueden salir.

// ---------- Juego matricial de suma cero (programación lineal con simplex) ----------
// A: filas = jugador que maximiza. Devuelve valor y estrategias mixtas de ambos.
function solveGame(A) {
  const m = A.length;
  const n = A[0].length;
  let minV = Infinity;
  for (const row of A) for (const v of row) if (v < minV) minV = v;
  const shift = minV <= 0 ? 1 - minV : 0; // hace positivos los valores
  const B = A.map((row) => row.map((v) => v + shift));

  // Maximizar sum(y) con B·y <= 1, y >= 0. Tableau: n variables + m holguras.
  const cols = n + m + 1;
  const T = B.map((row, i) => {
    const r = new Array(cols).fill(0);
    for (let j = 0; j < n; j++) r[j] = row[j];
    r[n + i] = 1;
    r[cols - 1] = 1;
    return r;
  });
  const z = new Array(cols).fill(0); // fila objetivo: coeficientes = -c
  for (let j = 0; j < n; j++) z[j] = -1;
  const basis = Array.from({ length: m }, (_, i) => n + i);

  for (let iter = 0; iter < 10000; iter++) {
    // Entrante: primer coeficiente negativo (regla de Bland)
    let enter = -1;
    for (let j = 0; j < cols - 1; j++) if (z[j] < -1e-12) { enter = j; break; }
    if (enter === -1) break;
    // Saliente: cociente mínimo; empate por índice de base más bajo
    let leave = -1;
    let bestRatio = Infinity;
    for (let i = 0; i < m; i++) {
      if (T[i][enter] > 1e-12) {
        const ratio = T[i][cols - 1] / T[i][enter];
        if (ratio < bestRatio - 1e-12 || (Math.abs(ratio - bestRatio) <= 1e-12 && basis[i] < basis[leave])) {
          bestRatio = ratio;
          leave = i;
        }
      }
    }
    if (leave === -1) break; // no ocurre con valores positivos
    // Pivote
    const pv = T[leave][enter];
    for (let j = 0; j < cols; j++) T[leave][j] /= pv;
    for (let i = 0; i < m; i++) {
      if (i !== leave && Math.abs(T[i][enter]) > 1e-15) {
        const f = T[i][enter];
        for (let j = 0; j < cols; j++) T[i][j] -= f * T[leave][j];
      }
    }
    const fz = z[enter];
    for (let j = 0; j < cols; j++) z[j] -= fz * T[leave][j];
    basis[leave] = enter;
  }

  const y = new Array(n).fill(0);
  basis.forEach((b, i) => { if (b < n) y[b] = T[i][cols - 1]; });
  const sumY = y.reduce((s, v) => s + v, 0);
  const valueShifted = 1 / sumY;
  const q = y.map((v) => v / sumY); // estrategia del jugador que minimiza
  const u = Array.from({ length: m }, (_, i) => Math.max(0, z[n + i]));
  const sumU = u.reduce((s, v) => s + v, 0);
  const p = sumU > 0 ? u.map((v) => v / sumU) : u.map(() => 1 / m); // estrategia del que maximiza
  return { value: valueShifted - shift, rowStrategy: p, colStrategy: q };
}

// ---------- Motor del emparejamiento ----------
function modulesFor(size) {
  switch (size) {
    case 3: return ['ME'];
    case 4: return ['ME', 'CH'];
    case 5: return ['IS', 'ME'];
    case 6: return ['IS', 'ME', 'CH'];
    case 7: return ['IS', 'IS', 'ME'];
    case 8: return ['IS', 'IS', 'ME', 'CH'];
    default: return null;
  }
}

const bits = (mask, n) => Array.from({ length: n }, (_, i) => i).filter((i) => mask & (1 << i));
const without = (mask, items) => items.reduce((mk, i) => mk & ~(1 << i), mask);
const pairsOf = (list) => {
  const out = [];
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) out.push([list[a], list[b]]);
  return out;
};

// Construye el solucionador para una matriz concreta
function makeSolver(M, starred, n, modules) {
  const memo = new Map();

  // Valor de un juego de un módulo a partir de la etapa C (elección de atacantes rivales y nuestros)
  function stageC(type, mi, mA, mB, dA, pA, dB, pB) {
    const rows = pB.map((c) => pA.map((e) => {
      if (type === 'IS') {
        const imm = M[dA][c] + M[e][dB];
        const next = V(mi + 1, without(mA, [dA, e]), without(mB, [dB, c]));
        return imm + next;
      }
      // ME: los tres jugadores de cada equipo juegan; el que queda fuera de cada par se enfrenta a su par
      const otherA = pA.find((x) => x !== e);
      const otherB = pB.find((x) => x !== c);
      const imm = M[dA][c] + M[e][dB] + M[otherA][otherB];
      const next = V(mi + 1, without(mA, [dA, ...pA]), without(mB, [dB, ...pB]));
      return imm + next;
    }));
    return solveGame(rows).value;
  }

  // Matriz de la etapa C: filas = elección rival de atacante (c), columnas = nuestra elección (e)
  function stageCMatrix(type, mi, mA, mB, dA, pA, dB, pB) {
    return pB.map((c) => pA.map((e) => {
      if (type === 'IS') {
        return M[dA][c] + M[e][dB] + V(mi + 1, without(mA, [dA, e]), without(mB, [dB, c]));
      }
      const otherA = pA.find((x) => x !== e);
      const otherB = pB.find((x) => x !== c);
      return M[dA][c] + M[e][dB] + M[otherA][otherB] + V(mi + 1, without(mA, [dA, ...pA]), without(mB, [dB, ...pB]));
    }));
  }

  // Valor de un módulo tras elegir defensores dA y dB
  function stageA2(type, mi, mA, mB, dA, dB) {
    const pairsA = pairsOf(bits(without(mA, [dA]), n));
    const pairsB = pairsOf(bits(without(mB, [dB]), n));
    const rows = pairsA.map((pA) => pairsB.map((pB) => stageC(type, mi, mA, mB, dA, pA, dB, pB)));
    return solveGame(rows).value;
  }

  function V(mi, mA, mB) {
    if (mi >= modules.length) return 0;
    const key = `${mi}:${mA}:${mB}`;
    if (memo.has(key)) return memo.get(key);
    const type = modules[mi];
    let value;
    if (type === 'CH') {
      const a = bits(mA, n)[0];
      const b = bits(mB, n)[0];
      value = M[a][b] + V(mi + 1, 0, 0);
    } else {
      const listA = bits(mA, n);
      const listB = bits(mB, n);
      const withStar = listA.filter((i) => starred[i]);
      const allowedA = withStar.length ? withStar : listA;
      const rows = allowedA.map((dA) => listB.map((dB) => stageA2(type, mi, mA, mB, dA, dB)));
      value = solveGame(rows).value;
    }
    memo.set(key, value);
    return value;
  }

  return { V, stageA2, stageC, stageCMatrix, bits };
}

function computePlan(state, position) {
  const m = state.matrices[position];
  if (!m) return { error: 'La matriz indicada no existe' };
  const n = state.own.length;
  if (m.rivals.length !== n) return { error: 'Los dos equipos deben tener el mismo número de jugadores.' };
  const modules = modulesFor(n);
  if (!modules) return { error: 'El cálculo solo está preparado para equipos de 3 a 8 jugadores.' };
  const M = m.cells;
  if (!Array.isArray(M) || M.length !== n || M.some((row) => !Array.isArray(row) || row.length !== n)) {
    return { error: `La matriz debe tener ${n} filas y ${n} columnas.` };
  }
  for (const row of M) {
    for (const v of row) {
      if (typeof v !== 'number') return { error: 'Completa todos los valores de la matriz antes de predecir.' };
    }
  }
  // Se muestra el ejército de cada jugador. Si hay varios del mismo ejército en un equipo, se numeran: "Space Marines (2)"
  const numberDuplicates = (labels) => {
    const total = {};
    labels.forEach((x) => { total[x] = (total[x] || 0) + 1; });
    const seen = {};
    return labels.map((x) => {
      if (total[x] < 2) return x;
      seen[x] = (seen[x] || 0) + 1;
      return `${x} (${seen[x]})`;
    });
  };
  const ownLabels = numberDuplicates(state.own.map((p, i) => p.faction || p.name || `Jugador ${i + 1}`));
  const rivalLabels = numberDuplicates(m.rivals.map((r, j) => r.faction || r.name || `Rival ${j + 1}`));
  const name = (i) => ownLabels[i];
  const rname = (j) => rivalLabels[j];
  const starred = state.own.map((_, i) => Boolean(m.mapCells && m.mapCells[i] && m.mapCells[i].some(Boolean)));
  const full = (1 << n) - 1;
  const solver = makeSolver(M, starred, n, modules);
  const { bits, stageA2, stageCMatrix, V } = solver;
  const first = modules[0];

  // Primer módulo: defensores de ambos equipos
  const listA = bits(full, n);
  const withStar = listA.filter((i) => starred[i]);
  const allowedA = withStar.length ? withStar : listA;
  const rowsD = allowedA.map((dA) => listA.map((dB) => stageA2(first, 0, full, full, dA, dB)));
  const top = solveGame(rowsD); // valor de la ronda con estrategia mixta; top.colStrategy = rival

  // Desglose por cada defensor nuestro permitido
  const options = allowedA.map((D, r) => {
    // Defensor rival previsto: el que minimiza nuestro resultado frente a este defensor
    const EPS = 1e-9;
    const minVal = Math.min(...rowsD[r]);
    const tiedRival = listA.map((_, c) => c).filter((c) => rowsD[r][c] <= minVal + EPS);
    // Desempate: menos cruces en los que nuestro jugador saca 5 o más (el rival rinde mejor en esos cruces)
    const count5 = (c) => state.own.reduce((acc, _, i) => acc + (m.cells[i][c] >= 5 ? 1 : 0), 0);
    let cE = tiedRival[0];
    tiedRival.forEach((c) => { if (count5(c) < count5(cE)) cE = c; });
    const E = listA[cE];
    const rA = without(full, [D]);
    const rB = without(full, [E]);
    const pairsA = pairsOf(bits(rA, n));
    const pairsB = pairsOf(bits(rB, n));
    const pairVal = pairsA.map((pA) => pairsB.map((pB) => solveGame(stageCMatrix(first, 0, full, full, D, pA, E, pB)).value));
    // Atacantes nuestros: maximin puro; atacantes rivales: minimax puro frente a los nuestros
    let pAi = 0; let bestWorst = -Infinity;
    pairVal.forEach((row, i) => { const w = Math.min(...row); if (w > bestWorst) { bestWorst = w; pAi = i; } });
    const pA = pairsA[pAi];
    let pBi = 0;
    pairVal[pAi].forEach((v, j) => { if (v < pairVal[pAi][pBi]) pBi = j; });
    const pB = pairsB[pBi];
    // Enfrentamiento de cada defensor: estrategias de la etapa de elección de atacante
    const game = solveGame(stageCMatrix(first, 0, full, full, D, pA, E, pB));
    const ourFaces = pB[game.rowStrategy.indexOf(Math.max(...game.rowStrategy))];
    const oppFaces = pA[game.colStrategy.indexOf(Math.max(...game.colStrategy))];
    return {
      defender: name(D),
      ourAttackers: pA.map(name),
      opponentDefender: rname(E),
      opponentTies: tiedRival.map((c) => rname(listA[c])),
      opponentAttackers: pB.map(rname),
      ourFaces: rname(ourFaces),
      opponentFaces: name(oppFaces),
      perGame: Math.round((rowsD[r][cE] / n) * 100) / 100,
      recommended: false,
      _D: D,
      _pA: pA,
      _ourFacesIdx: ourFaces,
    };
  });

  // Defensor recomendado: el de mejor resultado en el peor caso
  const worstOf = (r) => Math.min(...rowsD[r]);
  const bestWorst = Math.max(...options.map((_, r) => worstOf(r)));
  const tiedOurs = options.map((_, r) => r).filter((r) => worstOf(r) >= bestWorst - 1e-9);
  const meanOf = (r) => rowsD[r].reduce((a, b) => a + b, 0) / rowsD[r].length;
  let best = tiedOurs[0];
  tiedOurs.forEach((r) => { if (meanOf(r) > meanOf(best)) best = r; });
  options[best].recommended = true;
  const ourTies = tiedOurs.map((r) => options[r].defender);
  const rec = options[best];

  const total = Math.round(top.value * 100) / 100;
  const totalRival = Math.round((8 * n - total) * 100) / 100;
  const mixed = (list, probs) => list.map((i, k) => ({ name: null, idx: i, probability: Math.round(probs[k] * 100) / 100 }));

  return {
    modules,
    firstModule: first === 'ME' ? 'Main Engagement' : 'Initial Skirmish',
    gamesInRound: n,
    ourDefender: rec.defender,
    opponentDefender: rec.opponentDefender,
    opponentDefenderTies: rec.opponentTies,
    ourDefenderTies: ourTies,
    ourAttackers: rec.ourAttackers,
    opponentAttackers: rec.opponentAttackers,
    ourDefenderFaces: rec.ourFaces,
    opponentDefenderFaces: rec.opponentFaces,
    starRuleApplied: withStar.length > 0,
    expectedTotalUs: total,
    expectedTotalOpponent: totalRival,
    expectedPerGameUs: Math.round((total / n) * 100) / 100,
    expectedPerGameOpponent: Math.round((totalRival / n) * 100) / 100,
    mixedDefender: allowedA.map((dA, r) => ({ name: name(dA), probability: Math.round(top.rowStrategy[r] * 100) / 100 })),
    opponentMixedDefender: listA.map((dB, c) => ({ name: rname(dB), probability: Math.round(top.colStrategy[c] * 100) / 100 })),
    defenderOptions: options.map(({ _D, _pA, _ourFacesIdx, ...o }) => o),
  };
}

// Solo se calcula con los jugadores y rivales visibles en la matriz (los ocultos se ignoran).
// Si el número de jugadores visibles de cada lado no coincide, no se calcula nada.
function visibleState(state, position) {
  const m = state.matrices[position];
  if (!m) return { error: 'La matriz indicada no existe' };
  const rows = state.own.map((_, i) => i).filter((i) => !(m.hiddenRows && m.hiddenRows[i]));
  const cols = m.rivals.map((_, j) => j).filter((j) => !(m.hiddenCols && m.hiddenCols[j]));
  if (rows.length !== cols.length) {
    return {
      error: `La matriz no es correcta: hay ${rows.length} jugadores propios visibles y ${cols.length} rivales visibles. Deben ser iguales para predecir.`,
    };
  }
  return {
    state: {
      own: rows.map((i) => state.own[i]),
      matrices: [{
        rivals: cols.map((j) => m.rivals[j]),
        cells: rows.map((i) => cols.map((j) => (m.cells[i] ? m.cells[i][j] : null))),
        mapCells: rows.map((i) => cols.map((j) => Boolean(m.mapCells && m.mapCells[i] && m.mapCells[i][j]))),
      }],
    },
  };
}

module.exports = { computePlan, solveGame, visibleState };
