// Predicción de la ronda de Age of Sigmar (separada del motor de 40k).
// Reglas del framework:
//  1. Cada equipo elige en secreto un escudo (se revelan a la vez).
//  2. Cada equipo presenta 2 ejércitos de su mano para enfrentarse al escudo rival.
//  3. Cada equipo elige uno de los 2 presentados para enfrentarse a su escudo; el no elegido vuelve a la mano.
//  4. Se repite mientras haya al menos 3 ejércitos en mano.
//  5. Final: los no elegidos del último ciclo se enfrentan entre sí, y lo que queda en la mano de cada equipo también.
// Estrella: en el siguiente ciclo, el jugador marcado debe salir como escudo o como atacante.
// Partidas por ronda = número de ejércitos por equipo. Cada partida suma 8 entre ambos equipos (suma constante).
const { solveGame, visibleState } = require('./engine');

const bits = (mask, n) => Array.from({ length: n }, (_, i) => i).filter((i) => mask & (1 << i));
const pop = (mask) => { let c = 0; let m = mask; while (m) { c += m & 1; m >>= 1; } return c; };
const without = (mask, items) => items.reduce((mk, i) => mk & ~(1 << i), mask);
const pairsOf = (list) => {
  const out = [];
  for (let a = 0; a < list.length; a += 1) for (let b = a + 1; b < list.length; b += 1) out.push([list[a], list[b]]);
  return out;
};

function computeSigmarPlan(state, position) {
  const m = state.matrices[position];
  if (!m) return { error: 'La matriz indicada no existe' };
  const n = state.own.length;
  if (m.rivals.length !== n) return { error: 'Los dos equipos deben tener el mismo número de ejércitos.' };
  if (n < 3 || n > 8) return { error: 'El cálculo de Age of Sigmar solo está preparado para equipos de 3 a 8 ejércitos.' };
  const M = m.cells;
  if (!Array.isArray(M) || M.length !== n || M.some((r) => !Array.isArray(r) || r.length !== n)) {
    return { error: `La matriz debe tener ${n} filas y ${n} columnas.` };
  }
  for (const row of M) for (const v of row) if (typeof v !== 'number') return { error: 'Completa todos los valores de la matriz antes de predecir.' };

  // Etiquetas: ejército del jugador; si se repite en el equipo, se numera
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
  const ownLabels = numberDuplicates(state.own.map((p, i) => p.faction || p.name || `Ejército ${i + 1}`));
  const rivalLabels = numberDuplicates(m.rivals.map((r, j) => r.faction || r.name || `Rival ${j + 1}`));
  const name = (i) => ownLabels[i];
  const rname = (j) => rivalLabels[j];

  const full = (1 << n) - 1;
  let starMask = 0;
  state.own.forEach((_, i) => { if (m.mapCells?.[i]?.some(Boolean)) starMask |= 1 << i; });
  const starCount = pop(starMask);

  // Restricción de la primera ronda: los jugadores con estrella salen como escudo o como atacante
  function firstOk(shield, pairMask) {
    if (starCount === 0) return true;
    const set = (1 << shield) | pairMask;
    if (starCount <= 3) return (starMask & ~set) === 0;
    return (set & ~starMask) === 0; // más de 3 estrellas: el trío debe ser de estrellas
  }

  // Ciclo final de la ronda, cuando quedan menos de 3 en mano
  function finalGames(hA2, uA, hB2, uB) {
    const restA = without(hA2, [uA]);
    const restB = without(hB2, [uB]);
    let value = M[uA][uB];
    if (pop(restA) > 0) value += M[bits(restA, n)[0]][bits(restB, n)[0]];
    return value;
  }

  // Valor de la fase de elección de atacantes para escudos sA y sB
  function stage3(sA, pA, sB, pB, hA, hB) {
    const rows = pB.map((cB) => pA.map((cA) => {
      const hA2 = without(hA, [sA, cA]);
      const hB2 = without(hB, [sB, cB]);
      const uA = pA.find((x) => x !== cA);
      const uB = pB.find((x) => x !== cB);
      const imm = M[sA][cB] + M[cA][sB];
      const cont = pop(hA2) >= 3 ? V(hA2, hB2) : finalGames(hA2, uA, hB2, uB);
      return imm + cont;
    }));
    return { rows, sol: solveGame(rows) };
  }

  // Pares de atacantes válidos para un escudo, con la restricción de la primera ronda
  function pairsFor(hand, shield, restricted) {
    return pairsOf(bits(without(hand, [shield]), n)).filter((p) => !restricted || firstOk(shield, (1 << p[0]) | (1 << p[1])));
  }

  // Valor de un escudo frente a otro escudo (elección de atacantes y enfrentamientos)
  function stage2(hA, hB, a, b, restricted) {
    const pa = pairsFor(hA, a, restricted);
    const pb = pairsFor(hB, b, restricted);
    if (!pa.length || !pb.length) return null;
    const cells = pa.map((pA) => pb.map((pB) => stage3(a, pA, b, pB, hA, hB).sol.value));
    return { pa, pb, cells, sol: solveGame(cells) };
  }

  const memo = new Map();
  function V(hA, hB) {
    const key = `${hA}:${hB}`;
    if (memo.has(key)) return memo.get(key);
    const r = cycle(hA, hB, false);
    memo.set(key, r.value);
    return r.value;
  }

  // Un ciclo completo: escudo, atacantes y elección. Devuelve el valor y los detalles para el informe.
  function cycle(hA, hB, restricted) {
    const shieldsA = bits(hA, n).filter((a) => pairsFor(hA, a, restricted).length > 0);
    const shieldsB = bits(hB, n).filter((b) => pairsFor(hB, b, restricted).length > 0);
    const detail = {};
    const rows = shieldsA.map((a) => shieldsB.map((b) => {
      const s2 = stage2(hA, hB, a, b, restricted);
      detail[`${a}:${b}`] = s2;
      return s2.sol.value;
    }));
    const top = solveGame(rows);
    return { value: top.value, top, shieldsA, shieldsB, detail, hA, hB };
  }

  const root = cycle(full, full, true);
  const total = Math.round(root.value * 100) / 100;
  const totalRival = Math.round((8 * n - total) * 100) / 100;

  // Criterio único: la estrategia mixta del equilibrio.
  // Escudo recomendado y escudo rival previsto = el de mayor probabilidad en cada estrategia mixta.
  const aIdx = root.top.rowStrategy.indexOf(Math.max(...root.top.rowStrategy));
  const bestA = root.shieldsA[aIdx];
  const bIdx = root.top.colStrategy.indexOf(Math.max(...root.top.colStrategy));
  const bIndex = root.shieldsB[bIdx];

  // Atacantes y enfrentamientos: también con las estrategias mixtas del juego de elección
  const s2 = root.detail[`${bestA}:${bIndex}`];
  const pAi = s2.sol.rowStrategy.indexOf(Math.max(...s2.sol.rowStrategy));
  const pBj = s2.sol.colStrategy.indexOf(Math.max(...s2.sol.colStrategy));
  const pA = s2.pa[pAi];
  const pB = s2.pb[pBj];

  // Enfrentamientos de los escudos: la elección de cada equipo en la fase de atacantes
  const st3 = stage3(bestA, pA, bIndex, pB, full, full).sol;
  const ourFaces = pB[st3.rowStrategy.indexOf(Math.max(...st3.rowStrategy))];
  const oppFaces = pA[st3.colStrategy.indexOf(Math.max(...st3.colStrategy))];

  const defenderOptions = root.shieldsA.map((a) => {
    const row = root.shieldsB.map((b) => root.detail[`${a}:${b}`].sol.value);
    const bi = row.reduce((best, v, j) => (v < row[best] ? j : best), 0);
    const b = root.shieldsB[bi];
    const d = root.detail[`${a}:${b}`];
    const pr = d.cells;
    const ri = pr.reduce((best, r, i) => (Math.min(...r) > Math.min(...pr[best]) ? i : best), 0);
    const aPair = d.pa[ri];
    const bj = pr[ri].reduce((best, v, j) => (v < pr[ri][best] ? j : best), 0);
    const bPair = d.pb[bj];
    const st = stage3(a, aPair, b, bPair, full, full).sol;
    return {
      defender: name(a),
      ourAttackers: aPair.map(name),
      opponentDefender: rname(b),
      opponentAttackers: bPair.map(rname),
      ourFaces: rname(bPair[st.rowStrategy.indexOf(Math.max(...st.rowStrategy))]),
      opponentFaces: name(aPair[st.colStrategy.indexOf(Math.max(...st.colStrategy))]),
      perGame: Math.round((row[bi] / n) * 100) / 100,
      recommended: a === bestA,
      mixedProbability: Math.round(root.top.rowStrategy[root.shieldsA.indexOf(a)] * 100) / 100,
    };
  });

  return {
    game: 'sigmar',
    modules: ['ESCUDO'],
    firstModule: 'Escudo y ataque',
    gamesInRound: n,
    ourDefender: name(bestA),
    opponentDefender: rname(bIndex),
    ourAttackers: pA.map(name),
    opponentAttackers: pB.map(rname),
    ourDefenderFaces: rname(ourFaces),
    opponentDefenderFaces: name(oppFaces),
    starRuleApplied: starCount > 0,
    expectedTotalUs: total,
    expectedTotalOpponent: totalRival,
    expectedPerGameUs: Math.round((total / n) * 100) / 100,
    expectedPerGameOpponent: Math.round((totalRival / n) * 100) / 100,
    mixedDefender: root.shieldsA.map((a, r) => ({ name: name(a), probability: Math.round(root.top.rowStrategy[r] * 100) / 100 })),
    opponentMixedDefender: root.shieldsB.map((b, c) => ({ name: rname(b), probability: Math.round(root.top.colStrategy[c] * 100) / 100 })),
    defenderOptions,
  };
}

module.exports = { computeSigmarPlan, visibleState };
