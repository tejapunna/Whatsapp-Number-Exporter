# Privacy policy

**Number Exporter for WhatsApp** (the "extension")
Effective date: 1 December 2026

The extension isn't affiliated with, endorsed by, or connected to WhatsApp or Meta Platforms, Inc.

## Summary

The extension doesn't send any data anywhere. Everything it reads stays on your computer, and the developer never receives, sees or stores any of it.

## What the extension reads

When you click **Scan groups** on web.whatsapp.com, the extension reads WhatsApp Web's own local cache (IndexedDB) in your browser. From it, it takes:

- the names of the WhatsApp groups you're in, and their cached created date, creator and description;
- the members of those groups: their names, phone numbers, whether they're group admins, and whether you've saved them in your contacts.

It reads only the WhatsApp Web site, and only when you click **Scan groups**. It doesn't read your messages, media or anything on other websites.

## Where the data goes

- **Your computer only.** The scan results are saved in the extension's local storage (`chrome.storage.local`) so you can export them later without scanning again.
- **Files you choose to create.** When you click an export button, the extension creates an Excel or PDF file on your computer.
- **Nowhere else.** The extension makes no network requests. It has no servers, analytics, tracking, advertising or third-party code that sends data. The libraries it uses (libphonenumber-js and SheetJS) are bundled inside the extension and run offline.

## What the developer collects

Nothing. The developer doesn't collect, receive, sell, share or transfer any data, including personal data, browsing activity or usage statistics.

## How long data is kept, and how to delete it

Scan results stay in the extension's local storage until you delete them. You can:

- click **Clear saved data** in the extension's popup; or
- remove the extension from Chrome, which deletes its storage.

Files you exported are ordinary files on your computer. Delete them like any other file.

## Permissions

- **Access to web.whatsapp.com:** to read WhatsApp Web's local cache when you click **Scan groups**.
- **scripting:** to run the read-only scan in the WhatsApp Web tab.
- **storage:** to save scan results on your computer.

## Your responsibility

Exported files contain other people's names and phone numbers. You're responsible for handling them lawfully, for example under India's Digital Personal Data Protection Act, 2023, the EU and UK GDPR, anti-spam laws, and WhatsApp's Terms of Service. Don't use them for bulk messaging, selling contact lists, or any purpose the people involved haven't agreed to.

## Changes

If this policy changes, the new version will be published at this address with a new effective date.

## Contact

Questions or concerns: open an issue at <https://github.com/tejapunna/Whatsapp-Number-Exporter/issues>.
