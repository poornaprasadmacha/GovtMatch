# Public HTML on Cloudflare Pages

Use `npm run build` as the Pages build command and `public` as the output directory. Keep the Pages Functions and middleware in the deployment. Use the production canonical HTTPS origin in `APP_URL`. Do not put any credentials in public files.

## Generation

- `npm run build:html` renders the general calculator and all verified exam calculators without a database. The same build generates job and update directories and individual published notices when the build environment has the configured database connection. Keep production secrets out of untrusted previews.
- Run `node scripts/build-public-html.mjs --preview` with the intended environment to write local previews under `.local/static-preview`. Build from a clean checkout for deployment. The generated `public/_snapshots` files are ignored by Git. Never deploy that folder as a standalone site.
- Authenticated admin publication and edits refresh affected pages in the background. The edge cache is local to the Cloudflare location and can evict entries. Optionally bind an isolated KV namespace as `PUBLIC_HTML` for shared storage. Keep preview and production namespaces separate. No binding is needed for build files or edge caching.
- Direct collector/database writes are picked up on the next public request. Rebuild for a fresh complete set of deployable files after a bulk import. Increment the HTML version in `staticHtml.js` for incompatible template changes.

## Serving

A public job request checks the published job, parent notice and revision before reusing HTML. Updates check the published record and parent links. This still uses Neon. A valid hit avoids fetching the rest of the job, eligibility rules and related listings. Personalised results are requested separately by the signed-in browser. Do not add profile data, response sheets, scores or access tokens to the generated pages.

If the database is unavailable, a previously generated, unexpired page may be served. Job copies expire at IST midnight or the application cut-off, whichever comes first. Updates expire after 24 hours. There is no guarantee for a cold cache or an expired page. A remote location may have a previous version during a simultaneous database outage and content change. Normal requests check publication status and fail closed on missing records. Admin archive actions also invalidate affected copies. Search queries and private pages do not use the directory fallback.

## Verification

Inspect the canonical route. The response header `X-GovtMatch-Page` indicates generated, static or offline for recruitment details. Confirm a single H1, canonical URL, title, description, open graph image, source links, JSON-LD and appropriate robots settings. Check that the corresponding `/_snapshots/` address returns 404. Check archive, cancellation, expiry and redirect behaviour before enabling a new deployment. Verify a real eligible vacancy with Google's Rich Results Test after deployment. Search ranking and rich result inclusion are not guaranteed.
