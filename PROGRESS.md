# Historical test results

These results predate the Amplify migration. See [current deployment instructions](DEPLOYMENT.md).

# Delivery and launch status

Updated 25 December 2026. Local implementation and verification are complete for the workflows below. Public launch is blocked.

## Completed locally

- [x] Inspected an empty workspace, initialized Git and pinned dependencies. No prior customer data or URLs existed.
- [x] English catalogue, search, category and product pages, delivery, cart, OTP, address, pickup, checkout, tracking, receipts, account and support.
- [x] English-only forms, catalogue and sitemap. The storefront and owner dashboard follow the device theme and share saved light or dark mode across tabs. Verified the initial palette with the compiled Worker while delaying application scripts. Checked receipt print styling in Chromium.
- [x] Owner password and TOTP gate, operational dashboard, products, photos, inventory, orders, collection, refunds, tickets, delivery settings, offers, reports and content.
- [x] Eight SQL migrations, stock and capacity transactions, private grants, generated types, CLI provisioning, local fixtures, backup, restore and deployment scripts.
- [x] Reviewed official reference pages and documented the owner, deployment and recovery procedures in README and OPERATIONS.
- [x] Windows clean npm ci under Node 22.19.0, npm audit found zero known vulnerabilities. ESLint, Prettier, strict svelte-check, production build and Wrangler dry run passed. Worker dry run measured 179.68 KiB gzip before the final small error-handling change.
- [x] 10 Vitest cases, 9 real PostgreSQL 17 tests, 11 Playwright cases and a fresh compressed backup restore passed. The Rs 280 checkout, immutable snapshot, last-stock, final-slot and coupon races, cancellation replay, cross-customer denial, payment and partial refund flows passed. The final post-format customer-to-owner journey was also rerun successfully.
- [x] Compiled Worker executed locally in workerd. Six URL checks passed. A separate Worker fixture intercepted all provider requests and verified missing configuration, Turnstile hostname, OTP mismatch, SMS retry, replay, secure cookie flags and provider outage. Negative tests intentionally produce HTTP 4xx and 503 responses.
- [x] Reviewed screenshots in Chromium and WebKit at widths 320, 360, 390, 430, 768, 1024 and 1440 in both themes, with Firefox smoke coverage. Axe scanned the home and product pages in light and dark mode. Browser geolocation responses were emulated. No real phone was used.

## Local mobile Lighthouse

Lighthouse 13.9.1 with headless Chromium on Windows, local HTTPS, workerd, local PostgreSQL through a read-only transport fixture, example images and production indexing mode. These are single-run lab values. Earlier runs varied. Preview SEO was 69 due to intentional noindex. Production field p75, INP and Cloudflare CPU are unknown.

| Page | Performance | Accessibility | SEO |    LCP |    CLS |  TBT | Transfer |
| ---- | ----------: | ------------: | --: | -----: | -----: | ---: | -------: |
| Home |          98 |           100 | 100 | 2.26 s | 0.0004 | 0 ms |   353 KB |
| Rohu |          97 |           100 | 100 | 2.56 s | 0.0013 | 0 ms |   368 KB |

The product page took 2.56 seconds to paint its largest element in this run. Check its 75th percentile against the 2.5 second target once field data is available.

## Open checks and limitations

- [ ] No deployment, remote writes, purchases or paid sends. The unauthenticated launch preflight failed closed at missing STAGE. Supply real identity, domain, shop contact, hours, zone terms, stock, photos, prices, tax decision, payment and policy approval. Defaults are development fixtures only.
- [ ] Verify hosted Supabase Auth enrolment, grants, Storage, backup and image recovery, real Turnstile, approved MSG91 WhatsApp and SMS delivery, billing, sender, templates, DLT and an authorised supervised order. The local Docker engine was offline. Embedded PostgreSQL ran instead.
- [ ] Review names, copy and cut details locally, including owner-entered options and locality names. Perform Android hardware, assistive technology, full keyboard and zoom checks. Real Google Rich Results, DNS, Search Console and business listing checks require final public URLs.
- [ ] Coverage is representative. It does not certify every combination of checkout, imports, coupons, account and owner actions. Dashboard order search is per page. Recent customer and ledger views are bounded to 500 entries. Privacy deletion is a manual owner-reviewed process. Customer notifications are in-app order and ticket updates. Dynamic pages use no-store instead of a shared catalogue cache. Check capacity again before increasing volume.
