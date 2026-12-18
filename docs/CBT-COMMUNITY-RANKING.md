# CBT community rankings

The calculator works without a database. Candidate details and the exam header are read from the response sheet for display in the browser.

To offer optional community rankings, configure `DATABASE_URL` and a stable, random `EXAM_ANALYSIS_HMAC_SECRET` of at least 32 characters in Cloudflare Pages. The ranking option appears when the database is reachable. The score table is created on first participation, or can be installed using `backend/neon/migrations/005_cbt_community_scores.sql`.

Participation is optional. The server fetches the sheet again, checks its answer markers and recalculates the +1/0 score. It groups matching question sets and answer keys, and uses a keyed fingerprint to prevent duplicate entries. Candidate names, roll numbers, sheet URLs and header images are not stored in the ranking table. The table contains the score and selected demographic fields. Candidates can remove their entry from the scorecard using the same sheet link.

Ranks are community estimates, not official ranks. Each group requires at least 10 participating candidates. Categories marked Other, None or Prefer not to disclose are excluded from the corresponding subgroup rank. Sheets without a usable candidate identifier, complete answer markers or matching scores cannot join rankings.
