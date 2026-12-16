# Step 1: Google Sheets Database Setup

1. Sign in to Google Drive and create a **new blank Google Spreadsheet** (e.g. `GovtMatch-Production-DB`).
2. Inside the spreadsheet, open **Extensions → Apps Script**.
3. Delete any default `myFunction()` code in `Code.gs`, then paste the entire contents of `backend/apps-script/Code.gs`.
4. (Optional) In Apps Script Project Settings, enable **Show "appsscript.json" manifest file in editor** and replace it with `backend/apps-script/appsscript.json`.
5. Open **Project Settings → Script Properties** and add:
   - `APPS_SCRIPT_SHARED_SECRET`: Generate a 64-character random hex string (e.g. `openssl rand -hex 32`). Keep this identical to Cloudflare's `APPS_SCRIPT_SHARED_SECRET`.
   - `SUPER_ADMIN_EMAIL`: Your Google account email for initial Super Administrator access.
   - `APP_URL`: `https://govtmatch.ceeras.in`
   - `TIMEZONE`: `Asia/Kolkata`
   - `EMAIL_PROVIDER`: `mailapp`
   - `SENDER_EMAIL`: `noreply@govtmatch.ceeras.in`
   - `NOTIFICATION_PDF_FOLDER_ID` *(optional)*: Google Drive folder ID where uploaded official PDFs will be saved.
6. In the Apps Script editor toolbar, select `setupGovtMatch` from the function dropdown and click **Run**.
7. Review and approve the requested Google Workspace permissions.
8. Verify in your Google Spreadsheet that all **27 sheets** (`Users`, `UserProfiles`, ..., `Masters`) were created with frozen navy headers, dropdown validations, `Asia/Kolkata` timezone, 36 Indian states/UTs, and the `PLAN_ANNUAL_49` (4900 paise) plan.
9. Verify under **Triggers** (alarm clock icon) that 9 time-driven triggers were created. Running `setupGovtMatch()` again is completely idempotent and will not duplicate rows or triggers.
