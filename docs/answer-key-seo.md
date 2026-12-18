# Answer Key Calculator SEO

## Published routes

The canonical calculator is `/answer-key-calculator`. The exam pages below use the shared calculator and the notice-specific rules in `public/assets/js/answer-key-catalog.js`.

| Examination | Path |
| --- | --- |
| SSC CGL Tier 1 | `/answer-key-calculator/ssc/cgl/tier-1` |
| SSC CGL Tier 2 Paper 1 | `/answer-key-calculator/ssc/cgl/tier-2` |
| SSC CHSL Tier 1 | `/answer-key-calculator/ssc/chsl/tier-1` |
| SSC CHSL Tier 2 | `/answer-key-calculator/ssc/chsl/tier-2` |
| RRB NTPC Graduate CBT 1 | `/answer-key-calculator/rrb/ntpc/graduate/cbt-1` |
| RRB NTPC Graduate CBT 2 | `/answer-key-calculator/rrb/ntpc/graduate/cbt-2` |
| RRB NTPC Undergraduate CBT 1 | `/answer-key-calculator/rrb/ntpc/undergraduate/cbt-1` |
| RRB NTPC Undergraduate CBT 2 | `/answer-key-calculator/rrb/ntpc/undergraduate/cbt-2` |
| Coal India Management Trainee | `/answer-key-calculator/cil/management-trainee` |

The catalog links to the SSC CGL 2026 and CHSL 2025 notices, RRB CEN 05/2024 and 06/2024 notices, and Coal India 03/2026. The year identifies the notice used for scoring. Review the notice and any corrigenda when updating it. A new year can require changes to the rules.

## Behavior

- The URL is required and category is optional. Calculation does not require a database or login.
- The preview accepts only HTTPS response-sheet paths on the three explicitly listed DigiAlm hosts. Redirects are revalidated and the browser limits sheet size to 3 MB.
- Matching uses the exam, stage and notice year when present. Unmatched sheets use a clearly labeled provisional +1/0 default. An exam page uses its linked notice and warns when identifiable details conflict.
- Results stay in the browser. Response URLs are sent in a POST body, and the preview response is private and not cached.
- The calculator supports HTML sheets with visible answer markers. Login pages, expired links and other formats require additional support.
- Raw scores exclude normalization and official rankings. Qualifying sections and other papers can have separate rules.

## SEO and maintenance

- Calculator content, navigation, canonical tags, unique metadata and JSON-LD are rendered in the response HTML.
- The sitemap index includes `/sitemap-answer-keys.xml`. The root calculator also appears in `/sitemap-pages.xml`.
- Trailing slashes and query strings on calculator routes redirect to clean paths. Unknown calculator paths return 404.
- Old calculator roots redirect to the canonical route. Legacy database-backed exam pages are noindexed unless a matching catalog route redirects them.
- Before publishing another exam, review the official notice and corrigenda, verify the actual response-sheet format against the parser, and test scoring and special sections. Add only supported entries to the catalog.

Remaining candidates include SSC MTS, GD, JE, CPO, Stenographer, Selection Post and Delhi Police Constable; RRB Group D, ALP, JE, Technician, Paramedical and RPF; and BEL, AVNL, DRDO, ISRO, BARC, ICAR, APPSC, TGPSC and DSSSB. These require notice and format verification before adding indexable routes.

## Verification

Run `npm run build:css` and `npm test`. There is no separate lint command in the project. For browser checks, run `node scripts/check-answer-key-browser.mjs` with Node 22+ and Chrome or Edge. Set `BROWSER_PATH` if needed. The browser check uses synthetic response sheets with the database disabled. To also check an authorized public sheet and its header image, set `LIVE_RESPONSE_SHEET_URL` for the command. The check prints counts, field names and image availability only. Validate additional exam formats with authorized live sheets before relying on production coverage.

The CSS build and automated tests passed. Browser checks covered the calculator and scorecard at 390px and all catalog routes at 1280px. A live check of the supplied DigiAlm sheet and its header image passed locally. Cloudflare production behavior and Lighthouse targets remain unverified. The existing global sitemap health check can return 503 when a configured database is unavailable.

## Modified files

- functions/_shared/answerKeyPages.js, functions/_shared/ssr.js, functions/_shared/sitemaps.js
- functions/answer-key-calculator/index.js, functions/answer-key-calculator/[[path]].js
- functions/marks-calculator/index.js, functions/marks-calculator/[slug].js
- functions/api/exam-analysis/sheet-preview.js
- public/_headers, public/_redirects, public/service-worker.js
- public/assets/css/app.min.css, public/assets/css/exam-analyzer.css
- public/assets/js/answer-key-calculator.js, public/assets/js/answer-key-catalog.js, public/assets/js/response-sheet-providers.js
- public/assets/js/boot.js, public/assets/js/cbt-scorecard.js, public/assets/js/components.js, public/assets/js/dashboard.js, public/assets/js/offline-response-sheet.js
- public/assets/images/answer-key-social.png
- scripts/dev-server.mjs, scripts/build-answer-key-social.py, scripts/check-answer-key-browser.mjs
- tests/answer-key-seo.test.js, docs/answer-key-seo.md

## Google Search Console

1. Verify ownership of `https://govtmatch.ceeras.in` in Search Console.
2. Submit `https://govtmatch.ceeras.in/sitemap.xml` under Sitemaps after deployment.
3. Inspect the main calculator and representative exam URLs. Check the rendered page, selected canonical and indexability.
4. Request indexing for the main page and a few representative exam pages.
5. Monitor Page Indexing, Core Web Vitals and search performance. Run mobile Lighthouse against the deployed URL to measure performance targets.
