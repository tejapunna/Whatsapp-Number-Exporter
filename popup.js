const $ = (id) => document.getElementById(id);
const KEY = 'scan';
let state = null; // { groups, missing, scannedAt, changes }, persisted in chrome.storage.local
let selected = null; // Set of group ids to export, or null for all groups

const MIME = {
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
  vcf: 'text/vcard;charset=utf-8',
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fmt = (t) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const regionNames = new Intl.DisplayNames([navigator.language, 'en'], { type: 'region' });

function status(msg, kind = '') {
  $('status').textContent = msg;
  $('status').className = kind;
}

// Builds DOM with properties only (textContent, never innerHTML): names come from other people.
function el(tag, { dataset = {}, ...props } = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  Object.assign(e.dataset, dataset);
  e.append(...children);
  return e;
}

// What every export uses: the saved scan narrowed by the group and country filters.
const view = () => filterState(state, { gids: selected, country: $('country').value }, libphonenumber);
const options = () => ({ includeHidden: $('includeHidden').checked, onePerPerson: $('onePerPerson').checked });

// Rebuilds the filter controls from the saved scan, keeping the current choices where possible.
function renderFilters() {
  const groups = [...(state?.groups || [])].sort((a, b) => a.name.localeCompare(b.name));
  if (selected) selected = new Set(groups.map((g) => g.gid).filter((gid) => selected.has(gid)));
  $('groupList').replaceChildren(
    ...groups.map((g) =>
      el('li', { dataset: { name: g.name.toLowerCase() } },
        el('label', {},
          el('input', { type: 'checkbox', checked: !selected || selected.has(g.gid), dataset: { gid: g.gid } }),
          el('span', { className: 'name', textContent: g.name, title: g.name }),
          el('span', { className: 'count', textContent: (g.members || g.admins).length })))
    )
  );
  filterGroupList();

  const current = $('country').value;
  const codes = countryOptions(state, libphonenumber);
  $('country').replaceChildren(
    el('option', { value: '', textContent: 'All countries' }),
    ...codes.map(({ code, count }) =>
      el('option', { value: code, textContent: `${regionNames.of(code)} +${libphonenumber.getCountryCallingCode(code)} (${count})` }))
  );
  $('country').value = codes.some((c) => c.code === current) ? current : '';
  $('filters').hidden = !state;
}

function renderStats() {
  const v = view();
  const people = flatten(v);
  const admins = people.filter((p) => p.admin).length;
  $('tally').classList.toggle('empty', !state);
  $('groups').textContent = state ? v.groups.length : '–';
  $('admins').textContent = state ? admins : '–';
  $('members').textContent = state ? people.length - admins : '–';
  $('hidden').textContent = state ? people.filter((p) => !p.phone).length : '–';
  for (const id of ['xls', 'xlsx', 'pdf', 'csv', 'vcf', 'copy']) $(id).disabled = people.length === 0;
  $('clear').disabled = !state;
  $('scannedAt').textContent = state ? `Saved ${fmt(state.scannedAt)}` : 'No saved scan yet';
  const total = state?.groups.length || 0;
  $('groupSummary').textContent = selected ? `${selected.size} of ${total}` : `all ${total}`;

  const missing = state?.missing || [];
  $('missing').hidden = missing.length === 0;
  $('missingCount').textContent = missing.length;
  $('missingList').replaceChildren(...missing.map((m) => el('li', { textContent: m.name })));

  const { joined = [], left = [], since } = v?.changes || {};
  $('changes').hidden = joined.length + left.length === 0;
  $('changesSummary').textContent = `${joined.length} joined, ${left.length} left since your scan on ${since ? fmt(since) : 'an earlier date'}`;
  const who = (m) => m.name || (m.phone ? splitNumber(m.phone, libphonenumber)[0] : 'Hidden number');
  $('changesList').replaceChildren(
    ...joined.map((m) => el('li', { className: 'joined', textContent: `${who(m)} joined ${m.group}` })),
    ...left.map((m) => el('li', { className: 'left', textContent: `${who(m)} left ${m.group}` }))
  );
}

function render() {
  renderFilters();
  renderStats();
}

function filterGroupList() {
  const q = $('groupSearch').value.trim().toLowerCase();
  for (const li of $('groupList').children) li.hidden = !!q && !li.dataset.name.includes(q);
}

$('groupList').addEventListener('change', () => {
  const boxes = [...$('groupList').querySelectorAll('input')];
  const checked = boxes.filter((b) => b.checked).map((b) => b.dataset.gid);
  selected = checked.length === boxes.length ? null : new Set(checked);
  renderStats();
});
$('groupSearch').addEventListener('input', filterGroupList);
$('pickAll').addEventListener('click', () => {
  selected = null;
  for (const b of $('groupList').querySelectorAll('input')) b.checked = true;
  renderStats();
});
$('pickNone').addEventListener('click', () => {
  selected = new Set();
  for (const b of $('groupList').querySelectorAll('input')) b.checked = false;
  renderStats();
});
$('country').addEventListener('change', renderStats);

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
    const diff = diffScan(state, result);
    const changes = diff.compared ? { since: state.scannedAt, joined: diff.joined, left: diff.left } : state?.changes || null;
    state = { ...mergeScan(state, result), scannedAt: Date.now(), changes };
    await chrome.storage.local.set({ [KEY]: state });
    render();
    if (state.groups.length === 0) {
      status('No groups found yet. Open the Group info panel of a few groups in WhatsApp, then scan again.', 'error');
    } else {
      const moves = diff.compared ? ` ${diff.joined.length} joined and ${diff.left.length} left since the last scan.` : '';
      status(`Scan complete. ${plural(added, 'new group')} added.${moves}`, 'ok');
    }
  } catch (e) {
    status(e.message || String(e), 'error');
  } finally {
    $('scan').disabled = false;
    $('scan').textContent = 'Scan groups';
  }
});

function save(data, ext) {
  const url = URL.createObjectURL(new Blob([data], { type: MIME[ext] }));
  // Local YYYY-MM-DD in the file name.
  el('a', { href: url, download: `wa-group-numbers-${new Date().toLocaleDateString('sv-SE')}.${ext}` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const nothing = () => status('Nothing to export with these filters and options. Try including hidden numbers.', 'error');

function downloadExcel(bookType) {
  const sheets = buildSheets(view(), options(), libphonenumber);
  if (!sheets[2].rows.length) return nothing();
  save(exportFile(sheets, bookType, XLSX), bookType);
  status(`Exported ${plural(sheets[0].rows.length, 'admin')} and ${plural(sheets[1].rows.length, 'member')}.`, 'ok');
}

$('xls').addEventListener('click', () => downloadExcel('xls'));
$('xlsx').addEventListener('click', () => downloadExcel('xlsx'));

$('csv').addEventListener('click', () => {
  const sheet = buildSheets(view(), options(), libphonenumber)[2]; // Admins and members, with Role
  if (!sheet.rows.length) return nothing();
  save(toCsv(sheet, XLSX), 'csv');
  status(`Exported ${plural(sheet.rows.length, 'row')} to CSV.`, 'ok');
});

$('vcf').addEventListener('click', () => {
  const { text, count, skipped } = buildVcf(flatten(view()), libphonenumber);
  if (!count) {
    return status(skipped ? 'Everyone with a number is already in your contacts.' : 'No numbers to export with these filters.', 'error');
  }
  save(text, 'vcf');
  status(`Exported ${plural(count, 'contact')}.${skipped ? ` Skipped ${skipped} already in your contacts.` : ''}`, 'ok');
});

$('copy').addEventListener('click', async () => {
  const numbers = numberList(flatten(view()), libphonenumber);
  if (!numbers.length) return status('No numbers to copy with these filters.', 'error');
  try {
    await navigator.clipboard.writeText(numbers.join('\n'));
    status(`Copied ${plural(numbers.length, 'number')}, one per line.`, 'ok');
  } catch (e) {
    status(`Couldn’t copy: ${e.message || e}`, 'error');
  }
});

$('pdf').addEventListener('click', () => {
  const o = options();
  const params = new URLSearchParams({ hidden: +o.includeHidden, merge: +o.onePerPerson });
  if ($('country').value) params.set('country', $('country').value);
  if (selected) params.set('groups', [...selected].join(','));
  chrome.tabs.create({ url: `report.html?${params}` });
});

$('clear').addEventListener('click', async () => {
  await chrome.storage.local.remove(KEY);
  state = null;
  selected = null;
  render();
  status('Saved data cleared.', 'ok');
});

chrome.storage.local.get(KEY).then((r) => {
  state = r[KEY] || null;
  render();
});
