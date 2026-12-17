// Plantilla XLSX de un torneo: una hoja por equipo rival. Solo valores (1–7) y elegir mapa (Sí/No) son editables.
const { buildWorkbook, S, DXF, colLetter } = require('./matrix-xlsx-writer');
const { DISPOSITIONS } = require('../config');

const R_NAME = 4; const R_ARMY = 5; const R_DISP = 6; const R_SUB = 7; const FIRST = 8;
const dispLabel = (key) => (DISPOSITIONS.find((d) => d.key === key)?.label ?? '');
const cleanSheetName = (s) => String(s || 'Rival').replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Rival';

function uniqueNames(names) {
  const used = new Set();
  return names.map((raw) => {
    let base = cleanSheetName(raw);
    let name = base; let i = 2;
    while (used.has(name.toLowerCase())) { name = `${base.slice(0, 28)} ${i}`; i += 1; }
    used.add(name.toLowerCase());
    return name;
  });
}

function leemeSheet() {
  const lines = [
    ['La Matriz · Rellena las matrices', S.title],
    ['', S.default],
    ['Qué tienes que hacer', S.noteBold],
    ['1. Hay una hoja por equipo rival. Solo puedes cambiar las casillas amarillas.', S.note],
    ['2. En «Valor» elige un número del 1 al 7 de la lista.', S.note],
    ['3. En «Elegir mapa» elige Sí o No de la lista. Sí = ese cruce necesita elegir mapa.', S.note],
    ['4. Todo lo demás está bloqueado: nombres, ejércitos y disposiciones ya vienen rellenados.', S.note],
    ['5. Si una casilla no la sabes, déjala vacía. Guarda el fichero y devuélvelo.', S.note],
    ['', S.default],
    ['Qué significa el valor', S.noteBold],
    ['Leyenda de colores', S.noteBold],
    ['* 1 - 0 - 2 puntos WTC - Perder de 41 o más puntos', S.note],
    ['* 2 - 3 - 5 puntos WTC - Perder entre 26 y 40 puntos', S.note],
    ['* 3 - 6 - 8 puntos WTC - Perder entre 11 y 25 puntos', S.note],
    ['* 4 - 9 - 11 puntos WTC - Ganar o perder de 10 puntos o menos', S.note],
    ['* 5 - 12 - 14 puntos WTC - Ganar entre 11 y 25 puntos', S.note],
    ['* 6 - 15 - 17 puntos WTC - Ganar entre 26 y 40 puntos', S.note],
    ['* 7 - 18 - 20 puntos WTC - Gana de 41 o más puntos', S.note],
  ];
  const cells = {};
  lines.forEach(([t, s], i) => { if (t) cells[`B${i + 2}`] = { v: t, s }; });
  return { name: 'Leeme', cells, cols: [{ min: 1, max: 1, width: 3 }, { min: 2, max: 2, width: 95 }], selected: true };
}

function matrixSheet(state, m, name) {
  const n = state.playersPerTeam;
  const cells = {};
  const merges = [];
  const validations = [];
  const conditionals = [];
  const valueRefs = []; const mapRefs = [];
  cells.A1 = { v: `${state.title} · ${m.rivalName || 'Equipo rival'}`, s: S.title };
  cells.A2 = { v: 'Casillas amarillas: elige el valor (1–7) y si el cruce necesita mapa (Sí/No) de la lista', s: S.sub };
  ['Jugador', 'Ejército', 'Disposición'].forEach((h, j) => {
    const col = colLetter(j + 1);
    merges.push(`${col}${R_NAME}:${col}${R_SUB}`);
    cells[`${col}${R_NAME}`] = { v: h, s: S.head };
  });
  const colOf = (k) => 4 + 2 * k;
  m.rivals.forEach((r, k) => {
    const c0 = colLetter(colOf(k)); const c1 = colLetter(colOf(k) + 1);
    merges.push(`${c0}${R_NAME}:${c1}${R_NAME}`, `${c0}${R_ARMY}:${c1}${R_ARMY}`, `${c0}${R_DISP}:${c1}${R_DISP}`);
    cells[`${c0}${R_NAME}`] = { v: r.name || `Rival ${k + 1}`, s: S.head };
    cells[`${c0}${R_ARMY}`] = { v: r.faction || '', s: S.head };
    cells[`${c0}${R_DISP}`] = { v: dispLabel(r.disposition), s: S.head };
    cells[`${c0}${R_SUB}`] = { v: 'Valor', s: S.head };
    cells[`${c1}${R_SUB}`] = { v: 'Elegir mapa', s: S.head };
  });
  const pc = colLetter(4 + 2 * m.rivals.length);
  merges.push(`${pc}${R_NAME}:${pc}${R_SUB}`);
  cells[`${pc}${R_NAME}`] = { v: 'Promedio', s: S.head };
  m.rivals.forEach((_, k) => {
    const vc = colLetter(colOf(k)); const mc = colLetter(colOf(k) + 1);
    valueRefs.push(`${vc}${FIRST}:${vc}${FIRST + n - 1}`);
    mapRefs.push(`${mc}${FIRST}:${mc}${FIRST + n - 1}`);
  });
  for (let i = 0; i < n; i += 1) {
    const r = FIRST + i; const own = state.own[i] || {};
    cells[`A${r}`] = { v: own.name || `Jugador ${i + 1}`, s: S.text };
    cells[`B${r}`] = { v: own.faction || '', s: S.text };
    cells[`C${r}`] = { v: dispLabel(own.disposition), s: S.text };
    const refs = [];
    m.rivals.forEach((_, k) => {
      const vc = colLetter(colOf(k)); const mc = colLetter(colOf(k) + 1);
      const val = m.cells?.[i]?.[k];
      cells[`${vc}${r}`] = { v: typeof val === 'number' ? val : '', s: S.input };
      cells[`${mc}${r}`] = { v: m.mapCells?.[i]?.[k] ? 'Sí' : 'No', s: S.input };
      refs.push(`${vc}${r}`);
    });
    cells[`${pc}${r}`] = { f: `IFERROR(ROUND(AVERAGE(${refs.join(',')}),1),"-")`, s: S.calc };
  }
  const tr = FIRST + n;
  cells[`A${tr}`] = { v: 'Promedio', s: S.noteBold };
  m.rivals.forEach((_, k) => {
    const vc = colLetter(colOf(k));
    cells[`${vc}${tr}`] = { f: `IFERROR(ROUND(AVERAGE(${vc}${FIRST}:${vc}${tr - 1}),1),"-")`, s: S.calc };
  });
  validations.push({ sqref: valueRefs.join(' '), formula1: '"1,2,3,4,5,6,7"', errorTitle: 'Valor no válido', error: 'Elige un valor de la lista (1 a 7).' });
  validations.push({ sqref: mapRefs.join(' '), formula1: '"Sí,No"', errorTitle: 'Opción no válida', error: 'Elige Sí o No de la lista.' });
  for (let v = 1; v <= 7; v += 1) conditionals.push({ sqref: valueRefs.join(' '), value: v, dxf: DXF[v] });
  conditionals.push({ sqref: mapRefs.join(' '), text: 'Sí', dxf: DXF.yes });
  conditionals.push({ sqref: mapRefs.join(' '), text: 'No', dxf: DXF.no });
  const cols = [{ min: 1, max: 1, width: 22 }, { min: 2, max: 2, width: 22 }, { min: 3, max: 3, width: 20 }];
  for (let k = 0; k < m.rivals.length; k += 1) {
    cols.push({ min: colOf(k), max: colOf(k), width: 12 }, { min: colOf(k) + 1, max: colOf(k) + 1, width: 13 });
  }
  cols.push({ min: 4 + 2 * m.rivals.length, max: 4 + 2 * m.rivals.length, width: 12 });
  return {
    name, cells, merges, validations, conditionals, cols, protect: true,
    heights: { [R_NAME]: 30, [R_ARMY]: 30, [R_DISP]: 30 },
  };
}

// Devuelve el fichero XLSX de todo el torneo (una hoja por equipo rival) y la hoja de control oculta
function buildTemplate(state) {
  const names = uniqueNames(state.matrices.map((m) => m.rivalName || 'Rival'));
  const sheets = [leemeSheet()];
  state.matrices.forEach((m, i) => sheets.push(matrixSheet(state, m, names[i])));
  const control = { name: '_control', hidden: true, cells: {
    A1: { v: 'version' }, B1: { v: state.version ?? 0 },
    A2: { v: 'torneo_id' }, B2: { v: state.id },
    A4: { v: 'hoja' }, B4: { v: 'matrix_id' },
  } };
  state.matrices.forEach((m, i) => {
    control.cells[`A${5 + i}`] = { v: names[i] };
    control.cells[`B${5 + i}`] = { v: m.id };
  });
  sheets.push(control);
  return buildWorkbook(sheets);
}

module.exports = { buildTemplate, dispLabel, R_NAME, R_ARMY, R_DISP, FIRST };
