// Runs inside web.whatsapp.com via chrome.scripting.executeScript({ func: scanWhatsApp }).
// Chrome serializes the function source, so it must stay self-contained: no outer references.
// Field names live here. If WhatsApp renames them, this is the only function to edit (see README).
async function scanWhatsApp() {
  // ponytail: skip stores that hold chat history/media. They can be huge and never hold member data.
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
        console.warn(`[Number Exporter for WhatsApp] skipped ${name}/${store}`, e);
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
  const groupMembers = new Map(); // group id -> Map(person id -> is admin)
  const groupInfo = new Map(); // group id -> { created, desc, owner }

  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    const gid = [r.groupId, r.id, r.gid].map(norm).find(isGroup);
    if (gid) {
      const title = [r.subject, r.name, r.formattedTitle].find((t) => typeof t === 'string' && t.trim());
      if (title && !groupNames.has(gid)) groupNames.set(gid, title.trim());
      const info = groupInfo.get(gid) || {};
      // creation is Unix seconds in current builds; accept milliseconds too.
      if (typeof r.creation === 'number' && r.creation > 0 && !info.created) info.created = r.creation < 1e12 ? r.creation * 1000 : r.creation;
      if (typeof r.desc === 'string' && r.desc.trim() && !info.desc) info.desc = r.desc.trim();
      const owner = norm(r.owner);
      if (owner && !isGroup(owner) && !info.owner) info.owner = owner;
      groupInfo.set(gid, info);
      if (['admins', 'superAdmins', 'participants'].some((k) => Array.isArray(r[k]))) {
        const members = groupMembers.get(gid) || new Map();
        const add = (x, admin) => {
          const id = norm(x);
          if (id) members.set(id, members.get(id) || admin);
        };
        for (const p of list(r.participants)) add(p, !!isAdminFlag(p));
        for (const a of [...list(r.admins), ...list(r.superAdmins)]) add(a, true);
        groupMembers.set(gid, members);
      }
      continue;
    }
    const id = norm(r.id);
    if (!id) continue;
    contacts.set(id, [...(contacts.get(id) || []), r]);
    if (isLid(id) && r.phoneNumber) lidToPhone.set(id, norm(r.phoneNumber));
    if (!isLid(id) && r.lid) lidToPhone.set(norm(r.lid), id);
  }

  const person = (id) => {
    const phone = digits(isLid(id) ? lidToPhone.get(id) || '' : id);
    const recs = [id, lidToPhone.get(id), phone && `${phone}@c.us`].flatMap((k) => (k && contacts.get(k)) || []);
    let name = '';
    for (const k of ['name', 'pushname', 'notify', 'verifiedName']) {
      const hit = recs.find((c) => typeof c[k] === 'string' && c[k].trim());
      if (hit) { name = hit[k].trim(); break; }
    }
    // `name` is only ever the name you saved in your phone's address book.
    const saved = recs.some((c) => c.isMyContact === true || c.isAddressBookContact === true || c.isAddressBookContact === 1 || (typeof c.name === 'string' && !!c.name.trim()));
    return { id, name, phone, saved };
  };

  const groups = [];
  for (const [gid, ids] of groupMembers) {
    const byPerson = new Map();
    for (const [id, admin] of ids) {
      const p = person(id);
      const dup = byPerson.get(p.phone || id); // same person listed twice (lid + c.us, or two servers)
      if (dup) {
        dup.admin ||= admin;
        dup.saved ||= p.saved;
        continue;
      }
      byPerson.set(p.phone || id, { ...p, admin });
    }
    const { created, desc, owner } = groupInfo.get(gid) || {};
    groups.push({
      gid,
      name: groupNames.get(gid) || gid,
      created: created || null,
      desc: desc || '',
      owner: owner ? person(owner) : null,
      members: [...byPerson.values()],
    });
  }
  // Groups WhatsApp knows by name but hasn't cached members for: open their Group info panel.
  const missing = [...groupNames].filter(([gid]) => !groupMembers.has(gid)).map(([gid, name]) => ({ gid, name }));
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

// Pre-2.0 saved scans stored only `admins`; read them as admin members.
function flatten(state) {
  return (state?.groups || []).flatMap((g) =>
    (g.members || g.admins.map((a) => ({ ...a, admin: true }))).map((m) => ({ ...m, group: g.name }))
  );
}

const HEADERS = ['Group Name', 'Name', 'Number with Country Code', 'Country Code', 'Number without Country Code'];
const PERSON_HEADERS = [...HEADERS, 'In My Contacts'];
const UNIQUE_HEADERS = ['Name', 'Number with Country Code', 'Country Code', 'Number without Country Code', 'In My Contacts', 'Groups', 'Admin In', 'Group Names'];
const SUMMARY_HEADERS = ['Group Name', 'Admins', 'Members', 'Hidden Numbers', 'Created', 'Creator Name', 'Creator Number', 'Description'];

function splitNumber(phone, lib) {
  if (!phone) return ['', '', ''];
  const p = lib.parsePhoneNumberFromString('+' + phone);
  return p ? [p.number, '+' + p.countryCallingCode, p.nationalNumber] : ['+' + phone, '', ''];
}

// Scans from before 2.1 don't record it, so leave the cell empty rather than guess "No".
const yesNo = (saved) => (saved === undefined ? '' : saved ? 'Yes' : 'No');

// Columns: the 5 HEADERS, In My Contacts, then Role when `role` is set (admins listed first in
// each group). When rows are merged per person, Role is "Admin" if they're an admin in at least
// one of the listed groups.
function buildRows(members, { includeHidden = false, onePerPerson = false, role = false } = {}, lib) {
  let people = includeHidden ? members : members.filter((a) => a.phone);
  if (onePerPerson) {
    const byPerson = new Map();
    for (const a of people) {
      const key = a.phone || a.id;
      const e = byPerson.get(key);
      if (!e) byPerson.set(key, { ...a, groups: [a.group] });
      else {
        if (!e.groups.includes(a.group)) e.groups.push(a.group);
        e.name = e.name || a.name;
        e.admin = e.admin || a.admin;
        if (a.saved !== undefined) e.saved = e.saved || a.saved;
      }
    }
    people = [...byPerson.values()].map((a) => ({ ...a, group: a.groups.sort((x, y) => x.localeCompare(y)).join(', ') }));
  }
  const rank = (a) => (role && !a.admin ? 1 : 0);
  return [...people]
    .sort((x, y) => x.group.localeCompare(y.group) || rank(x) - rank(y) || x.name.localeCompare(y.name))
    .map((a) => [a.group, a.name, ...splitNumber(a.phone, lib), yesNo(a.saved), ...(role ? [a.admin ? 'Admin' : 'Member'] : [])]);
}

// Everyone once, with how many of your groups they're in. People in the most groups come first.
function buildUnique(members, { includeHidden = false } = {}, lib) {
  const byPerson = new Map();
  for (const m of includeHidden ? members : members.filter((a) => a.phone)) {
    const key = m.phone || m.id;
    const e = byPerson.get(key) || { ...m, groups: new Set(), adminIn: 0 };
    e.name = e.name || m.name;
    if (m.saved !== undefined) e.saved = e.saved || m.saved;
    if (!e.groups.has(m.group)) {
      e.groups.add(m.group);
      if (m.admin) e.adminIn++;
    }
    byPerson.set(key, e);
  }
  return [...byPerson.values()]
    .sort((x, y) => y.groups.size - x.groups.size || !x.name - !y.name || x.name.localeCompare(y.name))
    .map((e) => [
      e.name,
      ...splitNumber(e.phone, lib),
      yesNo(e.saved),
      e.groups.size,
      e.adminIn,
      [...e.groups].sort((a, b) => a.localeCompare(b)).join(', '),
    ]);
}

// One row per scanned group: counts, plus the details WhatsApp cached for it (may be blank).
function buildSummary(state, lib) {
  return (state?.groups || [])
    .map((g) => {
      const members = g.members || g.admins.map((a) => ({ ...a, admin: true }));
      const admins = members.filter((m) => m.admin).length;
      return [
        g.name,
        admins,
        members.length - admins,
        members.filter((m) => !m.phone).length,
        g.created ? new Date(g.created).toLocaleDateString('sv-SE') : '', // local YYYY-MM-DD
        g.owner?.name || '',
        splitNumber(g.owner?.phone, lib)[0],
        g.desc || '',
      ];
    })
    .sort((x, y) => x[0].localeCompare(y[0]));
}

// Who joined or left each group between the saved scan and a fresh one. Only groups present in
// both (with member data) are compared, so a first scan of a group never counts as "joined".
function diffScan(saved, fresh) {
  const old = new Map((saved?.groups || []).filter((g) => g.members).map((g) => [g.gid, g]));
  const key = (m) => m.phone || m.id;
  const joined = [];
  const left = [];
  let compared = 0;
  for (const g of fresh.groups) {
    const before = old.get(g.gid);
    if (!before) continue;
    compared++;
    const was = new Set(before.members.map(key));
    const now = new Set(g.members.map(key));
    for (const m of g.members) if (!was.has(key(m))) joined.push({ ...m, group: g.name, gid: g.gid });
    for (const m of before.members) if (!now.has(key(m))) left.push({ ...m, group: g.name, gid: g.gid });
  }
  return { compared, joined, left };
}

const CHANGE_HEADERS = ['Group Name', 'Name', 'Number with Country Code', 'Change'];

function buildChanges(changes, { includeHidden = false } = {}, lib) {
  const rows = [
    ...(changes?.joined || []).map((m) => ({ ...m, change: 'Joined' })),
    ...(changes?.left || []).map((m) => ({ ...m, change: 'Left' })),
  ].filter((m) => includeHidden || m.phone);
  return rows
    .sort((x, y) => x.group.localeCompare(y.group) || x.change.localeCompare(y.change) || x.name.localeCompare(y.name))
    .map((m) => [m.group, m.name, splitNumber(m.phone, lib)[0], m.change]);
}

// Region code ("IN", "GB", "US") of a number, or '' if it can't be placed in one country.
function countryOf(phone, lib) {
  return (phone && lib.parsePhoneNumberFromString('+' + phone)?.country) || '';
}

// Countries present in a scan, most numbers first: [{ code: 'IN', count: 12 }].
function countryOptions(state, lib) {
  const counts = new Map();
  for (const phone of new Set(flatten(state).map((m) => m.phone).filter(Boolean))) {
    const code = countryOf(phone, lib);
    if (code) counts.set(code, (counts.get(code) || 0) + 1);
  }
  return [...counts].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

// Narrows a saved scan to some groups (a Set of gids, or null for all) and one country ('' for all).
// Every export reads the narrowed scan, so the filters apply everywhere.
function filterState(state, { gids = null, country = '' } = {}, lib) {
  if (!state) return state;
  const inCountry = (m) => !country || countryOf(m.phone, lib) === country;
  const pick = (list) => (list || []).filter((m) => (!gids || gids.has(m.gid)) && inCountry(m));
  return {
    ...state,
    groups: state.groups
      .filter((g) => !gids || gids.has(g.gid))
      .map((g) => ({ ...g, members: (g.members || g.admins.map((a) => ({ ...a, admin: true }))).filter(inCountry) })),
    changes: state.changes && { ...state.changes, joined: pick(state.changes.joined), left: pick(state.changes.left) },
  };
}

const SHEETS = {
  admins: 'Admins only',
  members: 'Members only',
  all: 'Admins and members',
  unique: 'Unique people',
  summary: 'Groups summary',
  changes: 'Changes since last scan',
};

function buildSheets(state, opts, lib) {
  const members = flatten(state);
  return [
    { name: SHEETS.admins, headers: PERSON_HEADERS, rows: buildRows(members.filter((m) => m.admin), opts, lib) },
    { name: SHEETS.members, headers: PERSON_HEADERS, rows: buildRows(members.filter((m) => !m.admin), opts, lib) },
    { name: SHEETS.all, headers: [...PERSON_HEADERS, 'Role'], rows: buildRows(members, { ...opts, role: true }, lib) },
    { name: SHEETS.unique, headers: UNIQUE_HEADERS, rows: buildUnique(members, opts, lib) },
    { name: SHEETS.summary, headers: SUMMARY_HEADERS, rows: buildSummary(state, lib) },
    { name: SHEETS.changes, headers: CHANGE_HEADERS, rows: buildChanges(state?.changes, opts, lib) },
  ];
}

// One sheet as CSV. The byte-order mark makes Excel read names in any script as UTF-8.
function toCsv({ headers, rows }, XLSX) {
  return '﻿' + XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([headers, ...rows]));
}

// Every number once, formatted with its country code, for pasting elsewhere.
function numberList(members, lib) {
  return [...new Set(members.filter((m) => m.phone).map((m) => splitNumber(m.phone, lib)[0]))].sort();
}

// vCard 3.0, one card per number, for importing into phone or Google contacts. People already in
// your contacts are skipped so importing doesn't create duplicates.
// ponytail: lines aren't folded at 75 octets; Google, Apple and Android importers accept long lines.
function buildVcf(members, lib) {
  const byPhone = new Map();
  for (const m of members) {
    if (!m.phone) continue;
    const e = byPhone.get(m.phone) || { name: '', saved: false, groups: new Set() };
    e.name = e.name || m.name;
    e.saved = e.saved || !!m.saved;
    e.groups.add(m.group);
    byPhone.set(m.phone, e);
  }
  const esc = (s) => s.replace(/[\\,;]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
  const cards = [];
  let skipped = 0;
  for (const [phone, e] of byPhone) {
    if (e.saved) { skipped++; continue; }
    const tel = splitNumber(phone, lib)[0];
    const name = esc(e.name || tel);
    const groups = [...e.groups].sort((a, b) => a.localeCompare(b)).join(', ');
    cards.push({
      sort: e.name || '￿' + tel, // unnamed numbers last
      text: ['BEGIN:VCARD', 'VERSION:3.0', `FN:${name}`, `N:;${name};;;`, `TEL;TYPE=CELL:${tel}`, `NOTE:${esc('WhatsApp groups: ' + groups)}`, 'END:VCARD'].join('\r\n'),
    });
  }
  cards.sort((a, b) => a.sort.localeCompare(b.sort));
  return { text: cards.map((c) => c.text + '\r\n').join(''), count: cards.length, skipped };
}

const WIDTHS = {
  'Group Name': 32, Name: 24, 'Number with Country Code': 24, 'Country Code': 13, 'Number without Country Code': 26,
  'In My Contacts': 15, Role: 10, Groups: 8, 'Admin In': 9, 'Group Names': 40, Admins: 8, Members: 9,
  'Hidden Numbers': 15, Created: 12, 'Creator Name': 24, 'Creator Number': 18, Description: 50, Change: 10,
};

function makeWorkbook(sheets, XLSX) {
  const wb = XLSX.utils.book_new();
  for (const { name, headers, rows } of sheets) {
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    for (let r = 0; r <= rows.length; r++) {
      for (let c = 0; c < headers.length; c++) {
        const ref = XLSX.utils.encode_cell({ r, c });
        const v = ws[ref]?.v;
        // Counts stay numbers so they can be summed. Everything else is text, so Excel keeps
        // "+91..." instead of showing 9.19877E+11.
        ws[ref] = typeof v === 'number' ? { t: 'n', v } : { t: 's', v: String(v ?? ''), z: '@' };
      }
    }
    ws['!cols'] = headers.map((h) => ({ wch: WIDTHS[h] || 14 }));
    ws['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(headers.length - 1)}${rows.length + 1}` };
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return wb;
}

// ponytail: SheetJS Community Edition can't write cell styles, so the header is bolded by patching
// the finished file. If a SheetJS upgrade changes the layout these patches expect, they throw and
// the file is returned unpatched: still correct, header just not bold.
function exportFile(sheets, bookType, XLSX) {
  const bytes = new Uint8Array(XLSX.write(makeWorkbook(sheets, XLSX), { bookType, type: 'array' }));
  try {
    return bookType === 'xls' ? boldHeaderXls(bytes, XLSX) : boldHeaderXlsx(bytes, XLSX);
  } catch (e) {
    console.warn('[Number Exporter for WhatsApp] header left plain', e);
    return bytes;
  }
}

// BIFF8: add a bold FONT and an XF that uses it, point every sheet's row-0 LABEL cells at that XF,
// and shift each sheet's stream offset (BOUNDSHEET) by the bytes inserted before the sheets.
function boldHeaderXls(bytes, XLSX) {
  const wb = Uint8Array.from(XLSX.CFB.find(XLSX.CFB.read(bytes, { type: 'buffer' }), 'Workbook').content);
  const dv = new DataView(wb.buffer);
  const recs = [];
  for (let o = 0; o < wb.length; o += 4 + dv.getUint16(o + 2, true)) recs.push({ type: dv.getUint16(o, true), o, len: dv.getUint16(o + 2, true) });
  const of = (type) => recs.filter((r) => r.type === type);
  const [fonts, xfs, sheets] = [of(0x31), of(0xe0), of(0x85)];
  if (fonts.length !== 1 || !xfs.length || !sheets.length) throw new Error('unexpected xls layout');
  const sheetPos = sheets.map((s) => dv.getUint32(s.o + 4, true));
  const header = of(0x204).filter((r) => r.o > Math.min(...sheetPos) && dv.getUint16(r.o + 4, true) === 0); // LABEL, row 0
  if (!header.length) throw new Error('no header cells');
  const ixfe = dv.getUint16(header[0].o + 8, true);
  if (header.some((r) => dv.getUint16(r.o + 8, true) !== ixfe)) throw new Error('mixed header formats');

  const copy = (r) => wb.slice(r.o, r.o + 4 + r.len);
  const font = copy(fonts[0]);
  const fv = new DataView(font.buffer);
  fv.setUint16(4 + 2, fv.getUint16(4 + 2, true) | 1, true); // grbit bold bit, as Excel writes it
  fv.setUint16(4 + 6, 700, true); // bls: bold weight
  const xf = copy(xfs[ixfe]);
  new DataView(xf.buffer).setUint16(4, 1, true); // ifnt 1 = the font added above
  for (const r of header) dv.setUint16(r.o + 8, xfs.length, true); // ixfe = the XF added above
  sheets.forEach((s, i) => dv.setUint32(s.o + 4, sheetPos[i] + font.length + xf.length, true));

  const end = (r) => r.o + 4 + r.len;
  const parts = [wb.slice(0, end(fonts[0])), font, wb.slice(end(fonts[0]), end(xfs.at(-1))), xf, wb.slice(end(xfs.at(-1)))];
  const stream = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((o, p) => (stream.set(p, o), o + p.length), 0);

  const cfb = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(cfb, 'Workbook', stream);
  return Uint8Array.from(XLSX.CFB.write(cfb, { type: 'array' }));
}

// OOXML: add a <b/> font and a cellXfs entry using it, then restyle row 1 of every sheet.
function boldHeaderXlsx(bytes, XLSX) {
  const zip = XLSX.CFB.read(bytes, { type: 'buffer' });
  const get = (p) => new TextDecoder().decode(XLSX.CFB.find(zip, p).content);
  const put = (p, s) => {
    const e = XLSX.CFB.find(zip, p);
    e.content = new TextEncoder().encode(s);
    e.size = e.content.length;
  };
  let styles = get('/xl/styles.xml');
  const paths = zip.FullPaths.filter((p) => /\/xl\/worksheets\/sheet\d+\.xml$/.test(p));
  const sheets = paths.map(get);
  const a1 = (x) => +x.match(/<c r="A1" s="(\d+)"/)[1];
  const s = a1(sheets[0]);
  if (sheets.some((x) => a1(x) !== s)) throw new Error('mixed header formats');
  const fontCount = +styles.match(/<fonts count="(\d+)"/)[1];
  const xfList = styles.match(/<cellXfs count="\d+">(.*?)<\/cellXfs>/)[1].match(/<xf [^>]*\/>/g);
  const boldFont = styles.match(/<font>.*?<\/font>/)[0].replace('<font>', '<font><b/>');
  const boldXf = xfList[s].replace(/fontId="\d+"/, `fontId="${fontCount}"`).replace('/>', ' applyFont="1"/>');
  styles = styles
    .replace(/<fonts count="\d+">/, `<fonts count="${fontCount + 1}">`)
    .replace('</fonts>', `${boldFont}</fonts>`)
    .replace(/<cellXfs count="\d+">/, `<cellXfs count="${xfList.length + 1}">`)
    .replace('</cellXfs>', `${boldXf}</cellXfs>`);
  put('/xl/styles.xml', styles);
  paths.forEach((p, i) =>
    put(p, sheets[i].replace(/<row r="1"[^>]*>.*?<\/row>/, (row) => row.replaceAll(` s="${s}"`, ` s="${xfList.length}"`)))
  );
  return Uint8Array.from(XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}

if (typeof module !== 'undefined') {
  module.exports = {
    scanWhatsApp, mergeScan, diffScan, flatten, filterState, countryOf, countryOptions, buildRows, buildUnique,
    buildSummary, buildChanges, buildSheets, makeWorkbook, exportFile, toCsv, numberList, buildVcf, splitNumber,
    HEADERS, PERSON_HEADERS, UNIQUE_HEADERS, SUMMARY_HEADERS, CHANGE_HEADERS, SHEETS,
  };
}
