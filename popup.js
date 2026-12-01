const $ = (id) => document.getElementById(id);
const KEY = 'scan';
let state = null; // { groups, missing, scannedAt }, persisted in chrome.storage.local

const MIME = {
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function status(msg, kind = '') {
  $('status').textContent = msg;
  $('status').className = kind;
}

function render() {
  const people = flatten(state);
  const admins = people.filter((p) => p.admin).length;
  $('tally').classList.toggle('empty', !state);
  $('groups').textContent = state ? state.groups.length : '–';
  $('admins').textContent = state ? admins : '–';
  $('members').textContent = state ? people.length - admins : '–';
  $('hidden').textContent = state ? people.filter((p) => !p.phone).length : '–';
  for (const id of ['xls', 'xlsx', 'pdf']) $(id).disabled = people.length === 0;
  $('clear').disabled = !state;
  $('scannedAt').textContent = state
    ? `Saved ${new Date(state.scannedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
    : 'No saved scan yet';

  const missing = state?.missing || [];
  $('missing').hidden = missing.length === 0;
  $('missingCount').textContent = missing.length;
  $('missingList').replaceChildren(
    ...missing.map((m) => Object.assign(document.createElement('li'), { textContent: m.name }))
  );
}

$('scan').addEventListener('click', async () => {
  $('scan').disabled = true;
  $('scan').textContent = 'Scanning…';
  status('Reading WhatsApp’s cache…');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url?.startsWith('https://web.whatsapp.com/')) {
      throw new Error('This tab isn’t WhatsApp Web. Open web.whatsapp.com, log in, then scan again.');
    }
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: scanWhatsApp });
    const added = result.groups.filter((g) => !state?.groups.some((s) => s.gid === g.gid)).length;
    state = { ...mergeScan(state, result), scannedAt: Date.now() };
    await chrome.storage.local.set({ [KEY]: state });
    render();
    if (state.groups.length === 0) {
      status('No groups found yet. Open the Group info panel of a few groups in WhatsApp, then scan again.', 'error');
    } else {
      status(`Scan complete. ${added} new group${added === 1 ? '' : 's'} added.`, 'ok');
    }
  } catch (e) {
    status(e.message || String(e), 'error');
  } finally {
    $('scan').disabled = false;
    $('scan').textContent = 'Scan groups';
  }
});

function currentOptions() {
  return { includeHidden: $('includeHidden').checked, onePerPerson: $('onePerPerson').checked };
}

function download(bookType) {
  const sheets = buildSheets(flatten(state), currentOptions(), libphonenumber);
  if (!sheets[2].rows.length) return status('Nothing to export with these options. Try including hidden numbers.', 'error');
  const url = URL.createObjectURL(new Blob([exportFile(sheets, bookType, XLSX)], { type: MIME[bookType] }));
  const a = Object.assign(document.createElement('a'), {
    href: url,
    download: `wa-group-numbers-${new Date().toLocaleDateString('sv-SE')}.${bookType}`, // local YYYY-MM-DD
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  status(`Exported ${plural(sheets[0].rows.length, 'admin')} and ${plural(sheets[1].rows.length, 'member')}.`, 'ok');
}

$('xls').addEventListener('click', () => download('xls'));
$('xlsx').addEventListener('click', () => download('xlsx'));
$('pdf').addEventListener('click', () => {
  const o = currentOptions();
  chrome.tabs.create({ url: `report.html?hidden=${+o.includeHidden}&merge=${+o.onePerPerson}` });
});
$('clear').addEventListener('click', async () => {
  await chrome.storage.local.remove(KEY);
  state = null;
  render();
  status('Saved data cleared.', 'ok');
});

chrome.storage.local.get(KEY).then((r) => {
  state = r[KEY] || null;
  render();
});
