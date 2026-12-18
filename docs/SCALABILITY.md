# Performance and Scaling Notes

GovtMatch runs on Cloudflare Pages Functions and uses Neon PostgreSQL for persistent data. The application uses parameterized SQL, indexes for common lookup and ranking pools, and PostgreSQL window functions for rank and percentile calculations.

Score ranking is calculated from the full eligible comparison pool on request. It does not rewrite every candidate submission when a new score arrives. Rank refresh is rate limited; Cloudflare rate-limit bindings can be configured for analyzer and ranking requests. The in-process fallback is isolate-specific and should not be treated as a shared production limit.

Response-sheet analysis is bounded by an eight-second request timeout, a three-megabyte response limit, a small redirect limit, an administrator allowlist, and request rate limits. Do not fetch response sheets that require sign-in, CAPTCHA, passwords, OTPs, or session cookies.

No production load test or Neon-connected analyzer measurement has been completed. Before a large answer-key release, monitor Neon compute and connection limits, Cloudflare request limits, queue depth, and analyzer error rates. Use synthetic load tests and a staging database before enabling a new provider or parser format.
