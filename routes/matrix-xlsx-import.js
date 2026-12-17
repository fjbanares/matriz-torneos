// Lectura de una plantilla XLSX rellena. Aplica solo lo que cuadra y deja informe de lo demás.
const { R_NAME, R_ARMY, R_DISP, FIRST, dispLabel } = require('./matrix-xlsx-template');
const { colLetter } = require('./matrix-xlsx-writer');

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const isEmpty = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const MAX_MESSAGES = 200;

// XLSX: lectura con la librería del proyecto (ya usada en la importación de datos de meta)
function applyImport(buffer, state, XLSX) {
  const report = { error: null, sheets: [], updated: 0, unchanged: 0, notUpdated: 0, messages: [] };
  const next = JSON.parse(JSON.stringify(state));
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const control = wb.Sheets._control;
  if (!control) { report.error = 'Este fichero no es de La Matriz (falta la hoja de control).'; return { state: null, report }; }
  const ctl = (addr) => control[addr]?.v;
  if (Number(ctl('B2')) !== Number(state.id)) { report.error = 'Este fichero es de otro torneo.'; return { state: null, report }; }
  const mapping = new Map();
  for (let r = 5; r < 500; r += 1) {
    const name = ctl(`A${r}`); const id = ctl(`B${r}`);
    if (isEmpty(name)) break;
    mapping.set(String(name), Number(id));
  }
  const addMessage = (msg) => { if (report.messages.length < MAX_MESSAGES) report.messages.push(msg); };

  for (const sheetName of wb.SheetNames) {
    if (sheetName === 'Leeme' || sheetName === '_control') continue;
    const ws = wb.Sheets[sheetName];
    const matrixId = mapping.get(sheetName);
    const pos = state.matrices.findIndex((m) => m.id === matrixId);
    if (pos < 0) { addMessage(`Hoja «${sheetName}»: no corresponde a ningún equipo del torneo. Hoja omitida.`); continue; }
    const m = state.matrices[pos]; const nm = next.matrices[pos];
    const sh = { name: sheetName, updated: 0, unchanged: 0, notUpdated: 0 };
    const cellAt = (r, c) => {
      const addr = XLSX.utils.encode_cell({ r: r - 1, c: c - 1 });
      return ws[addr]?.v;
    };
    const n = state.playersPerTeam;
    const colOf = (k) => 4 + 2 * k;

    // Columnas de rival: nombre, ejército y disposición deben coincidir
    const skipCol = m.rivals.map((r, k) => {
      const c = colOf(k);
      const fName = cellAt(R_NAME, c); const fArmy = cellAt(R_ARMY, c); const fDisp = cellAt(R_DISP, c);
      const diffs = [];
      if (norm(fName) !== norm(r.name || `Rival ${k + 1}`)) diffs.push(`jugador rival «${fName ?? ''}» (en la matriz: «${r.name || ''}»)`);
      if (norm(fArmy) !== norm(r.faction)) diffs.push(`ejército «${fArmy ?? ''}» (en la matriz: «${r.faction || ''}»)`);
      if (norm(fDisp) !== norm(dispLabel(r.disposition))) diffs.push(`disposición «${fDisp ?? ''}» (en la matriz: «${dispLabel(r.disposition)}»)`);
      if (diffs.length) {
        addMessage(`Hoja «${sheetName}», columna ${colLetter(c)}: no coincide ${diffs.join(', ')}. Columna no actualizada.`);
        return true;
      }
      return false;
    });

    for (let i = 0; i < n; i += 1) {
      const row = FIRST + i; const own = state.own[i] || {};
      const fName = cellAt(row, 1); const fArmy = cellAt(row, 2); const fDisp = cellAt(row, 3);
      const diffs = [];
      if (norm(fName) !== norm(own.name || `Jugador ${i + 1}`)) diffs.push(`jugador «${fName ?? ''}» (en la matriz: «${own.name || ''}»)`);
      if (norm(fArmy) !== norm(own.faction)) diffs.push(`ejército «${fArmy ?? ''}» (en la matriz: «${own.faction || ''}»)`);
      if (norm(fDisp) !== norm(dispLabel(own.disposition))) diffs.push(`disposición «${fDisp ?? ''}» (en la matriz: «${dispLabel(own.disposition)}»)`);
      if (diffs.length) {
        // Fila no actualizada: se cuentan sus casillas con contenido como no actualizadas
        let withContent = 0;
        m.rivals.forEach((_, k) => {
          if (!skipCol[k] && (!isEmpty(cellAt(row, colOf(k))) || !isEmpty(cellAt(row, colOf(k) + 1)))) withContent += 1;
        });
        sh.notUpdated += withContent;
        addMessage(`Hoja «${sheetName}», fila ${row}: no coincide ${diffs.join(', ')}. Fila no actualizada.`);
        continue;
      }
      m.rivals.forEach((r, k) => {
        if (skipCol[k]) {
          if (!isEmpty(cellAt(row, colOf(k))) || !isEmpty(cellAt(row, colOf(k) + 1))) sh.notUpdated += 1;
          return;
        }
        const valRaw = cellAt(row, colOf(k));
        const mapRaw = cellAt(row, colOf(k) + 1);
        const addr = `${colLetter(colOf(k))}${row}`;
        if (!isEmpty(valRaw)) {
          const num = Number(valRaw);
          if (!Number.isInteger(num) || num < 1 || num > 7) {
            sh.notUpdated += 1;
            addMessage(`Hoja «${sheetName}», celda ${addr}: valor «${valRaw}» no válido (debe ser de 1 a 7). Casilla no actualizada.`);
          } else if (m.cells?.[i]?.[k] === num) {
            sh.unchanged += 1;
          } else {
            nm.cells[i][k] = num;
            sh.updated += 1;
          }
        }
        if (!isEmpty(mapRaw)) {
          const txt = norm(mapRaw);
          let flag = null;
          if (txt === 'sí' || txt === 'si') flag = true;
          else if (txt === 'no') flag = false;
          if (flag === null) {
            sh.notUpdated += 1;
            addMessage(`Hoja «${sheetName}», celda ${colLetter(colOf(k) + 1)}${row}: «${mapRaw}» no válido (elige Sí o No). Casilla no actualizada.`);
          } else if (Boolean(m.mapCells?.[i]?.[k]) === flag) {
            sh.unchanged += 1;
          } else {
            nm.mapCells[i][k] = flag;
            sh.updated += 1;
          }
        }
      });
    }
    report.sheets.push(sh);
    report.updated += sh.updated; report.unchanged += sh.unchanged; report.notUpdated += sh.notUpdated;
  }
  return { state: next, report };
}

module.exports = { applyImport };
