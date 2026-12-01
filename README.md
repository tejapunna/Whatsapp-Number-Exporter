<p align="center">
  <img src="icons/icon128.png" width="96" height="96" alt="">
</p>

<h1 align="center">Number Exporter for WhatsApp</h1>

<p align="center">
  <a href="https://github.com/tejapunna/Whatsapp-Number-Exporter/actions/workflows/test.yml"><img src="https://github.com/tejapunna/Whatsapp-Number-Exporter/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <a href="https://github.com/tejapunna/Whatsapp-Number-Exporter/releases/latest"><img src="https://img.shields.io/github/v/release/tejapunna/Whatsapp-Number-Exporter" alt="Latest release"></a>
</p>

<p align="center">
  A Chrome extension that exports the phone numbers of the admins and members of every WhatsApp group you're in, to Excel or PDF.<br>
  It reads your own logged-in WhatsApp Web session, and nothing leaves your browser.
</p>

<p align="center">
  <img src="docs/popup.png" width="300" alt="The extension popup after a scan: 3 groups, 7 admins, 5 members, 2 hidden numbers, with filters and Excel, PDF, CSV, contacts and copy export buttons">
</p>

> **Not affiliated with, endorsed by, or connected to WhatsApp or Meta Platforms, Inc.** "WhatsApp" is a trademark of its owner.

## Features

- **Exports admins and members** of every group with their name and phone number, split into country code and local number.
- **Six sheets in every Excel file:** *Admins only*, *Members only*, *Admins and members* (with a Role column), *Unique people* (everyone once, with how many of your groups they're in), *Groups summary* (counts, created date, creator and description for each group), and *Changes since last scan*.
- **"In My Contacts" column** shows whether you've saved each number in your contacts.
- **Many formats:** Excel 97-2003 (`.xls`), modern Excel (`.xlsx`), a printable A4 PDF report, CSV, a contacts file (`.vcf`) for your phone or Google Contacts, or every number copied to the clipboard.
- **Filters:** export only the groups you pick, or only numbers from one country.
- **Who joined and left:** each scan shows who joined or left your groups since the previous scan.
- **Works offline.** It reads WhatsApp Web's local cache. There are no servers, no analytics, and no network requests.
- **Builds up across scans.** Results are saved on your computer, and each scan adds new groups and refreshes old ones.
- **Shows what's missing.** It lists the groups whose members WhatsApp hasn't cached yet, so you know which ones to open.
- **One row per person:** an option that merges someone who is in several groups into a single row.
- **Excel-safe numbers.** Numbers are stored as text, so Excel keeps the leading `+` and doesn't show `9.19877E+11`.
- **Any language.** The PDF uses the browser's own text rendering, so names in Hindi, Telugu, Tamil, Arabic and other scripts, and emoji, all appear correctly.

## Privacy

- Everything runs in your browser. The extension makes no network requests of any kind.
- It asks for three permissions: `scripting`, `storage`, and access to `https://web.whatsapp.com/*` only.
- It only **reads** WhatsApp Web's IndexedDB cache. It never opens a database with a new version, so it can't create, upgrade or change WhatsApp's data.
- It never calls WhatsApp's servers or internal code, and it doesn't click anything in the WhatsApp page. A scan creates no traffic, so WhatsApp has nothing to see.
- Scan results are kept in the extension's local storage (`chrome.storage.local`) on your computer. **Clear saved data** deletes them, and so does removing the extension.

Read the full [privacy policy](PRIVACY.md).

## Install

The extension isn't on the Chrome Web Store, so you load it yourself. You don't need Node.js or any other tools.

1. Go to the [latest release](https://github.com/tejapunna/Whatsapp-Number-Exporter/releases/latest), download **whatsapp-number-exporter-v….zip** under **Assets**, and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder (the one with `manifest.json` in it).
4. Optional: click the puzzle-piece icon in the toolbar and pin **Number Exporter for WhatsApp**.

**Updating:** copy the new release's files over your existing extension folder, then click the reload icon on the extension's card in `chrome://extensions`. Your saved scans are kept. Loading it from a different folder installs a separate copy without your saved scans.

**From source:** you can also clone the repository and load its folder the same way:

```sh
git clone https://github.com/tejapunna/Whatsapp-Number-Exporter.git
```

## Usage

1. Open <https://web.whatsapp.com>, log in, and wait for your chats to finish loading.
2. Click the extension icon, then **Scan groups**.
3. The popup shows how many groups, admins, members and hidden numbers it found. Members are people in a group who aren't admins.
   - If a group appears in a new scan, its saved list is replaced, so people who left drop out. Groups missing from the new scan keep their saved lists.
   - **Groups still need member data** lists the groups whose names WhatsApp has cached but whose members it hasn't. Open each one's **Group info** panel in WhatsApp, then scan again.
   - From the second scan on, a box shows who **joined** or **left** each group since the previous scan. It compares only groups that were in both scans, using what WhatsApp had cached each time, so a large group that was only partly cached can show people as "left" who are still there.
4. Narrow it down with **Filters** (optional). The numbers in the popup update as you change them, and every export follows them.
   - **Groups:** open the list, search by name, and tick the groups you want. **Select all** and **Clear** are at the top.
   - **Country:** pick a country to export only its numbers. People with hidden or unrecognised numbers are left out while a country is picked.
5. Choose your options:
   - **Include people with hidden numbers** (off by default) adds rows with an empty number.
   - **One row per person** merges a person who is in several groups into one row, with the group names joined by `, `.
6. Export:
   - **Excel (.xls)** or **.xlsx** downloads `wa-group-numbers-YYYY-MM-DD.xls` (or `.xlsx`) with six sheets (see [Sheets](#sheets)). The header rows are bold. The `.xlsx` file also has filter buttons on each header row.
   - **PDF** opens a printable A4 report of admins and members in a new tab, with page numbers, and the print dialog opens on its own. Set **Destination** to **Save as PDF** and click **Save**.
   - **CSV** downloads the *Admins and members* sheet as `.csv`, for Google Sheets or other tools. In Excel, use the Excel files instead: Excel turns long numbers in CSV files into `9.19877E+11`.
   - **Contacts** downloads a `.vcf` file with one contact per number, which you can import into your phone or Google Contacts. People already in your contacts are skipped, so importing doesn't create duplicates. Each contact's note lists their WhatsApp groups.
   - **Copy** puts every number on the clipboard, one per line, with its country code.

<p align="center">
  <img src="docs/report.png" width="640" alt="The PDF report: each group's admins and members listed under the group name, with name, role, full number, country code and local number columns">
</p>

### Sheets

| Sheet | What's in it |
|---|---|
| **Admins only** | Every group's admins, sorted by group, then name. |
| **Members only** | Every group's members who aren't admins. |
| **Admins and members** | Everyone in every group, with a **Role** column (`Admin` or `Member`). Admins are listed first in each group. |
| **Unique people** | Everyone once, however many groups they're in. People in the most of your groups come first. |
| **Groups summary** | One row per group: how many admins, members and hidden numbers it has, plus its created date, creator and description. |
| **Changes since last scan** | Who joined or left each group between your last two scans: Group Name, Name, Number with Country Code and **Change** (`Joined` or `Left`). Empty until you've scanned twice. |

The first three sheets have these columns. *Admins and members* adds **Role** at the end.

| Group Name | Name | Number with Country Code | Country Code | Number without Country Code | In My Contacts |
|---|---|---|---|---|---|
| Family | Ravi Kumar | +919876543210 | +91 | 9876543210 | Yes |

*Unique people* has Name, the three number columns and In My Contacts, then **Groups** (how many of your groups they're in), **Admin In** (how many of those they admin) and **Group Names**.

*Groups summary* has Group Name, **Admins**, **Members**, **Hidden Numbers**, **Created**, **Creator Name**, **Creator Number** and **Description**. The counts are real numbers, so you can add them up in Excel.

- **Name** is the name you saved for the contact. If you haven't saved one, it's their WhatsApp profile name, then their business name. It's empty if none is known.
- **In My Contacts** is `Yes` if the number is saved in your phone's contacts. It's empty for scans saved by versions before 2.1; scan again to fill it in.
- The country code is split with [libphonenumber-js](https://github.com/catamphetamine/libphonenumber-js). If a number can't be parsed, the full number goes in the first number column and the other two stay empty.
- **Created**, **Creator** and **Description** are blank when WhatsApp hasn't cached them. Opening the group's **Group info** panel usually fills them in on the next scan.
- With **One row per person** on, the Role is `Admin` if the person is an admin in at least one of the groups listed in their row. The *Admins only* sheet shows exactly which groups they admin.

## Troubleshooting

| Problem | What to do |
|---|---|
| **0 groups found** | WhatsApp Web only caches a group's members after you look at it. Open the **Group info** panel of a few groups, then scan again. |
| **"This tab isn't WhatsApp Web"** | Switch to the web.whatsapp.com tab before you click **Scan groups**. |
| **A group is missing** | Check the **Groups still need member data** list in the popup. Open that group's **Group info** panel, then scan again. |
| **A group shows fewer members than it has** | WhatsApp sometimes caches only part of a large group. Open its **Group info** panel, scroll through the member list, then scan again. |
| **Some people have no number** | See [Hidden numbers](#hidden-numbers) below. |
| **Can't turn on Developer mode** | Your organization manages the browser and blocks unpacked extensions. Ask your IT team, or use a personal browser profile. |

### Hidden numbers

Some members appear in WhatsApp with a private ID (`…@lid`) instead of a phone number. This happens in communities, or when someone has hidden their number. The extension finds the real number only when WhatsApp's own cache links that ID to a phone number. When it doesn't, the number can't be recovered, and the person is counted under **Hidden numbers**.

## Supported browsers and systems

- **Browsers:** Chrome, Edge, Brave, Opera, Vivaldi and Chromium on Windows, macOS, Linux and ChromeOS. Firefox and Safari aren't supported, and mobile browsers don't run extensions.
- **Tested on:** Windows, macOS and Linux. The full test suite runs on all three in GitHub Actions for every change, loading the extension into Chromium. The Excel files were also checked in Excel 16 on Windows.
- **Fonts:** Segoe UI on Windows, the system font on macOS, and Noto Sans, Ubuntu or Cantarell on Linux.
- **Linux with Snap Chromium (Ubuntu's default):** put the extension folder inside your home folder, and not in a hidden folder, or **Load unpacked** can't read it.

## If WhatsApp changes its cache

WhatsApp Web's IndexedDB layout is undocumented and can change at any time. If scans start finding nothing, a field name has probably changed. Every field name the extension reads lives in **one function**, `scanWhatsApp()` in [`extract.js`](extract.js):

| What | Fields currently read |
|---|---|
| Group ID | `groupId`, `id`, `gid` (must end in `@g.us`) |
| Group name | `subject`, `name`, `formattedTitle` |
| Members | `participants[]` entries (an ID, or an object with an ID) |
| Admins | `admins[]`, `superAdmins[]`, and `participants[]` entries with `isAdmin`, `isSuperAdmin`, or `admin: "admin" / "superadmin"` |
| Group details | `creation` (Unix seconds or milliseconds), `owner`, `desc` |
| Person name (in priority order) | `name`, `pushname`, `notify`, `verifiedName` |
| In my contacts | `isMyContact`, `isAddressBookContact`, or a saved `name` |
| Hidden ID to phone | `phoneNumber` on an `@lid` record, or `lid` on a phone record |
| IDs | strings, `{_serialized}`, `{user, server}`, or `{id: …}` (see `norm()`) |
| Skipped stores | `SKIP_STORES` regex (message and media stores, which are large) |

To find the new names:

1. On web.whatsapp.com, open DevTools (F12), go to **Application**, then **IndexedDB**.
2. Look in `model-storage` (or similar) for stores like `chat`, `contact`, `participant` and `group-metadata`.
3. Update the field names in `scanWhatsApp()`, add a matching record to `test/fixtures.js`, and run `npm test`.

Keep `scanWhatsApp()` self-contained, with no references to code outside the function. Chrome copies the function's source into the page, so outside code isn't available there. A test checks this.

## Development

You need [Node.js](https://nodejs.org) 20 or later.

```sh
npm install
npx playwright install chromium   # first time only, for the browser tests
npm test                          # unit tests + browser tests
```

| Command | What it does |
|---|---|
| `npm test` | Runs the unit tests (fake-indexeddb) and the browser tests (Playwright loads the extension into Chromium). |
| `npm run vendor` | Copies updated libphonenumber-js and SheetJS bundles from `node_modules` into `lib/`. |
| `node scripts/build-icons.js` | Re-renders `icons/icon*.png` after you edit `icons/icon.svg`. |

The browser tests never contact WhatsApp. They intercept `https://web.whatsapp.com/` with a fake page that fills IndexedDB from `test/fixtures.js`, then drive the real popup: scan, stats, missing groups, `.xls` and `.xlsx` downloads with all six sheets (bold headers included), CSV, contacts and copy, the group and country filters, who joined and left, the PDF report in both layouts, saved data, merging and clearing.

The [Tests workflow](.github/workflows/test.yml) runs `npm test` on Linux, macOS and Windows for every push and pull request.

### Project structure

```
manifest.json           Extension manifest (Manifest V3)
popup.html, popup.js    The toolbar popup
report.html, report.js  The printable PDF report
extract.js              Reading the cache, building rows and sheets, writing Excel files
theme.css               Shared colors and buttons
icons/                  Icon source (icon.svg) and PNGs
lib/                    Bundled libraries and their licenses
scripts/                Icon build script
test/                   Unit tests, browser tests and mock data
docs/                   README screenshots
store/                  Chrome Web Store screenshots and promo tile
.github/workflows/      Release workflow (builds the zip)
PRIVACY.md              Privacy policy (linked from the store listing)
STORE.md                Chrome Web Store listing text and dashboard answers
```

### Publishing on the Chrome Web Store

[STORE.md](STORE.md) has everything the store asks for: the listing text, category, single-purpose statement, permission justifications, privacy answers and the image files. Upload the release zip.

### Making a release

1. Set the new version in `manifest.json` and `package.json` (for example `2.2.0`), run `npm test`, and commit.
2. Tag the commit and push the tag:
   ```sh
   git tag v2.2.0
   git push origin v2.2.0
   ```

The [release workflow](.github/workflows/release.yml) checks that the tag matches `manifest.json`, zips only the files Chrome needs, and publishes a GitHub Release with the zip and install steps.

### How the bold headers work

SheetJS Community Edition can't write cell styles, so `exportFile()` in `extract.js` patches the finished file. In `.xls` it adds a bold font and cell format and points every sheet's header row at it; in `.xlsx` it adds a bold font to `styles.xml`. If a SheetJS upgrade changes the file layout the patch expects, the export still works and only the headers stay plain. The tests check for this.

### Bundled libraries

Manifest V3 doesn't allow remote code, so the libraries are bundled in `lib/` with their licenses:

- `lib/libphonenumber-min.js`: [libphonenumber-js](https://github.com/catamphetamine/libphonenumber-js), MIT ([license](lib/LICENSE-libphonenumber-js.txt))
- `lib/xlsx.full.min.js`: [SheetJS Community Edition](https://sheetjs.com) 0.20.3, Apache-2.0 ([license](lib/LICENSE-sheetjs.txt))

### Known limitations

- The `.xls` file has no filter buttons, because SheetJS doesn't write them in that format. The `.xlsx` file has them.
- The PDF goes through the print dialog, which is one extra click. Downloading a PDF directly would need a PDF library, and those can't lay out Indic scripts correctly.
- Scans saved by version 1 contain admins only, and scans saved before 2.1 have no contacts flag or group details. Scan again to fill them in.
- The PDF report lists admins and members. The unique-people, group-summary and changes views are in the Excel files only.
- The contacts file isn't folded at 75 characters per line as the vCard standard suggests. Google, Apple and Android contacts import it fine.

## Contributing

Bug reports and pull requests are welcome. When WhatsApp changes its cache, a pull request that updates `scanWhatsApp()` and adds the new record shape to `test/fixtures.js` is the most useful fix. Please run `npm test` before you open a pull request, and never include real names or phone numbers in issues, screenshots or test data.

## Your responsibility

This tool exports other people's personal data: names and phone numbers. **You are responsible** for having a lawful basis, and any consent you need, before you store, share or contact anyone using the export. This includes India's Digital Personal Data Protection Act, 2023 (DPDP Act), the EU and UK GDPR, anti-spam laws, and WhatsApp's Terms of Service. Don't use it for bulk messaging, selling contact lists, or any other purpose the people involved haven't agreed to.

## License

[MIT](LICENSE)
