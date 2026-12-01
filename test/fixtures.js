// Mock WhatsApp Web IndexedDB covering every ID shape and field variant extract.js handles.
const DATA = {
  'model-storage': {
    contact: [
      { id: '919876543210@c.us', name: 'Ravi Kumar', pushname: 'Ravi' }, // saved name beats pushname
      { id: { _serialized: '447911123456@c.us' }, pushname: 'Alice', isMyContact: true }, // saved, no saved name
      { id: { user: '99912345', server: 'c.us' }, verifiedName: 'Acme Biz' }, // unparseable number
      { id: '111@lid', phoneNumber: '14155552671@c.us', notify: 'Bob' }, // lid -> phone
      { id: '222@lid', pushname: 'Hidden Hannah' }, // no phone mapping
      { id: '444@c.us', lid: '555@lid', name: 'Lid Via Contact' }, // reverse mapping
      { id: '918888877777@c.us', pushname: 'Meena' }, // plain member, not an admin
    ],
    'group-metadata': [
      { id: 'g1@g.us', subject: 'Family', creation: 1609502400, owner: '919876543210@c.us', desc: 'Family chat' }, // seconds
      { id: { _serialized: 'g2@g.us' }, name: 'Work', creation: 1700000000000, owner: { _serialized: '111@lid' } }, // ms, lid owner
    ],
    chat: [
      { id: 'g3@g.us', formattedTitle: 'Cricket' },
      { id: 'g4@g.us', name: 'Neighbours' }, // name cached, members not yet
      { id: 'g5@g.us', name: '<img src=x onerror="window.pwned=1">' }, // group names are untrusted input
    ],
    participant: [
      {
        groupId: 'g1@g.us',
        admins: ['919876543210@c.us', { _serialized: '447911123456@c.us' }],
        superAdmins: ['919876543210@c.us'], // duplicate of an admin
        participants: ['919876543210@c.us', '447911123456@c.us', '333@c.us', '918888877777@c.us'],
      },
      {
        gid: { user: 'g2', server: 'g.us' },
        participants: [
          { id: '111@lid', isAdmin: true },
          { id: { id: '99912345@c.us' }, admin: 'superadmin' },
          { id: '222@lid', isSuperAdmin: true },
          { id: '333@c.us', isAdmin: false },
          { id: '555@lid', admin: 'admin' },
        ],
      },
      {
        id: 'g3@g.us',
        participants: [
          { id: '919876543210@c.us', admin: 'admin' },
          { id: { user: '919876543210', server: 's.whatsapp.net' }, isAdmin: true }, // same person, other server
          { id: '447911123456@c.us', admin: null },
          { id: '666@lid' }, // member with a hidden number
        ],
      },
    ],
    message: [{ id: 'should-be-skipped', admins: ['x@c.us'], groupId: 'gX@g.us' }],
  },
  wawc: { user: [{ key: 'unrelated' }] },
};

// Self-contained so the browser test can inject it into a page as source.
async function seedAll(data) {
  for (const [dbName, stores] of Object.entries(data)) {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        for (const name of Object.keys(stores)) req.result.createObjectStore(name, { autoIncrement: true });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(Object.keys(stores), 'readwrite');
        for (const [name, rows] of Object.entries(stores)) for (const r of rows) tx.objectStore(name).add(r);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }
}

// Follows cell -> XF -> FONT to report whether A1 (header) and A2 (body) of a sheet are bold.
function boldness(bytes, bookType, XLSX, sheet = 0) {
  const file = XLSX.CFB.read(Buffer.from(bytes), { type: 'buffer' });
  if (bookType === 'xlsx') {
    const get = (p) => Buffer.from(XLSX.CFB.find(file, p).content).toString();
    const styles = get('/xl/styles.xml');
    const xml = get(`/xl/worksheets/sheet${sheet + 1}.xml`);
    const fonts = styles.match(/<fonts[^>]*>(.*?)<\/fonts>/)[1].match(/<font>.*?<\/font>/g);
    const xfs = styles.match(/<cellXfs[^>]*>(.*?)<\/cellXfs>/)[1].match(/<xf [^>]*\/>/g);
    const bold = (ref) => fonts[+xfs[+xml.match(new RegExp(`<c r="${ref}" s="(\\d+)"`))[1]].match(/fontId="(\d+)"/)[1]].includes('<b/>');
    return { header: bold('A1'), body: bold('A2') };
  }
  const wb = Buffer.from(XLSX.CFB.find(file, 'Workbook').content);
  const fonts = [], xfs = [], labels = [];
  let bof = -1; // BOF 0x809 starts each substream: the workbook globals first, then one per sheet
  for (let o = 0; o < wb.length; o += 4 + wb.readUInt16LE(o + 2)) {
    const t = wb.readUInt16LE(o);
    if (t === 0x809) bof++;
    if (t === 0x31) fonts.push(wb.readUInt16LE(o + 4 + 6)); // bls weight
    if (t === 0xe0) xfs.push(wb.readUInt16LE(o + 4)); // ifnt
    if (t === 0x204 && bof === sheet + 1) labels.push({ row: wb.readUInt16LE(o + 4), col: wb.readUInt16LE(o + 6), xf: wb.readUInt16LE(o + 8) });
  }
  const bold = (row) => {
    const ifnt = xfs[labels.find((l) => l.row === row && l.col === 0).xf];
    return fonts[ifnt >= 4 ? ifnt - 1 : ifnt] >= 700; // BIFF skips font index 4
  };
  return { header: bold(0), body: bold(1) };
}

module.exports = { DATA, seedAll, boldness };
