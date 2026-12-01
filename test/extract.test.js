require('fake-indexeddb/auto');
const test = require('node:test');
const assert = require('node:assert/strict');
// Test the exact vendored bundles the extension ships.
const lib = require('../lib/libphonenumber-min.js');
const XLSX = require('../lib/xlsx.full.min.js');
const { scanWhatsApp, mergeScan, flatten, buildRows, buildSheets, exportFile, HEADERS, SHEETS } = require('../extract.js');
const { DATA, seedAll, boldness } = require('./fixtures.js');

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
  const fresh = mergeScan(old, scan);
  assert.ok(flatten(fresh).some((m) => !m.admin), 'a rescan replaces the old admins-only group');
});

test('rows split country codes, hide hidden numbers by default', () => {
  const rows = buildRows(flatten(scan), {}, lib);
  const by = Object.fromEntries(rows.map((r) => [`${r[0]}/${r[1]}`, r]));
  assert.deepEqual(by['Family/Ravi Kumar'], ['Family', 'Ravi Kumar', '+919876543210', '+91', '9876543210']);
  assert.deepEqual(by['Family/Alice'], ['Family', 'Alice', '+447911123456', '+44', '7911123456']);
  assert.deepEqual(by['Work/Bob'], ['Work', 'Bob', '+14155552671', '+1', '4155552671']);
  assert.deepEqual(by['Work/Acme Biz'], ['Work', 'Acme Biz', '+99912345', '', '']);
  assert.equal(by['Work/Hidden Hannah'], undefined);
  assert.deepEqual(
    buildRows(flatten(scan), { includeHidden: true }, lib).find((r) => r[1] === 'Hidden Hannah'),
    ['Work', 'Hidden Hannah', '', '', '']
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

test('three sheets: admins only, members only, and everyone with a role', () => {
  const [admins, members, all] = buildSheets(flatten(scan), { includeHidden: true }, lib);
  assert.deepEqual([admins.name, members.name, all.name], [SHEETS.admins, SHEETS.members, SHEETS.all]);
  assert.equal(admins.rows.length, 7);
  assert.equal(members.rows.length, 5);
  assert.equal(all.rows.length, 12);
  assert.ok(members.rows.some((r) => r[1] === 'Meena' && r[2] === '+918888877777'));
  assert.ok(!members.rows.some((r) => r[1] === 'Ravi Kumar'), 'admins are not in the members sheet');
  assert.deepEqual(all.headers, [...HEADERS, 'Role']);
  // Admins come first within each group.
  assert.deepEqual(all.rows.filter((r) => r[0] === 'Family').map((r) => [r[1], r[5]]), [
    ['Alice', 'Admin'], ['Ravi Kumar', 'Admin'], ['', 'Member'], ['Meena', 'Member'],
  ]);
});

test('one row per person: Role is Admin if they admin any of their groups', () => {
  const all = buildSheets(flatten(scan), { onePerPerson: true }, lib)[2].rows;
  const alice = all.filter((r) => r[1] === 'Alice');
  assert.equal(alice.length, 1);
  assert.deepEqual([alice[0][0], alice[0][5]], ['Cricket, Family', 'Admin']);
});

for (const bookType of ['xls', 'xlsx']) {
  test(`${bookType} workbook has 3 sheets, bold headers and text number cells`, () => {
    const sheets = buildSheets(flatten(scan), { includeHidden: true }, lib);
    const buf = Buffer.from(exportFile(sheets, bookType, XLSX));
    if (bookType === 'xls') assert.equal(buf.subarray(0, 4).toString('hex'), 'd0cf11e0'); // OLE2 / BIFF8
    for (const i of [0, 1, 2]) assert.deepEqual(boldness(buf, bookType, XLSX, i), { header: true, body: false }, `sheet ${i}`);
    const wb = XLSX.read(buf, { type: 'buffer' });
    assert.deepEqual(wb.SheetNames, [SHEETS.admins, SHEETS.members, SHEETS.all]);
    sheets.forEach(({ name, headers, rows }) => {
      const ws = wb.Sheets[name];
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      assert.deepEqual(aoa[0], headers);
      assert.equal(aoa.length, rows.length + 1);
      for (let r = 1; r <= rows.length; r++) {
        for (const c of [2, 3, 4]) {
          const cell = ws[XLSX.utils.encode_cell({ r, c })];
          if (cell) assert.equal(cell.t, 's', `${name} cell ${r},${c} must be text`);
        }
      }
    });
    const ravi = XLSX.utils.sheet_to_json(wb.Sheets[SHEETS.admins], { header: 1 }).find((r) => r[1] === 'Ravi Kumar');
    assert.equal(ravi[2], '+919876543210');
    assert.equal(ravi[3], '+91');
  });
}

test('xlsx has an autofilter over each sheet', () => {
  const sheets = buildSheets(flatten(scan), {}, lib);
  const wb = XLSX.read(exportFile(sheets, 'xlsx', XLSX));
  assert.equal(wb.Sheets[SHEETS.admins]['!autofilter'].ref, `A1:E${sheets[0].rows.length + 1}`);
  assert.equal(wb.Sheets[SHEETS.all]['!autofilter'].ref, `A1:F${sheets[2].rows.length + 1}`);
});

test('an empty sheet still gets its header row', () => {
  const sheets = buildSheets([{ id: 'x@c.us', name: 'Solo', phone: '919876543210', admin: true, group: 'G' }], {}, lib);
  assert.equal(sheets[1].rows.length, 0);
  for (const bookType of ['xls', 'xlsx']) {
    const buf = Buffer.from(exportFile(sheets, bookType, XLSX));
    const aoa = XLSX.utils.sheet_to_json(XLSX.read(buf).Sheets[SHEETS.members], { header: 1 });
    assert.deepEqual(aoa, [HEADERS]);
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
