# Chrome Web Store submission

Everything needed to publish **Number Exporter for WhatsApp** on the Chrome Web Store, ready to paste into the [developer dashboard](https://chrome.google.com/webstore/devconsole).

## Before you start

1. Register as a Chrome Web Store developer (one-time US$5 fee) with the Google account you want to publish from, and verify its email address.
2. In the dashboard's **Account** tab, fill in the publisher name and contact email, and answer the trader question (EU Digital Services Act). A free extension published as an individual is normally "non-trader".
3. Download the upload file: **whatsapp-number-exporter-v….zip** (the newest version) from the [latest release](https://github.com/tejapunna/Whatsapp-Number-Exporter/releases/latest). This is the same zip people load unpacked, with `manifest.json` at its root.

Then click **New item**, upload the zip, and fill in the tabs below.

## Store listing tab

**Name** (taken from the manifest): Number Exporter for WhatsApp

**Summary** (taken from the manifest, 127 of 132 characters):
Export your WhatsApp group admins' and members' numbers to Excel or PDF. Reads WhatsApp Web's local cache; nothing is uploaded.

**Description:**

```
Export the names and phone numbers of the admins and members of your WhatsApp groups to Excel or PDF, straight from your own WhatsApp Web session.

How it works
1. Open web.whatsapp.com and log in.
2. Click the extension icon, then Scan groups.
3. Download an Excel file (.xls or .xlsx), a printable PDF, a CSV, or a contacts file (.vcf), or copy the numbers.

What you get
• Admins only, Members only, and Admins and members sheets, each with the group name, the person's name, and their number with the country code split out
• A Unique people sheet: everyone once, with how many of your groups they're in
• A Groups summary sheet: admins, members and hidden numbers per group, plus the created date, creator and description
• A Changes sheet and popup list showing who joined or left your groups since the previous scan
• An "In My Contacts" column showing whether you've saved each number
• Filters to export only the groups you pick, or only one country's numbers
• A contacts file (.vcf) for your phone or Google Contacts that skips people you've already saved
• Numbers stored as text, so Excel keeps the leading + and the full number
• A PDF report that shows names in any language, including Hindi, Telugu, Tamil and Arabic

Private by design
• Reads only WhatsApp Web's own local cache in your browser, and only when you click Scan groups
• Makes no network requests: no servers, no analytics, no tracking
• Never sends messages, clicks anything in WhatsApp, or changes your WhatsApp data
• Saved scans stay on your computer; Clear saved data deletes them

Good to know
• WhatsApp Web only keeps the members of groups you've opened. If a group is missing, open its Group info panel and scan again; the extension lists which groups still need this.
• Some people hide their number from group members. Those numbers can't be exported.

Please use exported numbers responsibly. They are other people's personal data: you need their consent, or another lawful basis, before you store, share or contact them (for example under India's DPDP Act or the GDPR). Don't use them for bulk messaging.

Not affiliated with, endorsed by, or connected to WhatsApp or Meta Platforms, Inc. WhatsApp is a trademark of its owner.

Open source (MIT): https://github.com/tejapunna/Whatsapp-Number-Exporter
```

**Category:** Productivity → Tools

**Language:** English

**Graphic assets** (in the [`store/`](store) folder):

| Field | File | Size |
|---|---|---|
| Store icon | `icons/icon128.png` | 128×128 |
| Screenshot 1 | `store/screenshot-1-popup.png` | 1280×800 |
| Screenshot 2 | `store/screenshot-2-pdf-report.png` | 1280×800 |
| Small promo tile | `store/promo-small-440x280.png` | 440×280 |

The screenshots use made-up test data, not real people.

**Homepage URL:** https://github.com/tejapunna/Whatsapp-Number-Exporter
**Support URL:** https://github.com/tejapunna/Whatsapp-Number-Exporter/issues

## Privacy tab

**Single purpose:**

```
Export the names and phone numbers of the admins and members of the user's own WhatsApp groups, read from WhatsApp Web's local cache in the user's browser, to a file on the user's computer (Excel, PDF, CSV or a contacts file) or to the clipboard.
```

**Permission justifications:**

| Permission | Justification to paste |
|---|---|
| `scripting` | Runs a read-only function in the user's web.whatsapp.com tab, only when they click Scan groups, to read WhatsApp Web's local IndexedDB cache of groups and members. It doesn't change the page or WhatsApp's data. |
| `storage` | Saves scan results in chrome.storage.local on the user's computer, so they can export again or add more groups later without rescanning. The user can delete them with Clear saved data. |
| Host permission `https://web.whatsapp.com/*` | The extension only works on WhatsApp Web: it needs access to that site to read its local cache when the user clicks Scan groups. It requests no other sites. |

**Remote code:** No, I am not using remote code. (All JavaScript, including libphonenumber-js and SheetJS, is bundled in the package.)

**Data usage.** The extension never transmits data off the device. To be fully transparent, declare what it handles locally:

- Tick **Personally identifiable information** (names and phone numbers of group members, read from the user's WhatsApp Web cache and kept only on their computer).
- Leave everything else unticked.
- Tick all three certifications:
  - I do not sell or transfer user data to third parties, outside of the approved use cases.
  - I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
  - I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/tejapunna/Whatsapp-Number-Exporter/blob/main/PRIVACY.md

## Distribution tab

- **Visibility:** Public (or Unlisted to share by link only).
- **Regions:** All regions.
- **Pricing:** Free.

## After you submit

Review usually takes from a few days to a few weeks. Extensions with host access to a site are often reviewed in more depth. If it's rejected, the email names the policy; reply in the dashboard or fix and resubmit.

Approval can't be guaranteed in advance. This package follows the store's technical rules and declares everything it does, but the reviewer decides whether a contact-exporting tool fits the store's spam and user-data policies. The description above avoids marketing terms like "extractor", "leads" and "bulk", and puts consent first, which helps.

To publish an update: raise the version in `manifest.json` and `package.json`, build the zip (see [Making a release](README.md#making-a-release)), then upload it on the item's **Package** tab and submit for review.
