require('fake-indexeddb/auto');
const test = require('node:test');
const assert = require('node:assert/strict');
// Test the exact vendored bundles the extension ships.
const lib = require('../lib/libphonenumber-min.js');
const XLSX = require('../lib/xlsx.full.min.js');
const { scanWhatsApp, mergeScan, flatten, buildRows, exportFile, HEADERS } = require('../extract.js');
const { DATA, seedAll, boldness } = require('./fixtures.js');

test.before(() => seedAll(DATA));

let scan;
test('scan reads every DB and parses all ID/field shapes', async () => {
  const before = (await indexedDB.databases()).length;
  // Rebuild from source like chrome.scripting does: fails if the function leans on outer scope.
  scan = await require('node:vm').runInThisContext(`(${scanWhatsApp})`)();
  assert.equal((await indexedDB.databases()).length, before, 'scan must not create databases');
  assert.equal(scan.groups.length, 3); // message store skipped
  const got = flatten(scan).map(({ group, name, phone }) => [group, name, phone]);
  assert.deepEqual(got.sort(), [
    ['Cricket', 'Ravi Kumar', '919876543210'],
    ['Family', 'Alice', '447911123456'],
    ['Family', 'Ravi Kumar', '919876543210'],
    ['Work', 'Acme Biz', '99912345'],
    ['Work', 'Bob', '14155552671'],
    ['Work', 'Hidden Hannah', ''],
    ['Work', 'Lid Via Contact', '444'],
  ]);
});

test('groups with a cached name but no member data are listed as missing', () => {
  assert.deepEqual(scan.missing.map((m) => m.gid), ['g4@g.us', 'g5@g.us']);
});

test('merge keeps old groups, replaces rescanned ones, drops found groups from missing', () => {
  const saved = {
    groups: [
      { gid: 'g9@g.us', name: 'Old Group', admins: [{ id: '911111111111@c.us', name: 'Old', phone: '911111111111' }] },
      { gid: 'g1@g.us', name: 'Family', admins: [{ id: 'stale@c.us', name: 'Ex-admin', phone: '' }] },
    ],
    missing: [{ gid: 'g2@g.us', name: 'Work' }],
  };
  const merged = mergeScan(saved, scan);
  assert.deepEqual(merged.groups.map((g) => g.gid).sort(), ['g1@g.us', 'g2@g.us', 'g3@g.us', 'g9@g.us']);
  const family = merged.groups.find((g) => g.gid === 'g1@g.us');
  assert.ok(!family.admins.some((a) => a.name === 'Ex-admin'), 'rescanned group uses fresh admins');
  assert.deepEqual(merged.missing.map((m) => m.gid), ['g4@g.us', 'g5@g.us']);
  assert.deepEqual(mergeScan(null, scan).groups, scan.groups, 'first scan with no saved data');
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

for (const bookType of ['xls', 'xlsx']) {
  test(`${bookType} workbook has 5 columns and text number cells`, () => {
    const rows = buildRows(flatten(scan), { includeHidden: true }, lib);
    const buf = Buffer.from(exportFile(rows, bookType, XLSX));
    if (bookType === 'xls') assert.equal(buf.subarray(0, 4).toString('hex'), 'd0cf11e0'); // OLE2 / BIFF8
    assert.deepEqual(boldness(buf, bookType, XLSX), { header: true, body: false });
    const wb = XLSX.read(buf, { type: 'buffer' });
    assert.deepEqual(wb.SheetNames, ['Group Admins']);
    const ws = wb.Sheets['Group Admins'];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    assert.deepEqual(aoa[0], HEADERS);
    assert.equal(aoa.length, rows.length + 1);
    for (let r = 1; r <= rows.length; r++) {
      for (const c of [2, 3, 4]) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell) assert.equal(cell.t, 's', `cell ${r},${c} must be text`);
      }
    }
    const ravi = aoa.find((r) => r[1] === 'Ravi Kumar');
    assert.equal(ravi[2], '+919876543210');
    assert.equal(ravi[3], '+91');
  });
}

test('xlsx has an autofilter over the data', () => {
  const rows = buildRows(flatten(scan), {}, lib);
  const ws = XLSX.read(exportFile(rows, 'xlsx', XLSX)).Sheets['Group Admins'];
  assert.equal(ws['!autofilter'].ref, `A1:E${rows.length + 1}`);
});

test('a header patch failure still returns a valid, unbolded file', () => {
  const XL = { ...XLSX, CFB: { ...XLSX.CFB, read: () => { throw new Error('layout changed'); } } };
  const warn = console.warn;
  console.warn = () => {};
  try {
    const out = exportFile([['G', 'N', '+91', '+91', '9']], 'xls', XL);
    assert.equal(XLSX.utils.sheet_to_json(XLSX.read(out).Sheets['Group Admins'], { header: 1 })[1][0], 'G');
  } finally {
    console.warn = warn;
  }
});
