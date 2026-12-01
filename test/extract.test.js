require('fake-indexeddb/auto');
const test = require('node:test');
const assert = require('node:assert/strict');
// Test the exact vendored bundles the extension ships.
const lib = require('../lib/libphonenumber-min.js');
const XLSX = require('../lib/xlsx.full.min.js');
const {
  scanWhatsApp, mergeScan, diffScan, flatten, filterState, countryOf, countryOptions, buildRows, buildUnique,
  buildSummary, buildChanges, buildSheets, exportFile, toCsv, numberList, buildVcf, HEADERS, PERSON_HEADERS, SHEETS,
} = require('../extract.js');
const { DATA, seedAll, boldness } = require('./fixtures.js');

const localDate = (ms) => new Date(ms).toLocaleDateString('sv-SE');

test.before(() => seedAll(DATA));

let scan;
test('scan reads every DB and parses all ID/field shapes', async () => {
  const before = (await indexedDB.databases()).length;
  // Rebuild from source like chrome.scripting does: fails if the function leans on outer scope.
  scan = await require('node:vm').runInThisContext(`(${scanWhatsApp})`)();
  assert.equal((await indexedDB.databases()).length, before, 'scan must not create databases');
  assert.equal(scan.groups.length, 3); // message store skipped
  const got = flatten(scan).map(({ group, name, phone, admin }) => [group, name, phone, admin]);
  assert.deepEqual(got.sort(), [
    ['Cricket', '', '', false],
    ['Cricket', 'Alice', '447911123456', false], // admin: null is not an admin
    ['Cricket', 'Ravi Kumar', '919876543210', true],
    ['Family', '', '333', false],
    ['Family', 'Alice', '447911123456', true],
    ['Family', 'Meena', '918888877777', false],
    ['Family', 'Ravi Kumar', '919876543210', true],
    ['Work', '', '333', false],
    ['Work', 'Acme Biz', '99912345', true],
    ['Work', 'Bob', '14155552671', true],
    ['Work', 'Hidden Hannah', '', true],
    ['Work', 'Lid Via Contact', '444', true],
  ]);
});

test('scan reads group details and the in-my-contacts flag', () => {
  const g = Object.fromEntries(scan.groups.map((x) => [x.name, x]));
  assert.equal(g.Family.created, 1609502400 * 1000, 'seconds become milliseconds');
  assert.equal(g.Work.created, 1700000000000, 'milliseconds stay as they are');
  assert.equal(g.Cricket.created, null);
  assert.equal(g.Family.desc, 'Family chat');
  assert.deepEqual([g.Family.owner.name, g.Family.owner.phone], ['Ravi Kumar', '919876543210']);
  assert.deepEqual([g.Work.owner.name, g.Work.owner.phone], ['Bob', '14155552671'], 'lid owner resolved to a phone');
  assert.equal(g.Cricket.owner, null);
  const saved = Object.fromEntries(flatten(scan).filter((m) => m.name).map((m) => [m.name, m.saved]));
  assert.deepEqual(saved, {
    'Ravi Kumar': true, // has a saved name
    Alice: true, // isMyContact
    'Acme Biz': false,
    Bob: false,
    'Hidden Hannah': false,
    'Lid Via Contact': true,
    Meena: false,
  });
});

test('groups with a cached name but no member data are listed as missing', () => {
  assert.deepEqual(scan.missing.map((m) => m.gid), ['g4@g.us', 'g5@g.us']);
});

test('merge keeps old groups, replaces rescanned ones, drops found groups from missing', () => {
  const saved = {
    groups: [
      { gid: 'g9@g.us', name: 'Old Group', members: [{ id: '911111111111@c.us', name: 'Old', phone: '911111111111', admin: true }] },
      { gid: 'g1@g.us', name: 'Family', members: [{ id: 'stale@c.us', name: 'Ex-member', phone: '', admin: false }] },
    ],
    missing: [{ gid: 'g2@g.us', name: 'Work' }],
  };
  const merged = mergeScan(saved, scan);
  assert.deepEqual(merged.groups.map((g) => g.gid).sort(), ['g1@g.us', 'g2@g.us', 'g3@g.us', 'g9@g.us']);
  const family = merged.groups.find((g) => g.gid === 'g1@g.us');
  assert.ok(!family.members.some((a) => a.name === 'Ex-member'), 'rescanned group uses fresh members');
  assert.deepEqual(merged.missing.map((m) => m.gid), ['g4@g.us', 'g5@g.us']);
  assert.deepEqual(mergeScan(null, scan).groups, scan.groups, 'first scan with no saved data');
});

test('scans saved by version 1 (admins only) still load', () => {
  const old = { groups: [{ gid: 'g1@g.us', name: 'Family', admins: [{ id: '919876543210@c.us', name: 'Ravi', phone: '919876543210' }] }] };
  assert.deepEqual(flatten(old), [{ id: '919876543210@c.us', name: 'Ravi', phone: '919876543210', admin: true, group: 'Family' }]);
  assert.equal(buildRows(flatten(old), {}, lib)[0][5], '', 'In My Contacts is blank, not a guessed No');
  assert.deepEqual(buildSummary(old, lib), [['Family', 1, 0, 0, '', '', '', '']]);
  const fresh = mergeScan(old, scan);
  assert.ok(flatten(fresh).some((m) => !m.admin), 'a rescan replaces the old admins-only group');
});

test('rows split country codes, hide hidden numbers by default', () => {
  const rows = buildRows(flatten(scan), {}, lib);
  const by = Object.fromEntries(rows.map((r) => [`${r[0]}/${r[1]}`, r]));
  assert.deepEqual(by['Family/Ravi Kumar'], ['Family', 'Ravi Kumar', '+919876543210', '+91', '9876543210', 'Yes']);
  assert.deepEqual(by['Family/Alice'], ['Family', 'Alice', '+447911123456', '+44', '7911123456', 'Yes']);
  assert.deepEqual(by['Work/Bob'], ['Work', 'Bob', '+14155552671', '+1', '4155552671', 'No']);
  assert.deepEqual(by['Work/Acme Biz'], ['Work', 'Acme Biz', '+99912345', '', '', 'No']);
  assert.equal(by['Work/Hidden Hannah'], undefined);
  assert.deepEqual(
    buildRows(flatten(scan), { includeHidden: true }, lib).find((r) => r[1] === 'Hidden Hannah'),
    ['Work', 'Hidden Hannah', '', '', '', 'No']
  );
});

test('rows are sorted by group, then name', () => {
  const rows = buildRows(flatten(scan), { includeHidden: true }, lib);
  const keys = rows.map((r) => r[0] + '|' + r[1]);
  assert.deepEqual(keys, [...keys].sort((a, b) => a.localeCompare(b)));
});

test('one row per person merges groups', () => {
  const rows = buildRows(flatten(scan), { onePerPerson: true }, lib);
  const ravi = rows.filter((r) => r[1] === 'Ravi Kumar');
  assert.equal(ravi.length, 1);
  assert.deepEqual(ravi[0][0].split(', ').sort(), ['Cricket', 'Family']);
});

test('person sheets: admins only, members only, and everyone with a role', () => {
  const [admins, members, all] = buildSheets(scan, { includeHidden: true }, lib);
  assert.deepEqual([admins.name, members.name, all.name], [SHEETS.admins, SHEETS.members, SHEETS.all]);
  assert.deepEqual(admins.headers, [...HEADERS, 'In My Contacts']);
  assert.equal(admins.rows.length, 7);
  assert.equal(members.rows.length, 5);
  assert.equal(all.rows.length, 12);
  assert.ok(members.rows.some((r) => r[1] === 'Meena' && r[2] === '+918888877777'));
  assert.ok(!members.rows.some((r) => r[1] === 'Ravi Kumar'), 'admins are not in the members sheet');
  assert.deepEqual(all.headers, [...PERSON_HEADERS, 'Role']);
  // Admins come first within each group.
  assert.deepEqual(all.rows.filter((r) => r[0] === 'Family').map((r) => [r[1], r[6]]), [
    ['Alice', 'Admin'], ['Ravi Kumar', 'Admin'], ['', 'Member'], ['Meena', 'Member'],
  ]);
});

test('one row per person: Role is Admin if they admin any of their groups', () => {
  const all = buildSheets(scan, { onePerPerson: true }, lib)[2].rows;
  const alice = all.filter((r) => r[1] === 'Alice');
  assert.equal(alice.length, 1);
  assert.deepEqual([alice[0][0], alice[0][6]], ['Cricket, Family', 'Admin']);
});

test('unique people: everyone once, most groups first, with group and admin counts', () => {
  const rows = buildUnique(flatten(scan), {}, lib);
  assert.deepEqual(rows.slice(0, 3), [
    ['Alice', '+447911123456', '+44', '7911123456', 'Yes', 2, 1, 'Cricket, Family'],
    ['Ravi Kumar', '+919876543210', '+91', '9876543210', 'Yes', 2, 2, 'Cricket, Family'],
    ['', '+333', '', '', 'No', 2, 0, 'Family, Work'], // unnamed people after named ones
  ]);
  assert.equal(new Set(rows.map((r) => r[1])).size, rows.length, 'no number appears twice');
  assert.ok(!rows.some((r) => r[0] === 'Hidden Hannah'), 'hidden numbers left out by default');
  assert.ok(buildUnique(flatten(scan), { includeHidden: true }, lib).some((r) => r[0] === 'Hidden Hannah'));
});

test('groups summary: counts and cached details per group', () => {
  assert.deepEqual(buildSummary(scan, lib), [
    ['Cricket', 1, 2, 1, '', '', '', ''],
    ['Family', 2, 2, 0, localDate(1609502400000), 'Ravi Kumar', '+919876543210', 'Family chat'],
    ['Work', 4, 1, 1, localDate(1700000000000), 'Bob', '+14155552671', ''],
  ]);
});

// A previous scan where Meena wasn't in Family yet and "Gone" was.
function previousScan() {
  const prev = structuredClone(scan);
  const family = prev.groups.find((g) => g.name === 'Family');
  family.members = family.members.filter((m) => m.name !== 'Meena');
  family.members.push({ id: '917777766666@c.us', name: 'Gone', phone: '917777766666', admin: false, saved: false });
  return prev;
}

test('diffScan finds who joined and left, only in groups present in both scans', () => {
  const prev = previousScan();
  prev.groups = prev.groups.filter((g) => g.name !== 'Work'); // Work is new in the fresh scan
  prev.groups.push({ gid: 'g3@g.us', name: 'Cricket', admins: [] }); // v1 save: no member list to compare
  prev.groups = prev.groups.filter((g, i, all) => all.findIndex((x) => x.gid === g.gid) === i);
  const d = diffScan(prev, scan);
  assert.equal(d.compared, 2, 'Cricket and Family');
  assert.deepEqual(d.joined.map((m) => [m.group, m.name]), [['Family', 'Meena']]);
  assert.deepEqual(d.left.map((m) => [m.group, m.name]), [['Family', 'Gone']]);
  assert.deepEqual(diffScan(null, scan), { compared: 0, joined: [], left: [] }, 'first scan compares nothing');
});

test('changes rows: group, name, number, Joined or Left', () => {
  const changes = diffScan(previousScan(), scan);
  assert.deepEqual(buildChanges(changes, {}, lib), [
    ['Family', 'Meena', '+918888877777', 'Joined'],
    ['Family', 'Gone', '+917777766666', 'Left'],
  ]);
  assert.deepEqual(buildChanges(null, {}, lib), []);
});

test('country of a number, and the countries in a scan', () => {
  assert.equal(countryOf('919876543210', lib), 'IN');
  assert.equal(countryOf('447911123456', lib), 'GG', '+44 7911 is allocated to Guernsey, not the UK mainland');
  assert.equal(countryOf('447400123456', lib), 'GB');
  assert.equal(countryOf('99912345', lib), '', 'unparseable');
  assert.equal(countryOf('', lib), '', 'hidden');
  assert.deepEqual(countryOptions(scan, lib), [{ code: 'IN', count: 2 }, { code: 'GG', count: 1 }, { code: 'US', count: 1 }]);
});

test('filterState narrows groups and country, including the changes', () => {
  const state = { ...scan, changes: diffScan(previousScan(), scan) };
  const onlyFamily = filterState(state, { gids: new Set(['g1@g.us']) }, lib);
  assert.deepEqual(onlyFamily.groups.map((g) => g.name), ['Family']);
  const india = filterState(state, { country: 'IN' }, lib);
  assert.deepEqual([...new Set(flatten(india).map((m) => m.name))].sort(), ['Meena', 'Ravi Kumar']);
  assert.equal(india.groups.length, 3, 'groups stay; only their members are narrowed');
  assert.deepEqual(india.changes.joined.map((m) => m.name), ['Meena']);
  assert.deepEqual(filterState(state, { gids: new Set(['g2@g.us']) }, lib).changes.joined, [], 'changes follow the group filter');
  assert.equal(filterState(scan, {}, lib).groups.length, 3, 'no filters keeps everything');
  assert.equal(filterState(null, {}, lib), null);
});

test('CSV has a UTF-8 marker, the header, and quoted commas', () => {
  const sheet = buildSheets(scan, { onePerPerson: true }, lib)[2];
  const csv = toCsv(sheet, XLSX);
  assert.ok(csv.startsWith('﻿Group Name,Name,Number with Country Code,'));
  assert.ok(csv.includes('"Cricket, Family",Ravi Kumar,+919876543210,+91,9876543210,Yes,Admin'));
  assert.equal(csv.trim().split('\n').length, sheet.rows.length + 1);
});

test('number list: every number once, with country code', () => {
  assert.deepEqual(numberList(flatten(scan), lib), ['+14155552671', '+333', '+444', '+447911123456', '+918888877777', '+919876543210', '+99912345']);
});

test('vCard: one card per number, skipping people already in your contacts', () => {
  const { text, count, skipped } = buildVcf(flatten(scan), lib);
  assert.equal(count, 4); // Acme Biz, Bob, Meena, and the unnamed +333
  assert.equal(skipped, 3); // Ravi Kumar, Alice, Lid Via Contact are saved contacts
  const cards = text.trim().split('\r\nEND:VCARD').filter((c) => c.trim());
  assert.equal(cards.length, 4);
  assert.ok(text.includes('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Bob\r\nN:;Bob;;;\r\nTEL;TYPE=CELL:+14155552671\r\nNOTE:WhatsApp groups: Work\r\nEND:VCARD'));
  assert.ok(text.includes('FN:+333'), 'unnamed people are named by their number');
  assert.ok(text.includes('NOTE:WhatsApp groups: Family\\, Work'), 'commas are escaped');
  assert.ok(text.trimEnd().endsWith('NOTE:WhatsApp groups: Family\\, Work\r\nEND:VCARD'), 'unnamed numbers come last');
  assert.ok(!text.includes('Ravi'));
});

for (const bookType of ['xls', 'xlsx']) {
  test(`${bookType} workbook has 6 sheets, bold headers, text numbers and numeric counts`, () => {
    const sheets = buildSheets({ ...scan, changes: diffScan(previousScan(), scan) }, { includeHidden: true }, lib);
    const buf = Buffer.from(exportFile(sheets, bookType, XLSX));
    if (bookType === 'xls') assert.equal(buf.subarray(0, 4).toString('hex'), 'd0cf11e0'); // OLE2 / BIFF8
    for (const i of [0, 1, 2, 3, 4, 5]) assert.deepEqual(boldness(buf, bookType, XLSX, i), { header: true, body: false }, `sheet ${i}`);
    const wb = XLSX.read(buf, { type: 'buffer' });
    assert.deepEqual(wb.SheetNames, Object.values(SHEETS));
    sheets.forEach(({ name, headers, rows }) => {
      const ws = wb.Sheets[name];
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      assert.deepEqual(aoa[0], headers);
      assert.equal(aoa.length, rows.length + 1);
      for (let r = 1; r <= rows.length; r++) {
        for (let c = 0; c < headers.length; c++) {
          const cell = ws[XLSX.utils.encode_cell({ r, c })];
          const want = typeof rows[r - 1][c] === 'number' ? 'n' : 's';
          if (cell) assert.equal(cell.t, want, `${name} cell ${r},${c}`);
        }
      }
    });
    const ravi = XLSX.utils.sheet_to_json(wb.Sheets[SHEETS.admins], { header: 1 }).find((r) => r[1] === 'Ravi Kumar');
    assert.equal(ravi[2], '+919876543210');
    assert.equal(ravi[3], '+91');
  });
}

test('xlsx has an autofilter over each sheet', () => {
  const sheets = buildSheets(scan, {}, lib);
  const wb = XLSX.read(exportFile(sheets, 'xlsx', XLSX));
  assert.equal(wb.Sheets[SHEETS.admins]['!autofilter'].ref, `A1:F${sheets[0].rows.length + 1}`);
  assert.equal(wb.Sheets[SHEETS.all]['!autofilter'].ref, `A1:G${sheets[2].rows.length + 1}`);
  assert.equal(wb.Sheets[SHEETS.unique]['!autofilter'].ref, `A1:H${sheets[3].rows.length + 1}`);
  assert.equal(wb.Sheets[SHEETS.summary]['!autofilter'].ref, `A1:H${sheets[4].rows.length + 1}`);
});

test('an empty sheet still gets its header row', () => {
  const state = { groups: [{ gid: 'g@g.us', name: 'G', members: [{ id: 'x@c.us', name: 'Solo', phone: '919876543210', admin: true }] }] };
  const sheets = buildSheets(state, {}, lib);
  assert.equal(sheets[1].rows.length, 0);
  for (const bookType of ['xls', 'xlsx']) {
    const buf = Buffer.from(exportFile(sheets, bookType, XLSX));
    const aoa = XLSX.utils.sheet_to_json(XLSX.read(buf).Sheets[SHEETS.members], { header: 1 });
    assert.deepEqual(aoa, [PERSON_HEADERS]);
  }
});

test('a header patch failure still returns a valid, unbolded file', () => {
  const XL = { ...XLSX, CFB: { ...XLSX.CFB, read: () => { throw new Error('layout changed'); } } };
  const warn = console.warn;
  console.warn = () => {};
  try {
    const out = exportFile([{ name: 'S', headers: HEADERS, rows: [['G', 'N', '+91', '+91', '9']] }], 'xls', XL);
    assert.equal(XLSX.utils.sheet_to_json(XLSX.read(out).Sheets.S, { header: 1 })[1][0], 'G');
  } finally {
    console.warn = warn;
  }
});
