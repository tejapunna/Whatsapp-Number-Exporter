const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const opts = { includeHidden: params.get('hidden') === '1', onePerPerson: params.get('merge') === '1' };
const fmt = (t) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const people = (n) => (n === 1 ? '1 person' : `${n} people`);

// All values come from other people's WhatsApp profiles: build DOM with textContent only.
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

function row(cells) {
  const tr = el('tr');
  for (const [text, cls] of cells) tr.append(el('td', text, cls));
  return tr;
}

const nameCell = (name) => (name ? [name] : ['Name unknown', 'unknown']);
const roleCell = (r) => [r[6], r[6] === 'Admin' ? 'admin' : 'member'];
const numberCells = (r) => (r[2] ? [[r[2], 'num'], [r[3], 'num'], [r[4], 'num']] : [['Hidden', 'unknown'], [''], ['']]);

// Same filters as the popup: ?country=IN&groups=<gid>,<gid> (absent means all).
const filters = {
  country: params.get('country') || '',
  gids: params.has('groups') ? new Set(params.get('groups').split(',').filter(Boolean)) : null,
};

chrome.storage.local.get('scan').then(({ scan: saved }) => {
  const today = new Date().toLocaleDateString('sv-SE');
  document.title = `wa-group-numbers-${today}`; // Chrome uses the title as the PDF file name

  const scan = filterState(saved, filters, libphonenumber);
  const all = flatten(scan);
  if (!all.length) {
    const why = saved
      ? 'Nothing matches the filters chosen in the extension.'
      : 'No saved scan. Open WhatsApp Web, click the extension icon and choose Scan groups first.';
    $('summary').replaceWith(el('p', why, 'empty'));
    $('print').disabled = true;
    return;
  }

  const rows = buildRows(all, { ...opts, role: true }, libphonenumber);
  const groups = new Set(scan.groups.map((g) => g.gid)).size;
  const hidden = all.filter((a) => !a.phone).length;
  const tally = (list) => {
    const admins = list.filter((r) => r[6] === 'Admin').length;
    return `${plural(admins, 'admin')} and ${plural(list.length - admins, 'member')}`;
  };
  const narrowed = [
    filters.gids && `${plural(scan.groups.length, 'selected group')}`,
    filters.country && `${new Intl.DisplayNames([navigator.language, 'en'], { type: 'region' }).of(filters.country)} numbers only`,
  ].filter(Boolean);
  $('subtitle').textContent = [opts.onePerPerson ? 'One row per person' : 'Listed by group', ...narrowed].join(', ');
  $('meta').append(el('div', `Generated ${fmt(Date.now())}`), el('div', `Scan saved ${fmt(scan.scannedAt)}`));

  const summary = $('summary');
  summary.append(el('strong', opts.onePerPerson ? people(rows.length) : tally(rows)), ` across ${plural(groups, 'group')}.`);
  if (hidden) {
    summary.append(
      opts.includeHidden
        ? ` ${people(hidden)} with a hidden number ${hidden === 1 ? 'is' : 'are'} listed without one.`
        : ` ${people(hidden)} with a hidden number ${hidden === 1 ? 'is' : 'are'} not included.`
    );
  }

  const table = $('table');
  const head = el('tr');
  const cols = ['Name', 'Role', 'Number with country code', 'Country code', 'Number without country code'];
  for (const c of opts.onePerPerson ? [...cols, 'Groups'] : cols) head.append(el('th', c));
  const thead = el('thead');
  thead.append(head);
  table.append(thead);

  if (opts.onePerPerson) {
    const body = el('tbody');
    for (const r of rows) body.append(row([nameCell(r[1]), roleCell(r), ...numberCells(r), [r[0]]]));
    table.append(body);
  } else {
    let body = null;
    let current = null;
    const byGroup = rows.reduce((m, r) => m.set(r[0], [...(m.get(r[0]) || []), r]), new Map());
    for (const r of rows) {
      if (r[0] !== current) {
        current = r[0];
        body = el('tbody');
        const th = el('th', current);
        th.colSpan = cols.length;
        th.append(el('span', tally(byGroup.get(current))));
        const tr = el('tr', null, 'group');
        tr.append(th);
        body.append(tr);
        table.append(body);
      }
      body.append(row([nameCell(r[1]), roleCell(r), ...numberCells(r)]));
    }
  }

  $('print').addEventListener('click', () => print());
  setTimeout(print, 300); // let layout and the icon settle before the print dialog snapshots the page
});
