// Runs inside web.whatsapp.com via chrome.scripting.executeScript({ func: scanWhatsApp }).
// Chrome serializes the function source, so it must stay self-contained: no outer references.
// Field names live here. If WhatsApp renames them, this is the only function to edit (see README).
async function scanWhatsApp() {
  // ponytail: skip stores that hold chat history/media. They can be huge and never hold admin data.
  const SKIP_STORES = /message|media|thumb|sticker|reaction|receipt|blob/i;

  const records = [];
  for (const { name } of await indexedDB.databases()) {
    if (!name) continue;
    const db = await new Promise((resolve) => {
      const req = indexedDB.open(name); // no version: open as-is, never upgrade
      req.onupgradeneeded = () => req.transaction.abort(); // DB vanished; don't create it
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
    if (!db) continue;
    for (const store of Array.from(db.objectStoreNames)) {
      if (SKIP_STORES.test(store)) continue;
      try {
        const rows = await new Promise((resolve, reject) => {
          const r = db.transaction(store, 'readonly').objectStore(store).getAll();
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        for (const row of rows) records.push(row);
      } catch (e) {
        console.warn(`[Whatsapp Admin Exporter] skipped ${name}/${store}`, e);
      }
    }
    db.close();
  }

  // IDs: "91987@c.us" | {_serialized} | {user, server} | {id: <any of these>}
  const norm = (x) => {
    if (typeof x === 'string') return x;
    if (!x || typeof x !== 'object') return '';
    if (typeof x._serialized === 'string') return x._serialized;
    if (x.user && x.server) return `${x.user}@${x.server}`;
    return norm(x.id);
  };
  const isGroup = (id) => id.endsWith('@g.us');
  const isLid = (id) => id.endsWith('@lid');
  const digits = (id) => {
    const [user, server] = id.split('@');
    const phoneServer = !server || server === 'c.us' || server === 's.whatsapp.net';
    return phoneServer ? user.split(':')[0].replace(/\D/g, '') : ''; // ":12" is a device suffix
  };
  const list = (v) => (Array.isArray(v) ? v : []);
  const isAdminFlag = (p) =>
    p && typeof p === 'object' && (p.isAdmin || p.isSuperAdmin || p.admin === 'admin' || p.admin === 'superadmin');

  const contacts = new Map(); // person id -> [records]
  const lidToPhone = new Map(); // "x@lid" -> "91987@c.us"
  const groupNames = new Map();
  const groupAdmins = new Map(); // group id -> Set(person id)

  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    const gid = [r.groupId, r.id, r.gid].map(norm).find(isGroup);
    if (gid) {
      const title = [r.subject, r.name, r.formattedTitle].find((t) => typeof t === 'string' && t.trim());
      if (title && !groupNames.has(gid)) groupNames.set(gid, title.trim());
      if (['admins', 'superAdmins', 'participants'].some((k) => Array.isArray(r[k]))) {
        const set = groupAdmins.get(gid) || new Set();
        for (const a of [...list(r.admins), ...list(r.superAdmins)]) set.add(norm(a));
        for (const p of list(r.participants)) if (isAdminFlag(p)) set.add(norm(p));
        set.delete('');
        groupAdmins.set(gid, set);
      }
      continue;
    }
    const id = norm(r.id);
    if (!id) continue;
    contacts.set(id, [...(contacts.get(id) || []), r]);
    if (isLid(id) && r.phoneNumber) lidToPhone.set(id, norm(r.phoneNumber));
    if (!isLid(id) && r.lid) lidToPhone.set(norm(r.lid), id);
  }

  const groups = [];
  for (const [gid, ids] of groupAdmins) {
    const admins = [];
    const seen = new Set();
    for (const id of ids) {
      const phone = digits(isLid(id) ? lidToPhone.get(id) || '' : id);
      if (seen.has(phone || id)) continue; // same person listed twice (admins + superAdmins, or lid + c.us)
      seen.add(phone || id);
      const recs = [id, lidToPhone.get(id), phone && `${phone}@c.us`].flatMap((k) => (k && contacts.get(k)) || []);
      let name = '';
      for (const k of ['name', 'pushname', 'notify', 'verifiedName']) {
        const hit = recs.find((c) => typeof c[k] === 'string' && c[k].trim());
        if (hit) { name = hit[k].trim(); break; }
      }
      admins.push({ id, name, phone });
    }
    groups.push({ gid, name: groupNames.get(gid) || gid, admins });
  }
  // Groups WhatsApp knows by name but hasn't cached members for: open their Group info panel.
  const missing = [...groupNames].filter(([gid]) => !groupAdmins.has(gid)).map(([gid, name]) => ({ gid, name }));
  return { groups, missing };
}

// Fresh member data replaces saved data for the same group; groups not in this scan are kept.
function mergeScan(saved, fresh) {
  const groups = new Map((saved?.groups || []).map((g) => [g.gid, g]));
  for (const g of fresh.groups) groups.set(g.gid, g);
  // The cache always holds every group name, so the fresh missing list is complete on its own.
  const missing = fresh.missing.filter((m) => !groups.has(m.gid));
  return { groups: [...groups.values()], missing };
}

function flatten(state) {
  return (state?.groups || []).flatMap((g) => g.admins.map((a) => ({ ...a, group: g.name })));
}

const HEADERS = ['Group Name', 'Name', 'Number with Country Code', 'Country Code', 'Number without Country Code'];

function splitNumber(phone, lib) {
  if (!phone) return ['', '', ''];
  const p = lib.parsePhoneNumberFromString('+' + phone);
  return p ? [p.number, '+' + p.countryCallingCode, p.nationalNumber] : ['+' + phone, '', ''];
}

function buildRows(admins, { includeHidden = false, onePerPerson = false } = {}, lib) {
  let people = includeHidden ? admins : admins.filter((a) => a.phone);
  if (onePerPerson) {
    const byPerson = new Map();
    for (const a of people) {
      const key = a.phone || a.id;
      const e = byPerson.get(key);
      if (!e) byPerson.set(key, { ...a, groups: [a.group] });
      else {
        if (!e.groups.includes(a.group)) e.groups.push(a.group);
        e.name = e.name || a.name;
      }
    }
    people = [...byPerson.values()].map((a) => ({ ...a, group: a.groups.sort((x, y) => x.localeCompare(y)).join(', ') }));
  }
  return people
    .map((a) => [a.group, a.name, ...splitNumber(a.phone, lib)])
    .sort((x, y) => x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]));
}

function makeWorkbook(rows, XLSX) {
  const ws = XLSX.utils.aoa_to_sheet([HEADERS, ...rows]);
  for (let r = 0; r <= rows.length; r++) {
    for (let c = 0; c < HEADERS.length; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      // Force text so Excel keeps "+91..." instead of showing 9.19877E+11.
      ws[ref] = { t: 's', v: String(ws[ref]?.v ?? ''), z: '@' };
    }
  }
  ws['!cols'] = [{ wch: 32 }, { wch: 24 }, { wch: 24 }, { wch: 13 }, { wch: 26 }];
  ws['!autofilter'] = { ref: `A1:E${rows.length + 1}` };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Group Admins');
  return wb;
}

// ponytail: SheetJS Community Edition can't write cell styles, so the header is bolded by patching
// the finished file. If a SheetJS upgrade changes the layout these patches expect, they throw and
// the file is returned unpatched: still correct, header just not bold.
function exportFile(rows, bookType, XLSX) {
  const bytes = new Uint8Array(XLSX.write(makeWorkbook(rows, XLSX), { bookType, type: 'array' }));
  try {
    return bookType === 'xls' ? boldHeaderXls(bytes, XLSX) : boldHeaderXlsx(bytes, XLSX);
  } catch (e) {
    console.warn('[Whatsapp Admin Exporter] header left plain', e);
    return bytes;
  }
}

// BIFF8: add a bold FONT and an XF that uses it, point row-0 LABEL cells at that XF,
// and shift the sheet's stream offset (BOUNDSHEET) by the bytes inserted before it.
function boldHeaderXls(bytes, XLSX) {
  const wb = Uint8Array.from(XLSX.CFB.find(XLSX.CFB.read(bytes, { type: 'buffer' }), 'Workbook').content);
  const dv = new DataView(wb.buffer);
  const recs = [];
  for (let o = 0; o < wb.length; o += 4 + dv.getUint16(o + 2, true)) recs.push({ type: dv.getUint16(o, true), o, len: dv.getUint16(o + 2, true) });
  const of = (type) => recs.filter((r) => r.type === type);
  const [fonts, xfs, sheets] = [of(0x31), of(0xe0), of(0x85)];
  if (fonts.length !== 1 || !xfs.length || sheets.length !== 1) throw new Error('unexpected xls layout');
  const sheetPos = dv.getUint32(sheets[0].o + 4, true);
  const header = of(0x204).filter((r) => r.o > sheetPos && dv.getUint16(r.o + 4, true) === 0); // LABEL, row 0
  if (!header.length) throw new Error('no header cells');

  const copy = (r) => wb.slice(r.o, r.o + 4 + r.len);
  const font = copy(fonts[0]);
  const fv = new DataView(font.buffer);
  fv.setUint16(4 + 2, fv.getUint16(4 + 2, true) | 1, true); // grbit bold bit, as Excel writes it
  fv.setUint16(4 + 6, 700, true); // bls: bold weight
  const xf = copy(xfs[dv.getUint16(header[0].o + 8, true)]);
  new DataView(xf.buffer).setUint16(4, 1, true); // ifnt 1 = the font added above
  for (const r of header) dv.setUint16(r.o + 8, xfs.length, true); // ixfe = the XF added above
  dv.setUint32(sheets[0].o + 4, sheetPos + font.length + xf.length, true);

  const end = (r) => r.o + 4 + r.len;
  const parts = [wb.slice(0, end(fonts[0])), font, wb.slice(end(fonts[0]), end(xfs.at(-1))), xf, wb.slice(end(xfs.at(-1)))];
  const stream = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((o, p) => (stream.set(p, o), o + p.length), 0);

  const cfb = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(cfb, 'Workbook', stream);
  return Uint8Array.from(XLSX.CFB.write(cfb, { type: 'array' }));
}

// OOXML: add a <b/> font and a cellXfs entry using it, then restyle row 1.
function boldHeaderXlsx(bytes, XLSX) {
  const zip = XLSX.CFB.read(bytes, { type: 'buffer' });
  const get = (p) => new TextDecoder().decode(XLSX.CFB.find(zip, p).content);
  const put = (p, s) => {
    const e = XLSX.CFB.find(zip, p);
    e.content = new TextEncoder().encode(s);
    e.size = e.content.length;
  };
  let styles = get('/xl/styles.xml');
  let sheet = get('/xl/worksheets/sheet1.xml');
  const fontCount = +styles.match(/<fonts count="(\d+)"/)[1];
  const xfList = styles.match(/<cellXfs count="\d+">(.*?)<\/cellXfs>/)[1].match(/<xf [^>]*\/>/g);
  const s = +sheet.match(/<c r="A1" s="(\d+)"/)[1];
  const boldFont = styles.match(/<font>.*?<\/font>/)[0].replace('<font>', '<font><b/>');
  const boldXf = xfList[s].replace(/fontId="\d+"/, `fontId="${fontCount}"`).replace('/>', ' applyFont="1"/>');
  styles = styles
    .replace(/<fonts count="\d+">/, `<fonts count="${fontCount + 1}">`)
    .replace('</fonts>', `${boldFont}</fonts>`)
    .replace(/<cellXfs count="\d+">/, `<cellXfs count="${xfList.length + 1}">`)
    .replace('</cellXfs>', `${boldXf}</cellXfs>`);
  sheet = sheet.replace(/<row r="1"[^>]*>.*?<\/row>/, (row) => row.replaceAll(` s="${s}"`, ` s="${xfList.length}"`));
  put('/xl/styles.xml', styles);
  put('/xl/worksheets/sheet1.xml', sheet);
  return Uint8Array.from(XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}

if (typeof module !== 'undefined') module.exports = { scanWhatsApp, mergeScan, flatten, buildRows, makeWorkbook, exportFile, splitNumber, HEADERS };
