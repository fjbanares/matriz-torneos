// Escritor mínimo de XLSX (sin dependencias): hojas, celdas, combinaciones, validación de listas,
// formato condicional y protección de hoja. Pensado para la plantilla de la matriz.
const zlib = require('zlib'); // eslint-disable-line no-unused-vars

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Índices de estilo (cellXfs) y de formato condicional (dxfs)
const S = { default: 0, title: 1, sub: 2, head: 3, text: 4, input: 5, calc: 6, note: 7, noteBold: 8 };
const DXF = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, yes: 7, no: 8 };

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="5">
<font><sz val="10"/><color rgb="FF17151A"/><name val="Arial"/></font>
<font><b/><sz val="16"/><color rgb="FF17151A"/><name val="Arial"/></font>
<font><sz val="10"/><color rgb="FF6B6258"/><name val="Arial"/></font>
<font><b/><sz val="10"/><color rgb="FF17151A"/><name val="Arial"/></font>
<font><sz val="10"/><color rgb="FF17151A"/><name val="Arial"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF4EFE4"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF7D6"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFD9D0BD"/></left><right style="thin"><color rgb="FFD9D0BD"/></right><top style="thin"><color rgb="FFD9D0BD"/></top><bottom style="thin"><color rgb="FFD9D0BD"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1"><alignment vertical="center"/><protection locked="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1"><alignment horizontal="center" vertical="center"/><protection locked="0"/></xf>
<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1"><alignment horizontal="center" vertical="center"/><protection locked="1"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="9">
<dxf><font><b/><color rgb="FFFFFFFF"/></font><fill><patternFill><bgColor rgb="FFA61C00"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FF17151A"/></font><fill><patternFill><bgColor rgb="FFE06666"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FF17151A"/></font><fill><patternFill><bgColor rgb="FFE69138"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FF17151A"/></font><fill><patternFill><bgColor rgb="FFF1C232"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FF17151A"/></font><fill><patternFill><bgColor rgb="FF93C47D"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FFFFFFFF"/></font><fill><patternFill><bgColor rgb="FF6AA84F"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FF17151A"/></font><fill><patternFill><bgColor rgb="FF00FF00"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FFFFFFFF"/></font><fill><patternFill><bgColor rgb="FF6AA84F"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FF17151A"/></font><fill><patternFill><bgColor rgb="FFE06666"/></patternFill></fill></dxf>
</dxfs>
</styleSheet>`;

// Convierte "A1" en {r,c} (1-based)
function colNum(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function colLetter(n) {
  let s = '';
  let m = n;
  while (m > 0) { const r = (m - 1) % 26; s = String.fromCharCode(65 + r) + s; m = Math.floor((m - 1) / 26); }
  return s;
}

function cellXml(ref, c) {
  const s = c.s !== undefined ? ` s="${c.s}"` : '';
  if (c.f !== undefined) return `<c r="${ref}"${s}><f>${esc(c.f)}</f></c>`;
  if (c.v === undefined || c.v === null || c.v === '') return `<c r="${ref}"${s}/>`;
  if (typeof c.v === 'number') return `<c r="${ref}"${s}><v>${c.v}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
}

// sheet: { name, cells: {"A1": {v|f, s}}, cols: [{min,max,width}], heights: {row: ht}, merges: [],
//          validations: [{sqref, formula1}], conditionals: [{sqref, value|text, dxf}], protect, hidden, selected }
function sheetXml(sh) {
  const rows = new Map();
  for (const [ref, cell] of Object.entries(sh.cells || {})) {
    const m = ref.match(/^([A-Z]+)(\d+)$/);
    const r = Number(m[2]);
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push({ col: colNum(m[1]), ref, cell });
  }
  const rowKeys = [...rows.keys()].sort((a, b) => a - b);
  const sheetData = rowKeys.map((r) => {
    const ht = sh.heights?.[r] ? ` ht="${sh.heights[r]}" customHeight="1"` : '';
    const cells = rows.get(r).sort((a, b) => a.col - b.col).map((x) => cellXml(x.ref, x.cell)).join('');
    return `<row r="${r}"${ht}>${cells}</row>`;
  }).join('');
  const cols = (sh.cols || []).map((c) => `<col min="${c.min}" max="${c.max}" width="${c.width}" customWidth="1"/>`).join('');
  const protect = sh.protect ? '<sheetProtection sheet="1" objects="1" scenarios="1" formatCells="0" formatColumns="0" formatRows="0"/>' : '';
  const merges = (sh.merges || []).length
    ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  let prio = 1;
  const cfs = (sh.conditionals || []).map((c) => {
    const formula = c.text !== undefined ? `"${esc(c.text)}"` : String(c.value);
    const rule = `<cfRule type="cellIs" dxfId="${c.dxf}" priority="${prio}" operator="equal"><formula>${formula}</formula></cfRule>`;
    prio += 1;
    return `<conditionalFormatting sqref="${c.sqref}">${rule}</conditionalFormatting>`;
  }).join('');
  const dvs = (sh.validations || []).length
    ? `<dataValidations count="${sh.validations.length}">${sh.validations.map((v) =>
      `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="${esc(v.errorTitle || 'Valor no válido')}" error="${esc(v.error || 'Elige una opción de la lista.')}" sqref="${v.sqref}"><formula1>${esc(v.formula1)}</formula1></dataValidation>`).join('')}</dataValidations>`
    : '';
  const view = `<sheetViews><sheetView workbookViewId="0" showGridLines="0"${sh.selected ? ' tabSelected="1"' : ''}/></sheetViews>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
${view}<sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${sheetData}</sheetData>${protect}${merges}${cfs}${dvs}
<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
</worksheet>`;
}

function zipStored(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cdBuf, end]);
}

// Crea el fichero XLSX a partir de una lista de hojas
function buildWorkbook(sheets) {
  const files = [];
  files.push(['[Content_Types].xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
</Types>`, 'utf8')]);
  files.push(['_rels/.rels', Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`, 'utf8')]);
  files.push(['xl/workbook.xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView activeTab="0"/></bookViews>
<sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}"${sh.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets>
</workbook>`, 'utf8')]);
  files.push(['xl/_rels/workbook.xml.rels', Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`, 'utf8')]);
  files.push(['xl/styles.xml', Buffer.from(STYLES_XML, 'utf8')]);
  sheets.forEach((sh, i) => files.push([`xl/worksheets/sheet${i + 1}.xml`, Buffer.from(sheetXml(sh), 'utf8')]));
  return zipStored(files);
}

module.exports = { buildWorkbook, S, DXF, colLetter, colNum };
