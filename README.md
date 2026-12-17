# Timesheet Maker

A free, private weekly timesheet that runs entirely in your browser. No signup, no backend, no tracking — your hours stay on your device.

- **Live demo:** https://virabuilds.github.io/timesheet-maker/
- **Repository:** https://github.com/ViraBuilds/timesheet-maker

Harvest Teams costs $9/user/month billed annually ($11 monthly) plus unpublished Flex usage fees, and renewals are a common complaint. If you are a solo freelancer or a small team that just needs an honest weekly sheet — Monday to Sunday, hours per project, totals, overtime and an invoice export — this is that, for free, with nothing leaving your browser.

## Screenshot

Live screenshot of the demo, captured on demand by microlink (no fake images, no mocked numbers):

![Live screenshot of the Timesheet Maker demo](https://api.microlink.io?url=https://virabuilds.github.io/timesheet-maker/&screenshot=true&meta=false&embed=screenshot.url)

## Who it is for

- Solo freelancers and contractors who bill clients by the hour.
- Small teams (2–10 people) who only need a weekly sheet, not a full time-tracking suite.
- Anyone who wants a printable weekly timesheet without an account.

It is deliberately **not** a Harvest/ClickUp/Toggl replacement: there is no team dashboard, no sync between people, and no background timer.

## Features

- Week view Monday–Sunday with previous/next week navigation, a "This week" button and a date picker to jump to any week.
- Time entries per day. Each entry has: day, project, task/note, either **hours** or a **start–end time range**, and a **billable toggle**. Entries are editable inline; add and delete freely.
- Projects & clients management. Each project has one client and one hourly rate; entries pick a project and inherit its client and rate.
- Currency selector: USD, EUR, GBP, CAD, AUD, INR.
- Configurable overtime rules: count hours over X per **day** and/or over X per **week**, at a Y× multiplier. Overtime can be disabled entirely. Overtime hours and amount are shown separately, and the UI explains the calculation with your actual numbers.
- Totals: per day, per project/client, week total hours, billable hours, non-billable hours, billable amount, overtime hours, overtime premium and grand total.
- CSV export of all entries plus a summary section (day totals, project totals, week totals, overtime).
- Invoice-ready line items grouped by project/client (description, hours, rate, amount): copy to clipboard as tab-separated rows or plain text, or download a CSV of the line items.
- Print view: clean A4 print stylesheet. All editors and controls are hidden when printing; a print button is included.
- localStorage autosave. Sample data is loaded on first visit, clearly labelled **SAMPLE**, with a clear-sample button and a reset button.
- JSON export/import for backup, restore and moving to another machine manually.
- Dark/light theme toggle. No signup, no backend, no network calls: data stays in your browser.
- Responsive layout — no horizontal overflow at 390 px (tested). Accessible labels, keyboard-friendly native form controls, and validation (no negative hours, end time must be after start time, 24 h cap per entry, and so on).

## How to run locally

No build step and no dependencies. It is plain HTML + CSS + JavaScript.

Option 1 — just open it:

1. Download or clone the repository.
2. Double-click `index.html`. That is it. (Everything works from `file://`, including localStorage.)

Option 2 — serve it (nice-to-have, identical behaviour):

```bash
cd timesheet-maker
python3 -m http.server 8000
# open http://localhost:8000
```

Option 3 — GitHub Pages:

1. Push the files to a GitHub repository.
2. Settings → Pages → Deploy from branch → `main` → `/ (root)`.
3. Your sheet is live at `https://<username>.github.io/<repo>/`.

## How totals are calculated

- **Hours per entry:** in *hours mode* the value you type; in *start–end mode* `end − start` (overnight ranges are not supported — end must be after start). Values are rounded to 2 decimals.
- **Day totals:** sum of valid entry hours for that day. Invalid entries (negative hours, empty, end before start, over 24 h) are excluded from all totals and flagged in red until fixed.
- **Billable hours / billable amount:** entries with the *Billable* toggle on. Amount = billable hours × the project's hourly rate.
- **Per project/client:** hours, billable hours and amount grouped by the entry's project (each project has one client and one rate).
- **Grand total = billable amount + overtime premium.** The premium is the *extra* pay above the normal rate (see below), so no hour is paid twice.

## How overtime is calculated

You configure: daily threshold (h/day), weekly threshold (h/week), multiplier (×), and whether daily and/or weekly overtime is counted at all. Everything can be turned off.

1. **Daily overtime** (if enabled): for each day, `max(0, day hours − daily threshold)`.
2. **Weekly overtime** (if enabled): hours remaining after daily overtime are compared with the weekly threshold — `max(0, week hours − daily overtime − weekly threshold)`. This means daily and weekly overtime never double-count the same hour.
3. **Total overtime hours** = daily + weekly overtime.
4. **Premium** = billable overtime hours × average billable rate × (multiplier − 1). Only *billable* overtime hours earn money; non-billable overtime hours still count as hours. The average billable rate = billable amount ÷ billable hours for the week (shown in the overtime notes so you can check it).
5. **Overtime premium** is displayed separately from the billable amount, and the UI lists the exact arithmetic for your week (e.g. "Mon 15 Dec: 10.00 h worked − 8.00 h daily threshold = 2.00 h daily overtime.").

The premium model means: an hour worked as overtime at a 1.5× multiplier earns 1.0× inside the billable amount plus 0.5× inside the premium — 1.5× in total. Set the multiplier to 1.0 if you do not want any premium.

**Overtime rules vary by contract, employer and country** (some jurisdictions use weekly-only rules, some have daily rules, some calculate the premium differently). This tool shows you the maths for the rules *you* configure — it is not a legal or payroll calculation. Check your contract or local regulations.

## CSV export notes

"Download week CSV" exports the currently viewed week. The file contains, in order:

1. Comment lines starting with `#` (week range, generation time, currency).
2. **Entry section** — one row per entry: date, day, project, client, task, mode (hours or start-end), start, end, hours, billable (yes/no), rate, amount.
3. **Day summary** — total, billable, non-billable and daily overtime per day.
4. **Project summary** — hours, billable hours and amount per project/client.
5. **Week summary** — total hours, billable hours, non-billable hours, billable amount, overtime hours, overtime premium, grand total.

Numbers use a dot as the decimal separator (e.g. `7.50`). Fields containing commas or quotes are quoted following standard CSV rules, so the file opens cleanly in Excel, Google Sheets and Numbers. Amounts have no currency symbol inside the number columns; the currency is stated in the header comment and in the summary labels.

## Invoice export notes

"Invoice line items…" groups the week's **billable** hours by project and produces rows with description, hours (Qty), unit price (rate) and amount:

- **Copy tab-separated rows** — TSV with the columns `Description`, `Qty`, `Unit price`, `Amount` (matching the item table of [invoice-generator](https://virabuilds.github.io/invoice-generator/)). Paste into that tool's items table; if your tool only accepts raw rows, skip the first header line. The same content sits in an editable box in the dialog.
- **Copy as plain text** — a human-readable summary with a total line.
- **Download CSV** — the same line items as a CSV file.

If overtime applies, the last line is the **premium only** (the extra above the normal rate), because regular hours are already listed at their base rate. Deleting that line in your invoice tool removes just the premium. Amounts are plain numbers — set the currency in your invoice tool.

## JSON backup and restore

- **Export JSON backup** downloads everything (projects, entries, settings, week position) as a readable JSON file.
- **Import JSON backup** replaces the data in the current browser with a previously exported file, after a confirmation prompt. The format is validated before anything is replaced.

Backups are the recommended way to move your data to another computer or browser — there is no sync.

## Privacy

There is no server, no analytics, no account and no network request from the app itself. All data lives in your browser's `localStorage` under the key `timesheet-maker:data`. Clearing your browser data for the site deletes your timesheet — use JSON backups if that matters to you.

## Honest limits

- **Single browser only.** Data is saved in the browser's local storage on that device. Nothing syncs to your phone, your other computer or your teammates.
- **No team features.** No shared projects, no approvals, no roles, no multi-user anything.
- **No background timers.** Hours are entered manually; nothing runs when the tab is closed.
- **Not payroll, tax, accounting or legal advice.** The totals are arithmetic on what you enter.
- **Overtime rules vary** by contract and country — the rules here are the ones you configure, nothing more.
- **No reminders, notifications or integrations.** If you delete browser data, the data is gone (JSON export is your friend).
- Validation is deliberately strict: no negative hours, end after start, max 24 h per entry — overnight shifts must be split or entered as plain hours.

## Tech notes

- Plain vanilla HTML/CSS/JS. No build step, no framework, no CDN, no external fonts — works offline.
- Works from `file://` and any static host (GitHub Pages, Netlify, S3, a USB stick…).
- Tested in current Chrome and Firefox; needs a browser with `<dialog>` support (all evergreen browsers).
- A small `window.__ts` object exposes the pure calculation functions for automated tests.

## License

MIT — see [LICENSE](LICENSE).

## Donate

If this saves you $9/month, you can put part of it here:

- **TON:** `UQAdlJHWw-2wkhmYEQDVb-bfsNdwKEFfF5T4MtuBSw5GJrdD`
- **EVM:** `0xf38cAF0757B611fD625cA2c392b24D79025D62c9`
