const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const opts = { includeHidden: params.get('hidden') === '1', onePerPerson: params.get('merge') === '1' };
const fmt = (t) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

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
const numberCells = (r) => (r[2] ? [[r[2], 'num'], [r[3], 'num'], [r[4], 'num']] : [['Hidden', 'unknown'], [''], ['']]);

chrome.storage.local.get('scan').then(({ scan }) => {
  const today = new Date().toLocaleDateString('sv-SE');
  document.title = `wa-group-admins-${today}`; // Chrome uses the title as the PDF file name

  const all = flatten(scan);
  if (!all.length) {
    $('summary').replaceWith(el('p', 'No saved scan. Open WhatsApp Web, click the extension icon and choose Scan groups first.', 'empty'));
    $('print').disabled = true;
    return;
  }

  const rows = buildRows(all, opts, libphonenumber);
  const groups = new Set(scan.groups.map((g) => g.gid)).size;
  const hidden = all.filter((a) => !a.phone).length;
  $('subtitle').textContent = opts.onePerPerson ? 'One row per person' : 'Listed by group';
  $('meta').append(el('div', `Generated ${fmt(Date.now())}`), el('div', `Scan saved ${fmt(scan.scannedAt)}`));

  const summary = $('summary');
  summary.append(el('strong', plural(rows.length, opts.onePerPerson ? 'person' : 'admin')), ` across ${plural(groups, 'group')}.`);
  if (hidden) {
    summary.append(
      opts.includeHidden
        ? ` ${plural(hidden, 'admin')} with a hidden number ${hidden === 1 ? 'is' : 'are'} listed without one.`
        : ` ${plural(hidden, 'admin')} with a hidden number ${hidden === 1 ? 'is' : 'are'} not included.`
    );
  }

  const table = $('table');
  const head = el('tr');
  const cols = ['Name', 'Number with country code', 'Country code', 'Number without country code'];
  for (const c of opts.onePerPerson ? [...cols, 'Groups'] : cols) head.append(el('th', c));
  const thead = el('thead');
  thead.append(head);
  table.append(thead);

  if (opts.onePerPerson) {
    const body = el('tbody');
    for (const r of rows) body.append(row([nameCell(r[1]), ...numberCells(r), [r[0]]]));
    table.append(body);
  } else {
    let body = null;
    let current = null;
    const counts = rows.reduce((m, r) => m.set(r[0], (m.get(r[0]) || 0) + 1), new Map());
    for (const r of rows) {
      if (r[0] !== current) {
        current = r[0];
        body = el('tbody');
        const th = el('th', current);
        th.colSpan = cols.length;
        th.append(el('span', plural(counts.get(current), 'admin')));
        const tr = el('tr', null, 'group');
        tr.append(th);
        body.append(tr);
        table.append(body);
      }
      body.append(row([nameCell(r[1]), ...numberCells(r)]));
    }
  }

  $('print').addEventListener('click', () => print());
  setTimeout(print, 300); // let layout and the icon settle before the print dialog snapshots the page
});
