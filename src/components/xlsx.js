// Minimal .xlsx reader (no library): reads the FIRST sheet of a workbook into an array of rows (arrays of strings).
// An .xlsx file is a zip of XML files; the zip is read with the browser's own DecompressionStream ('deflate-raw').
// Enough for exports such as AutoRocket's – text, numbers and dates; no formulas evaluation, no styles.

const td = new TextDecoder();

/** zip → Map(path → { method, data(compressed), size }) via the central directory. */
function unzipIndex(buf) {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not an .xlsx file (zip directory not found).');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = td.decode(new Uint8Array(buf, p + 46, nameLen));
    // the local header has its own name / extra lengths
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    files.set(name, { method, data: new Uint8Array(buf, start, csize) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

async function readEntry(files, path) {
  const f = files.get(path);
  if (!f) return null;
  if (f.method === 0) return td.decode(f.data);
  if (f.method !== 8) throw new Error(`Unsupported compression in ${path}.`);
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read .xlsx files – save the file as CSV and import that.');
  const stream = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return td.decode(await new Response(stream).arrayBuffer());
}

const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
const byTag = (node, tag) => Array.from(node.getElementsByTagNameNS('*', tag));
const textOf = (node) => byTag(node, 't').map((t) => t.textContent).join('');
// "C12" → column index 2 (A = 0)
const colIndex = (ref) => {
  const letters = String(ref || '').replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** File (.xlsx) → rows of the first sheet, each an array of cell texts. */
export async function readXlsxRows(file) {
  const files = unzipIndex(await file.arrayBuffer());
  const shared = await readEntry(files, 'xl/sharedStrings.xml');
  const strings = shared ? byTag(xml(shared), 'si').map(textOf) : [];

  // first sheet in workbook order (falls back to sheet1.xml)
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = await readEntry(files, 'xl/workbook.xml');
  const rels = await readEntry(files, 'xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    const first = byTag(xml(wb), 'sheet')[0];
    const rid = first && (first.getAttribute('r:id') || first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    const rel = rid && byTag(xml(rels), 'Relationship').find((r) => r.getAttribute('Id') === rid);
    if (rel) sheetPath = 'xl/' + rel.getAttribute('Target').replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  const sheet = await readEntry(files, sheetPath);
  if (!sheet) throw new Error('No sheet found in this workbook.');

  return byTag(xml(sheet), 'row').map((row) => {
    const out = [];
    byTag(row, 'c').forEach((c, k) => {
      const t = c.getAttribute('t');
      const vNode = byTag(c, 'v')[0];
      let val = '';
      if (t === 's') val = strings[Number(vNode?.textContent)] ?? '';
      else if (t === 'inlineStr') val = textOf(c);
      else if (t === 'b') val = vNode?.textContent === '1' ? 'TRUE' : 'FALSE';
      else val = vNode?.textContent ?? '';
      const at = c.getAttribute('r') ? colIndex(c.getAttribute('r')) : k;
      out[at] = val;
    });
    return Array.from(out, (x) => x ?? '');
  });
}
