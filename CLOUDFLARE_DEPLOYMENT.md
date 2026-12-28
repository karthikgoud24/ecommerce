# Karimnagar Fish Shop on Cloudflare

[Storefront](https://ecommerce.gkarthikgoud2412.workers.dev/) · [Database health](https://ecommerce.gkarthikgoud2412.workers.dev/health) · [Owner sign-in](https://ecommerce.gkarthikgoud2412.workers.dev/admin/login)

Release `ee7ba17e-1b0b-458d-acf2-39801bbb8bbc` uses a [Cloudflare placement hint](https://developers.cloudflare.com/workers/configuration/placement/) close to the existing Neon endpoint. This hint provisions no AWS resources. Sampled Worker wall times for database-backed routes decreased from about 1.5 seconds to 101–163 ms. These samples exclude the browser connection and do not establish a Core Web Vitals score. A transient connection reset during verification led to limited GET-only retries. Status and security checks remain strict.

The public site runs on the existing `ecommerce` Worker. This release starts with an empty catalogue and ordering closed. No real orders, payments, SMS or WhatsApp messages were sent. No customer records, products or credentials were copied from AWS.

## Deployment boundaries

| Area      | Cloudflare                                                                  | Amplify                                     |
| --------- | --------------------------------------------------------------------------- | ------------------------------------------- |
| Git       | `cloudflare-production` forked from `208a9f3`                               | `main` unchanged at `208a9f3` during setup  |
| Runtime   | SvelteKit SSR, API routes and Workers Static Assets with Node compatibility | Existing Node 24 Gen 3 adapter and settings |
| Data      | Independent Neon PostgreSQL 17 project `karimnagar-cloudflare`, Singapore   | Gen 3 PostgreSQL configuration unchanged    |
| Sign-in   | MSG91 plus Turnstile for customers, dedicated owner credentials and TOTP    | Original Amplify Auth integration retained  |
| Payments  | Razorpay test mode only                                                     | Original settings and webhooks untouched    |
| Discovery | HTTP noindex, HTML noindex, static asset headers and robots disallow all    | Original indexing rules untouched           |

Read-only AWS checks found no deployed Gen 3 app across its supported regions and no Hosting app in the enabled regions checked. No AWS URL was available for a live comparison. Neither AWS deployment file, IAM, DNS nor any existing database was modified. Keep these branches separate. Check automatic branch previews again before pushing if an Amplify app is connected later.

## Release checks

Use Node 24 and the locked npm dependencies. Use a clean checkout of this branch. No real credentials are needed for the local tests.

```sh
npm ci
npx playwright install chromium webkit firefox
npm run db:start
npm run quality
npm run build:cf
npm run test:cf
npx wrangler deploy --dry-run
npm run db:stop
```

The isolated local database listens on loopback port 55449. `quality` includes a local build for adapter compatibility. It does not publish. The Cloudflare build writes the runtime to `.svelte-kit/cloudflare/worker` and assets under `.svelte-kit/cloudflare/client`. Wrangler uses the adapter-generated config via `.wrangler/deploy/config.json`. Avoid the generic `npm run deploy` command on this branch because it targets AWS.

After verifying the current account with `npx wrangler whoami`, publish and verify with

```sh
npm run deploy:cf
npm run test:cf -- --public
```

The release passed lint, formatting, type checking, 12 unit tests, 9 database tests, a backup restore drill, 13 Playwright tests across Chromium, WebKit and Firefox, a Worker dry run and local workerd checks. Local tests use isolated fixtures for customer login, browsing, checkout, stock, uploads, owner MFA and payment safeguards. No production fixtures are installed. Wrangler's local self-signed TLS endpoint produced certificate warnings in the browser test. Only local tests permit that certificate.

Public probes covered HTTPS, health, sitemap, robots, navigation, search, cart, checkout, account and login pages, refreshes at 390 and 1440 pixels, CSP, noindex and unauthorized API requests. One early probe lacked CSP during release. Subsequent direct and browser probes passed. Browser errors fail the probe. A real product, authenticated ordering, owner operations, external notification delivery and provider checkout still require shop setup.

## Data and recovery

The ten repository migrations were applied to a verified empty project. The Worker uses a separate login without schema ownership, role management or database creation. Its policies allow shop-table access for the server API. Never share this database connection with browsers. HTTPS and database TLS are verified outside the local fixture. Each Worker request closes its own database pool. The Neon pooler reuses upstream connections. Order, OTP, inventory and payment state stay transactional. Uploaded WebP files are limited to 350 KB and stored in `market.images`. Public file names are unique and cacheable. Sensitive dynamic responses use private no-store.

`scripts/cloudflare-database.mjs` is a one-time bootstrap for a fresh empty Neon database. It takes direct and pooled owner URLs via `CF_MIGRATION_URL` and `CF_POOL_URL` from a secure shell, refuses initialized targets and writes a temporary ignored runtime secret file. Do not rerun it for upgrades. The initial plaintext file was removed after upload and the encrypted recovery copy is local to the Windows user. For upgrades, back up the isolated branch first, test forward-only migrations in isolation, review grants and policies for new tables and verify health before enabling writes. Never use the embedded fixture reset on a hosted database.

No synchronization is enabled. If later approved, export only reviewed catalogue and price records with stable identifiers, validate them in staging and reconcile inventory at a controlled cutover. Never mirror sessions, OTPs, owner keys, customer data or payment events through a catalogue import.

## First owner setup on Windows

Use the Cloudflare worktree on the Windows account that provisioned the shop. Run `npm run owner:check` to check the Worker origin, encrypted database connection and empty owner table. Run `npm run owner:setup` for the private setup window. Both require a current Wrangler login and the local Windows-protected database configuration. Neither command creates a public sign-up page.

1. Enter your email. This is your login identifier. The shop does not send a verification email or a password reset link.
2. Save the generated password in your password manager under the shop's [owner sign-in](https://ecommerce.gkarthikgoud2412.workers.dev/admin/login). The setup window closes after 20 minutes.
3. Scan the QR code with a TOTP authenticator on your phone. Keep the QR private. Match the four-character suffix of the new Shop owner entry to the setup window. Enter the current six digits in the setup window and select **Activate admin**. Wait for the success message.
4. Open the owner sign-in page, enter your email and saved password, then enter the current authenticator code. Codes refresh every 30 seconds. Use a fresh code for each login. Customer SMS codes cannot authorize admin access.

The first-owner command refuses existing owners or owner credentials. It also checks that the latest Worker version serves all traffic before asking for a code. After a rollback or a staged rollout, review the code before deploying a tested build. Cloudflare can reject secret edits while a newer version is inactive.

Setup checks for existing secrets before retrying a publish. It verifies the password against the configured shop without opening an admin session. If interrupted during activation, check both the Worker secret names and the owner row before recovery. Keep the saved password and authenticator entry. Do not reset the database or run the bootstrap script. A cancelled enrollment before activation writes no credentials. Remove any unused authenticator entry before starting over.

## Changing an existing owner's email and password

From the same private Windows checkout, run `npm run owner:password`. It requires Cloudflare deployment access, the local Windows-protected database configuration and exactly one active owner. The command checks the shop before showing a private window. Enter the owner email, save the new password in your password manager, confirm that you saved it and select **Update sign-in**. Cancelling the form leaves the live credentials unchanged.

The command rechecks the active version, updates only `CF_OWNER_EMAIL` and `CF_OWNER_PASSWORD_SHA256` together and tests the new credentials at the shop's password step. The owner ID and authenticator stay the same. Use the saved password on the [sign-in page](https://ecommerce.gkarthikgoud2412.workers.dev/admin/login). Keep the hash in Cloudflare. Finish signing in with a fresh six-digit code from the paired Shop owner entry. If the update cannot be verified, keep the new password while checking deployment status.

Changing the password does not end existing sessions. To sign out all owner devices, open **Audit** immediately after signing in and choose **Revoke owner sessions**. This also signs you out.

## Secrets and launch gates

Use **Cloudflare Dashboard → Workers & Pages → ecommerce → Settings → Variables and Secrets**. Choose Secret for private values, or run `npx wrangler secret put NAME` in an interactive terminal and enter the value at its hidden prompt. Keep secrets out of source, build output, shell arguments and chat. The placeholder list is in `cloudflare.env.example`.

- Already provisioned as Worker secrets are `CF_DATABASE_URL`, `TURNSTILE_SITE` and `TURNSTILE_SECRET`. The managed widget is restricted to this Worker hostname.
- Versioned variables in `wrangler.jsonc` are `STAGE`, `SHOP_ORIGIN`, `SMS_CHANNEL`, `SMS_LOGIN_ENABLED`, `OTP_VERIFIED`, `RAZORPAY_MODE` and `RAZORPAY_LIVE_APPROVED`. Keep the last two at test and no. Only use the exact HTTPS origin without a trailing slash.
- The local owner setup generates a random 192-bit password. It stores the owner email as `CF_OWNER_EMAIL`, the password's lowercase hex SHA-256 digest as `CF_OWNER_PASSWORD_SHA256`, the UUID matching `market.owners(id)` as `OWNER_ID`, and a unique Base32 authenticator secret as `OWNER_TOTP_SECRET`. Never use a human-chosen password with this digest. Verify access before loading inventory.
- Configure `MSG91_KEY`, `MSG91_WIDGET`, `SMS_CHANNEL` and optional `WHATSAPP_CHANNEL`. For an SMS-only [default widget](https://docs.msg91.com/otp-widget), set `SMS_CHANNEL` to `default` and leave WhatsApp unset. The app then omits the optional retry channel. For a custom widget, use the configured SMS channel ID and verify the Indian entity, approved sender and DLT template. Use a separate nonproduction widget for demo credentials and remove them before any public use. Check provider channel order and delivery permissions. For the [MSG91 server API](https://docs.msg91.com/otp-widget), disable Google CAPTCHA validation and Invisible OTP in this widget. A second CAPTCHA can trigger `Invalid Captcha Token` even after a successful Turnstile challenge. Keep Turnstile enabled in the app. It verifies the login action and hostname on the server. The database enforces a 30-second resend cooldown and five verification attempts. Set `SMS_LOGIN_ENABLED=no` and redeploy to pause requests. The Cloudflare Worker requires an explicit `yes` to permit real SMS. Keep `OTP_VERIFIED=no` until end-to-end verification is confirmed and opening orders is separately authorized. The shop reserves up to 30 delivery attempts per calendar month in India, including resends and provider failures, using a shared PostgreSQL counter. The MSG91 widget cap is ₹10. Verify the cap again after billing rolls over. No automated check should send a real SMS.
- Use separate test credentials `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. Set only a separate test webhook at `https://ecommerce.gkarthikgoud2412.workers.dev/api/payments/webhook`. Follow the test cases in [Razorpay setup](RAZORPAY_SETUP.md). This build rejects live keys. Leave all existing live webhooks unchanged.
- Confirm real business details, inventory, service areas, fees, payment options, notifications and refund handling before opening. The public catalogue will remain empty until real items are added.

## GitHub, costs and maintenance

The workflow `.github/workflows/cloudflare.yml` listens only for pushes to `cloudflare-production`. It validates the site and explicitly skips publication when dedicated credentials are absent. Add `CLOUDFLARE_ACCOUNT_ID` and a scoped Workers Scripts Edit `CLOUDFLARE_API_TOKEN` under [GitHub Actions secrets](https://github.com/karthikgoud24/ecommerce/settings/secrets/actions). Never reuse a personal Wrangler OAuth token. The release here used Wrangler directly. Automated publishing was not verified.

Expected infrastructure cost is $0/month within [Workers Free](https://developers.cloudflare.com/workers/platform/limits/), [Turnstile Free](https://developers.cloudflare.com/turnstile/plans/) and [Neon Free](https://neon.com/docs/introduction/plans). Workers lists 100,000 daily requests and 10 ms CPU per invocation. Neon lists 100 CU-hours, 1 GB storage and 5 GB public transfer per project per month. Monitor CPU, database transfer and image storage. Some sampled requests exceeded 10 ms CPU even though Cloudflare reported successful outcomes. No paid add-ons were activated. [MSG91 India](https://msg91.com/in/pricing/otp) lists 5,000 SMS OTPs at ₹1,250 before GST. WhatsApp, DLT and payment fees are separate.

For a future authorized domain cutover, bind the owned hostname to this Worker only after confirming it is free of production conflicts. Verify its certificate, update SHOP_ORIGIN, Turnstile hostnames and the separate payment test webhook. Check cookies, canonical URLs, redirects and sitemap. Remove indexing restrictions in the server, robots and static headers only after the canonical site switches.

For rollback, close ordering, inspect `npx wrangler deployments list`, then use `npx wrangler rollback VERSION_ID` for a reviewed compatible version. The first verified database-backed build was `6ad22864-e516-4652-a5d3-506e7bfad204`. The pre-release version `f7bc514b-8cbe-4340-97f9-940941200e91` had no working backend. A Worker rollback does not restore database state. Check secrets, migrations, health, outstanding payments and stock separately. Use `npx wrangler tail ecommerce` for short diagnostics and keep customer data out of logs.
