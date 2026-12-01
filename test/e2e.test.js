// Loads the unpacked extension in real Chromium and drives the popup against a fake web.whatsapp.com
// (network is intercepted, nothing reaches WhatsApp) seeded with the same mock IndexedDB.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { chromium } = require('playwright');
const XLSX = require('../lib/xlsx.full.min.js');
const { DATA, seedAll, boldness } = require('./fixtures.js');
const { SHEETS } = require('../extract.js');

const EXT = path.resolve(__dirname, '..');
let ctx, wa, popup;

test.before(async () => {
  ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', // bundled Chromium; branded Chrome no longer accepts --load-extension
    headless: true,
    acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  // Real print() opens a dialog; record calls instead so tests can assert the report auto-prints.
  await ctx.addInitScript(() => { window.print = () => { window.printCalls = (window.printCalls || 0) + 1; }; });
  await ctx.route('https://web.whatsapp.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>loading</title><script>(${seedAll})(${JSON.stringify(DATA)}).then(() => document.title = 'seeded')</script>`,
    })
  );
  wa = await ctx.newPage();
  await wa.goto('https://web.whatsapp.com/');
  await wa.waitForFunction(() => document.title === 'seeded');

  const page = await ctx.newPage();
  await page.goto('chrome://extensions');
  const id = await page.locator('extensions-item').first().getAttribute('id');
  await page.close();

  popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
});

test.after(() => ctx?.close());

async function openPopup() {
  await popup.reload();
  // Opened as a tab, the popup is itself the active tab; point it at the WhatsApp tab instead.
  await popup.evaluate(() => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = () => query({ url: 'https://web.whatsapp.com/*' });
  });
}

const text = (sel) => popup.locator(sel).textContent();

test('scan shows stats and groups without member data', async () => {
  await openPopup();
  assert.equal(await text('#groups'), '–');
  assert.ok(await popup.locator('#xls').isDisabled());
  await popup.click('#scan');
  await popup.waitForFunction(() => document.getElementById('groups').textContent === '3');
  assert.equal(await text('#admins'), '7');
  assert.equal(await text('#members'), '5');
  assert.equal(await text('#hidden'), '2');
  assert.equal(await text('#missingCount'), '2');
  const missing = await popup.locator('#missingList li').allTextContents();
  assert.deepEqual(missing, ['Neighbours', '<img src=x onerror="window.pwned=1">']);
  assert.equal(await popup.locator('#missingList img').count(), 0, 'group names must render as text');
  assert.equal(await popup.evaluate(() => window.pwned), undefined);
});

test('xls download has five sheets of text cells with bold headers', async () => {
  await popup.check('#includeHidden');
  const [download] = await Promise.all([popup.waitForEvent('download'), popup.click('#xls')]);
  assert.match(download.suggestedFilename(), /^wa-group-numbers-\d{4}-\d{2}-\d{2}\.xls$/);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wa-e2e-')), download.suggestedFilename());
  await download.saveAs(file);
  const wb = XLSX.read(fs.readFileSync(file));
  assert.deepEqual(wb.SheetNames, Object.values(SHEETS));
  const aoa = (name) => XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
  assert.equal(aoa(SHEETS.admins).length, 8); // header + 7 admins incl. hidden
  assert.equal(aoa(SHEETS.members).length, 6); // header + 5 members incl. hidden
  assert.equal(aoa(SHEETS.all).length, 13);
  assert.equal(aoa(SHEETS.unique).length, 10); // header + 9 different people
  assert.ok(aoa(SHEETS.admins).some((r) => r.join('|') === 'Family|Ravi Kumar|+919876543210|+91|9876543210|Yes'));
  assert.ok(aoa(SHEETS.members).some((r) => r.join('|') === 'Family|Meena|+918888877777|+91|8888877777|No'));
  assert.ok(aoa(SHEETS.all).some((r) => r.join('|') === 'Family|Meena|+918888877777|+91|8888877777|No|Member'));
  assert.ok(aoa(SHEETS.unique).some((r) => r.join('|') === 'Ravi Kumar|+919876543210|+91|9876543210|Yes|2|2|Cricket, Family'));
  const family = aoa(SHEETS.summary).find((r) => r[0] === 'Family');
  assert.deepEqual([family[1], family[2], family[3], family[5], family[7]], [2, 2, 0, 'Ravi Kumar', 'Family chat']);
  assert.equal(wb.Sheets[SHEETS.members].C2.t, 's');
  assert.equal(wb.Sheets[SHEETS.summary].B2.t, 'n', 'counts are numbers');
  for (const i of [0, 1, 2, 3, 4]) assert.deepEqual(boldness(fs.readFileSync(file), 'xls', XLSX, i), { header: true, body: false });
});

test('one row per person and xlsx download', async () => {
  await popup.uncheck('#includeHidden');
  await popup.check('#onePerPerson');
  const [download] = await Promise.all([popup.waitForEvent('download'), popup.click('#xlsx')]);
  assert.match(download.suggestedFilename(), /\.xlsx$/);
  const wb = XLSX.read(fs.readFileSync(await download.path()));
  const aoa = (name) => XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1 });
  assert.equal(aoa(SHEETS.admins).filter((r) => r[1] === 'Ravi Kumar').length, 1);
  assert.equal(await text('#status'), `Exported ${aoa(SHEETS.admins).length - 1} admins and ${aoa(SHEETS.members).length - 1} members.`);
});

test('PDF opens a printable A4 report of admins and members, listed by group', async () => {
  await popup.uncheck('#onePerPerson');
  const [report] = await Promise.all([ctx.waitForEvent('page'), popup.click('#pdf')]);
  await report.waitForSelector('tr.group');
  assert.match(await report.title(), /^wa-group-numbers-\d{4}-\d{2}-\d{2}$/, 'title becomes the PDF file name');
  assert.deepEqual(await report.locator('tr.group th').allTextContents(), [
    'Cricket1 admin and 1 member',
    'Family2 admins and 2 members',
    'Work3 admins and 1 member',
  ]);
  assert.equal(
    await report.locator('#summary').textContent(),
    '6 admins and 4 members across 3 groups. 2 people with a hidden number are not included.'
  );
  const rows = await report.locator('tbody tr').allTextContents();
  assert.ok(rows.some((r) => r === 'Ravi KumarAdmin+919876543210+919876543210'));
  assert.ok(rows.some((r) => r === 'MeenaMember+918888877777+918888877777'));
  await report.waitForFunction(() => window.printCalls === 1);
  const pdf = await report.pdf({ preferCSSPageSize: true, printBackground: true });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  await report.close();
});

test('PDF in one-row-per-person mode adds a Groups column and shows hidden numbers', async () => {
  await popup.check('#onePerPerson');
  await popup.check('#includeHidden');
  const [report] = await Promise.all([ctx.waitForEvent('page'), popup.click('#pdf')]);
  await report.waitForSelector('tbody tr');
  assert.equal((await report.locator('thead th').allTextContents()).at(-1), 'Groups');
  const rows = await report.locator('tbody tr').allTextContents();
  assert.ok(rows.some((r) => r.startsWith('Hidden Hannah') && r.includes('Hidden')));
  assert.ok(rows.some((r) => r.startsWith('Ravi Kumar') && r.endsWith('Cricket, Family')));
  await report.close();
});

test('results persist after reopening, and Clear removes them', async () => {
  await openPopup();
  assert.equal(await text('#groups'), '3', 'saved data loads without scanning');
  assert.ok(!(await popup.locator('#xls').isDisabled()));
  assert.match(await text('#scannedAt'), /^Saved /);

  await popup.click('#clear');
  assert.equal(await text('#groups'), '–');
  await openPopup();
  assert.equal(await text('#groups'), '–', 'cleared data stays cleared');
  assert.equal(await popup.evaluate(() => chrome.storage.local.get(null).then((o) => Object.keys(o).length)), 0);
});

test('rescan merges into saved data instead of replacing it', async () => {
  await popup.click('#scan');
  await popup.waitForFunction(() => document.getElementById('groups').textContent === '3');
  // Simulate a group saved from an earlier session that is no longer in the cache.
  await popup.evaluate(async () => {
    const { scan } = await chrome.storage.local.get('scan');
    scan.groups.push({ gid: 'old@g.us', name: 'Old Group', admins: [{ id: '911111111111@c.us', name: 'Old', phone: '911111111111' }] });
    await chrome.storage.local.set({ scan });
  });
  await openPopup();
  await popup.click('#scan');
  await popup.waitForFunction(() => /new group/.test(document.getElementById('status').textContent));
  assert.equal(await text('#groups'), '4');
  assert.match(await text('#status'), /0 new groups added/);
});

test('scan from a non-WhatsApp tab shows a clear error', async () => {
  await popup.evaluate(() => { chrome.tabs.query = async () => [{ id: 1, url: 'https://example.com/' }]; });
  await popup.click('#scan');
  await popup.waitForFunction(() => document.getElementById('status').className === 'error');
  assert.match(await text('#status'), /Open web\.whatsapp\.com/);
});
