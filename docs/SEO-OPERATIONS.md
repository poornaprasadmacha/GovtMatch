# Search visibility and launch checks

## Implementation files

- `functions/_shared/ssr.js`, `answerKeyPages.js`, `seoCatalog.js` and `structuredData.js` provide page HTML, metadata and structured data.
- `functions/_shared/sitemaps.js`, the job, organisation, guide, update and calculator routes, and `public/robots.txt` control discovery and canonical pages.
- `functions/_middleware.js`, `functions/_shared/analyticsPrivacy.js`, `edgeCache.js`, `dataCache.js`, `public/_headers` and `public/service-worker.js` protect private responses and analytics.
- `public/assets/css/links.css`, the shared CSS files and `scripts/build-css.mjs` provide link and focus styles. `scripts/sync-public-seo.mjs` updates static page HTML.
- `functions/_shared/neonDataStore.js`, `neonSchema.js`, `functions/api/admin/jobs/[id].js`, `public/assets/js/admin.js` and `backend/neon/migrations/006_job_description.sql` support job descriptions.
- `tests/seo-quality.test.js`, `tests/seo.test.js`, `tests/answer-key-seo.test.js` and `scripts/check-answer-key-browser.mjs` cover verification. Project conventions are in `AGENTS.md`.

The working tree also contains earlier changes and generated asset references. Review `git status --short` before committing.

## Publishing

The production sitemap is [https://govtmatch.ceeras.in/sitemap.xml](https://govtmatch.ceeras.in/sitemap.xml). Submit it in Google Search Console and Bing Webmaster Tools after the site is reachable.

Static pages and the public CBT Marks Calculator work without Neon. Job, state and qualification collections need published records. Empty collections stay out of search. The calculator reads supported response sheets without requiring a GovtMatch account.

Before enabling vacancy markup, enter the official application link, source and verification date, location, deadline and the stated job duties in Admin. The Job Posts page also lets an administrator update the description of an existing post. Open vacancies with sufficient information receive JobPosting markup. Closing or cancelling a vacancy removes it.

For an existing Neon database, apply `backend/neon/migrations/006_job_description.sql` before using the description editor. New installations also include the column in the consolidated schema and the server bootstrap.

## Verify after deployment

1. Check that the sitemap and its listed URLs return 200. Check an unknown job URL for 404 and a legacy calculator URL for a permanent redirect.
2. Inspect the HTML source for a job, an organisation and the CBT calculator. Confirm the title, description, canonical, social preview, heading and links.
3. Run a public eligible vacancy through the [Google Rich Results Test](https://search.google.com/test/rich-results). Compare the markup with the visible notice and application link.
4. Check private score and account pages for noindex and private, no-store headers. Confirm access controls with two separate accounts.
5. Check phone and desktop layouts, link hover and keyboard focus. Run `npm test`, `npm run build:css` and `npm run build:seo` after changes.

## Measure organic progress

In Google Search Console, open Performance and compare the most recent 28 days with the previous 28 days. Review impressions, clicks, click-through rate and average position. Use the Pages and Queries tabs, then filter an important page to see its search queries. Export the results for comparison.

In Bing Webmaster Tools, use Search Performance to compare page and keyword impressions and clicks over the same period. Review indexing reports for errors and investigate pages with many impressions and low click-through rates.

Search engines may omit some low-volume queries. Keep reports aggregated and avoid collecting candidate details. Establish the first live reporting period as the baseline. Live account access is required to measure actual results.

## References

- [Google Search Central technical requirements](https://developers.google.com/search/docs/essentials/technical)
- [Google JobPosting guidance](https://developers.google.com/search/docs/appearance/structured-data/job-posting)
- [Google guidance on noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
- [Bing Webmaster guidelines](https://www.bing.com/webmasters/help/bing-webmaster-guidelines-30fba23a)
