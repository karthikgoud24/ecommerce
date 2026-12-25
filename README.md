# Shore Market

A single-shop fish counter for Karimnagar. The editable name is a working title. Launch starts closed. No automated payment collection, marketing messages or live tracking.

## Run on Windows

Use PowerShell in this repository with Node 22.19.0 and npm. Use a non-administrator terminal. These commands need no cloud credentials or Docker.

```powershell
npm ci
npm run db:start
npm run dev
```

Open [the menu](http://127.0.0.1:5173/), [Rohu](http://127.0.0.1:5173/product/rohu) or [owner sign-in](http://127.0.0.1:5173/admin/login).

- Use a synthetic Indian mobile number in local development. The deterministic customer code is displayed on the local verification screen. No OTP leaves this machine.
- Development owner details are generated on first start in `.local/owner.json`. Open it privately in VS Code and add its `secret` as a time-based key in an authenticator. Never copy those credentials into a deployment. The owner flow requires email, password and a current TOTP. No automatic owner promotion.
- The npm script starts a persistent PostgreSQL 17 cluster under `.local/pg` on loopback port 55439. No system service is installed. Run `npm run db:stop` before reinstalling dependencies on Windows. `npm run db:start` resumes it. Stop Vite with Ctrl+C.
- `npm run db:reset` **erases this local market**, generates a new local owner and reseeds six demo products, stock, slots and a coupon. Use it when the demo stock expires after eight days. Development images are AI-generated illustrations of packs, created with OpenAI image generation for this project. They are fixtures under `static/demo`. Replace with owned, correctly matched shop photographs and descriptive alt text before publishing. The fish mark and lake design are original SVGs. The local Fontsource packages include their OFL licences.
- The storefront and owner dashboard use English. The moon or sun button switches between light and dark mode. The site follows the device setting until you choose a theme. Your choice is saved in this browser and applies across tabs. Receipts print on a white background.
- The public site has `/shop`, `/category/{slug}`, `/search`, `/product/{slug}`, `/delivery`, `/help`, `/about`, `/contact`, `/policies`, `/login`, `/cart`, `/checkout`, `/confirmation/{reference}`, `/orders`, `/orders/{reference}`, `/receipt/{reference}`, `/account`, `/addresses`, `/profile` and `/favourites`. The owner works from `/admin`. No storefront link grants access.

## Run the checks

Keep production environment variables out of the test terminal. Leave ports 5174 and 8799 free. Playwright starts a separate server and resets only the local `shore_e2e` database. Database integration tests and the restore drill create uniquely named local databases and drop only their own targets.

```powershell
npx playwright install chromium webkit firefox
npm run db:start
npm run quality
npm run worker:lab
```

Run checks individually with `npm run lint`, `npm run format:check`, `npm run check`, `npm test`, `npm run db:test`, `npm run restore:test`, `npm run test:e2e`, `npm run build` and `npm run worker:test`. `npm run types:db` regenerates table types from local PostgreSQL. Run `npm run format` after regeneration. CI uses the committed lockfile and the npm peer-resolution option in `.npmrc`. It does not deploy.

`npm run preview` invokes Wrangler on the built Worker. Without secrets expect maintenance mode and a 503 health result. `node scripts/worker.mjs --serve` instead runs the compiled modules in local workerd at http://127.0.0.1:8799 with a read-only PostgREST transport fixture backed by local PostgreSQL. The lab command uses that same isolated Worker over local HTTPS with production indexing rules and a self-signed certificate. Worker tests reject unexpected outbound requests and scan for development-only code. No public launch or live authentication is exercised. See [test evidence](PROGRESS.md).

## Database and deployment

1. Create a dedicated Supabase Free project in [Mumbai if available](https://supabase.com/docs/guides/platform/regions). Disable public signups and anonymous sign-ins. Enable [authenticator TOTP](https://supabase.com/docs/guides/auth/auth-mfa/totp). Expose only `public` through the Data API. Keep the `market` schema private. Use the direct or session-pooler PostgreSQL URI with certificate verification. Install the project CA if required by your network. Never put a privileged connection string in browser code.
2. Copy `.env.example` to an ignored local `.env` only on a trusted provisioning machine, or use a password manager to inject environment variables. Set `DATABASE_URL` with `sslmode=verify-full` and the verified host. Set `SUPABASE_URL`, `SERVICE_KEY` (backend secret or legacy service-role key), `AUTH_KEY` (publishable or legacy anon key) and `OWNER_EMAIL`. Use a different project for development. `npm run migrate` applies numbered migrations in a transaction and records versions in `public.shore_versions`. Stick to that migration runner for that project. No seed runs remotely.
3. Migrations create the public image bucket `catalogue` with a 350 KB WebP limit and a restrictive ordinary-user policy. It stores only public menu photos. Check Storage and grants in the Supabase dashboard. Anonymous and authenticated roles must have no executable market RPCs, private schema access or bucket writes. The Worker validates the owner on each write. See [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and [the data dictionary](OPERATIONS.md).
4. With Docker available, `npx supabase start` supplies a separate local Supabase stack using `supabase/config.toml` and the numbered migrations. Run `npx supabase status` privately for connection details. Do not also run the custom migration runner against that already migrated instance. Use `npx supabase stop` when done. On Windows without Docker the embedded path above is complete for the local journey. For provider testing, use an isolated hosted development project, migrate it as above, and deploy a separate protected preview Worker. Keep real customer records out of it.
5. For the real owner, run `npm run owner` from a trusted terminal. Enter a unique password of at least 16 characters at the masked prompt. Store the printed immutable `OWNER_ID` in configuration. The script creates one confirmed Supabase Auth user and one active private identity. Sign in at `/admin/login` within 30 minutes to register the authenticator and enter a valid code. Until then there is no dashboard access. The active record, server allowlist, Supabase user, verified TOTP, AAL2 and local session are checked together. Idle timeout is 15 minutes. Reauthenticate after five minutes for sensitive writes, uploads, refunds and report access.
6. Use [Workers with Static Assets](https://developers.cloudflare.com/workers/framework-guides/web-apps/sveltekit/). Build with `npm run build`. For **authorised setup only**, use `npx wrangler login` then `npx wrangler deploy` with the default unbound configuration. Both workers.dev and preview URLs are disabled. Set the Worker secrets before binding a route. Use `npx wrangler secret put SHOP_ORIGIN` and repeat for each runtime name below. Enter the values at the secure prompts. Never paste secrets into source files, terminal commands, logs or chat.

| Runtime names                                 | Meaning                                                                                                               |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| STAGE, SHOP_ORIGIN                            | Use setup or preview until authorised. The origin is one exact HTTPS origin without a slash, path, user info or query |
| SUPABASE_URL, SERVICE_KEY, AUTH_KEY, OWNER_ID | Project HTTPS URL, secret key, publishable key, provisioned ID                                                        |
| TURNSTILE_SITE, TURNSTILE_SECRET              | Public site key and private verification key                                                                          |
| MSG91_WIDGET, MSG91_KEY                       | Widget ID and private authkey                                                                                         |
| WHATSAPP_CHANNEL, SMS_CHANNEL                 | Retry channel IDs copied from the actual widget                                                                       |
| OTP_VERIFIED                                  | Set to yes only after approved end-to-end verification                                                                |

`DATABASE_URL`, `LAUNCH_REVIEWED` and `OWNER_EMAIL` are for the CLI only. A local `.env` does not install remote secrets. Use separate Worker names, domains, database projects, storage and secrets for staging. For a private preview before a purchase, use a separate workers.dev hostname protected by Cloudflare Access and set that hostname as the origin. Require sign-in and confirm unauthorised requests are denied. Never expose the Vite development server to the internet.

7. For the final domain use the Cloudflare DNS zone and attach the apex as a Worker Custom Domain. Wait for an active certificate, verify HTTPS and redirect HTTP. Redirect www to the exact origin with one permanent redirect preserving path and query. Restrict allowed origins and Turnstile to that host. Test `/health`, `/robots.txt`, `/sitemap.xml` and a product in both themes. Staging must return noindex and disallow crawlers. The Worker keeps application responses private and revalidates each catalogue request. Versioned assets can be cached. Do not add a cache-everything rule.
8. Keep Accept orders off. Enter verified details in Settings, inventory and zones. Review the next two sections. Use a separate test widget and the provider's authorised test number. Set up [Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) with the exact hostname. Its server response must have action `login`. Follow the [MSG91 Widget sequence](https://docs.msg91.com/otp-widget). Set six digits, at most five minutes, WhatsApp as the sole primary channel and SMS only on request. Disable automatic fallback, invisible OTP and the widget's own captcha for this API path. Disable marketing. Turnstile remains in front of the server action.
9. Verify default sender eligibility, template approval, Indian billing, retry IDs, number format, response fields and DLT obligations in the actual account. Validate a real approved send, retry, verification, identity match and replay denial with shop authorisation. No credentials or approval were supplied for these checks. If WhatsApp is unavailable, configure SMS as primary and omit its WhatsApp retry setting. The UI can disclose SMS-only service. The launch preflight flags missing WhatsApp eligibility. Ordinary SMS credits do not establish WhatsApp access.
10. After verification, set `OTP_VERIFIED=yes` and `STAGE=production` in the runtime secret store and local preflight environment. Set `LAUNCH_REVIEWED=yes` locally after owner review. With the store still paused, run `npm run preflight`, then `npm run deploy` only with deployment authorisation. The preflight checks local inputs, database setup and stock. It cannot attest to remote secrets, carrier approvals or consent. Use the shop's approved number for a supervised order, reconcile or cancel it and inspect receipts before opening generally.
11. On trouble, pause ordering immediately. Run `npx wrangler deployments list` and `npm run rollback -- VERSION_ID` with the last known compatible Worker version. Rollback affects code only. Keep old DB columns during a rollout and apply a forward repair or use the isolated restore procedure. Verify the health endpoint and idempotency result before resubmitting an uncertain order.

## Search launch

- Confirm the owner-approved business name, exact address or service area, opening hours, support number, policies and photographs. Inspect visible names, prices, stock, image URLs, canonical HTTPS and structured data on the live host. Check [Product](https://developers.google.com/search/docs/appearance/structured-data/product) and [local business](https://developers.google.com/search/docs/appearance/structured-data/local-business) results in the [Rich Results Test](https://search.google.com/test/rich-results). No indexing or ranking is guaranteed.
- The owner must verify the final domain via DNS in [Search Console](https://search.google.com/search-console), submit `/sitemap.xml`, inspect the homepage and representative product, category and delivery pages and request indexing after fixing any errors. Check private routes stay excluded.
- If eligible, claim and verify an accurate [Google Business Profile](https://support.google.com/business/answer/7091/). Use the real trading name, appropriate fish or seafood market category, true storefront or service area, regular and holiday hours, website and current contact details. Upload genuine shop photographs. Invite honest customer feedback without incentives.
- Optional free Merchant Center listings require eligibility, verified website control, consistent availability, product identifiers where applicable, fulfilment, returns and contact policies. Review actual account rules for perishable local products. Do not enable ads or paid campaigns.

See [owner operations, costs and recovery](OPERATIONS.md).
