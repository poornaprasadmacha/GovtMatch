# Admin notification imports

Open **Admin → Notifications → Import CSV or Excel**. Download the Excel or CSV template from that page. The Excel workbook contains a blank **Notifications** sheet, a **Column guide** and an **Example only** sheet with fictional sample data. Only the Notifications sheet is imported. For other workbooks without that sheet, the first worksheet is read.

## Preparing the file

- Use one row per post or discipline. Repeat the organisation, advertisement number, year and notification details for posts belonging to the same advertisement.
- Enter the exact name or ID of an active organisation already in GovtMatch. Add missing organisations in Admin → Organisations first.
- Use the template headings exactly. Dates use YYYY-MM-DD, times use HH:MM in IST, and lists use `|` as the separator. Excel date and time cells are supported.
- Enter all five fresh or backlog vertical counts together. The total is calculated from fresh and backlog counts. A supplied total must match. PwBD counts are horizontal and are never added to the total.
- Leave unknown values blank. Enter zero only when the notice confirms zero. Use YES for `no_upper_age_limit` only when the official notice explicitly has no general upper age limit.
- Enter simple age relaxations and category fees in their columns. For complex eligibility, use the optional JSON fields following the existing GovtMatch rule format. Simple and JSON values for the same setting cannot be combined.
- Use values, not formulas. The upload accepts UTF-8 CSV and `.xlsx` files. Legacy `.xls`, encrypted and macro-enabled files are unsupported.

## Preview and save

Choose the file, select **Preview import**, and fix any reported errors in the source file. Review warnings and expand each notification and post to inspect the supplied fields. Save drafts only after checking the official notice. A file may contain up to 250 posts, 6 MB on disk and 2 MB of import data. Split larger files into separate batches.

The server validates the data again and saves each accepted batch in one database transaction. An existing organisation, advertisement number and year combination is skipped, including existing drafts and published notices. The import never overwrites existing records or publishes them. If a save response is interrupted, check the notifications list before retrying.

Use **Review** in the notifications list to inspect saved details, vacancy counts and eligibility rules. Publishing remains a separate admin action. The existing publishing workflow can queue candidate alerts. Imported posts only queue alerts for candidates evaluated as fully eligible. Missing or complex requirements need manual review against the official notice. HTTPS link validation does not independently verify the authority or contents of the source.

## Maintaining the template

Column definitions are in `public/assets/js/notification-import-fields.js`. Validation and mapping are in `functions/_shared/notificationImport.js`. After changing the fields, run `npm run build:import-templates` and `npm test`.
