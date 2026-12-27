# Shore Market on Amplify Gen 3

## Connect GitHub

Select **Asia Pacific (Mumbai)** (`ap-south-1`) in the [Amplify console](https://ap-south-1.console.aws.amazon.com/amplify/home?region=ap-south-1). This project uses Mumbai for deployments from Hyderabad. Amplify Gen 3 was unavailable in the Hyderabad region when checked. Selecting an AWS region does not change shop addresses or delivery zones.

In the Amplify Gen 3 console, select GitHub and authorize access to `karthikgoud24/ecommerce`. Choose `main` and use the repository root. The production branch can automatically deploy on push. Use an isolated preview branch for testing before opening the shop.

Use the free Basic plan with overages off. If AWS shows zero app or backend capacity, resolve the account limits before proceeding. Linking GitHub still requires those quotas.

Keep `amplify.jsonc`, `migrations/`, `.npmrc` and `package-lock.json` in the checkout. Use Node 24, `npm ci`, `npm run build` and the `.amplify` output directory. The SvelteKit application needs server compute and the Gen 3 backend. Verify that the deployment applies all ten migrations. Check `/health` for HTTP 200 before setting up the owner.

Enter server settings in Amplify, using `.env.example` as a list of names. Never commit actual values. Leave ordering closed until delivery, authentication and [Razorpay setup](RAZORPAY_SETUP.md) have been tested.

## Optional local CLI

Use Node 24 and AWS CLI v2. To select the per-user tools in PowerShell on this PC, run

```powershell
$root = "$env:LOCALAPPDATA\ShoreAmplify"
$env:Path = "$root\node_modules\node-win-x64\bin;$root\cli\Amazon\AWSCLIV2;$env:Path"
```

## Local testing

Run `npm ci` on a clean checkout. Start Docker and close other Vite instances for this checkout. Run `aws amplifygen3 local run` and check /health on the printed URL. Stop with `aws amplifygen3 local stop`. The embedded demo uses a separate database. No demo accounts or stock transfer.

## Preview

Run `aws login` and verify the account with `aws sts get-caller-identity`. Check `aws amplifygen3 app list --region ap-south-1` for a naming conflict with `ecommerce`. Run `npm run build` and `npm run deploy`. The deploy script explicitly targets preview in Mumbai. Use `--region ap-south-1` for subsequent Amplify commands. Keep access controls enabled. Set STAGE to preview and SHOP_ORIGIN to the HTTPS origin from the Visit URL without a trailing slash. Redeploy after changing variables. Check /health, the storefront, owner login and an image upload.

## Owner

Create a verified Amplify Auth email/password user on the correct branch. Use its UUID as OWNER_ID and insert that same UUID into market.owners(id) in the branch database. Provision a unique random Base32 secret in the owner's authenticator and the server-only OWNER_TOTP_SECRET variable. Use standard six-digit, 30-second codes. Keep all secrets out of Git. Photos are stored in market.images with a 350 KB WebP limit.

## Before opening

Leave OTP_PROTECTION_VERIFIED and OTP_VERIFIED set to no until bot protection and real OTP delivery have been tested. The flags do not install protection. Customer login and ordering stay disabled in preview. Production requires a separate HTTPS origin, STAGE=production, MSG91_KEY as a secret, MSG91_WIDGET, SMS_CHANNEL and optionally WHATSAPP_CHANNEL. Verify owner access, inventory, pricing and order handling before opening.

## Release and recovery

Gen 3 reads [amplify.jsonc](amplify.jsonc) and caches dependencies by default. [amplify.yml](amplify.yml) mirrors the frontend build for Hosting tools. This project requires Gen 3 for Postgres and Auth. Keep the adapter's generated routes for SSR and APIs. An index.html rewrite would break them.

1. Run `npm run db:start` and `npm run quality` for lint, formatting, type checks, unit and database tests, a restore drill, Playwright and the production build. Use `npm run db:stop` after testing. With the local Gen 3 backend on port 3001 and the migrations applied, run `node scripts/check-amplify.mjs` to probe the compiled handler on port 5189. This uses local data and simulated proxy headers. It does not test public TLS.
2. Check both Amplify app lists and the applied Gen 3 quotas in Mumbai. If app, backend, database branch, concurrent deployment or build capacity is zero, follow up on the account restriction in [AWS Support](https://console.aws.amazon.com/support/home#/case/history). Keep Basic and spending limits unchanged.
3. If the app is absent, connect the repository once. Use the existing application when already connected. Check the GitHub App installation has access to this repository only.

```sh
aws amplifygen3 create --name ecommerce --git https://github.com/karthikgoud24/ecommerce --git-branch main --region ap-south-1
aws amplifygen3 app get --app ecommerce --region ap-south-1
```

4. Use the assigned production HTTPS origin for SHOP_ORIGIN. Set variables before publishing. From a clean, tested main checkout, deploy with `aws amplifygen3 deploy -e production --region ap-south-1` if no Git deployment has started. After connection, pushes to main deploy automatically. GitHub Actions runs separately, so review checks before merging.
5. Confirm the production commit, migrations and logs in Amplify. Check HTTPS, /health, robots.txt, sitemap.xml, canonical URLs, real product images, deep links and refreshes. Verify owner MFA, denial of anonymous API access, delivery areas, order totals, stock and order history on desktop and mobile. Check that client addresses used for rate limits distinguish separate networks behind the proxy. Keep ordering closed until all external checks pass.
6. For recovery, close ordering, reconcile outstanding payments and preserve a database backup. Revert the faulty commit through Git and deploy the reviewed fix. A code rollback does not reverse migrations. Use new forward migrations and verify recovery in isolation.

## Production configuration

Use the Amplify Gen 3 CLI in a trusted interactive terminal. These example commands prompt for the secret without echoing it. Repeat the first command for each secret, always including `--secret`. Redeploy after changing values.

```sh
aws amplifygen3 var set OWNER_TOTP_SECRET --secret -e production --app ecommerce --region ap-south-1
aws amplifygen3 var set STAGE production -e production --app ecommerce --region ap-south-1
aws amplifygen3 var set RAZORPAY_LIVE_APPROVED no -e production --app ecommerce --region ap-south-1
```

- Store OWNER_TOTP_SECRET and MSG91_KEY as secrets. Configure OWNER_ID, SHOP_ORIGIN, MSG91_WIDGET, SMS_CHANNEL, optional WHATSAPP_CHANNEL and the two OTP flags as described above. Amplify supplies the backend URL, publishable key and branch connection at runtime. Never put private values in frontend variables.
- Keep Razorpay disabled in production. Test mode is intentionally rejected at STAGE=production. For the isolated development shop use RAZORPAY_MODE=test, RAZORPAY_KEY_ID and separate secrets RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET. Follow [the payment test plan](RAZORPAY_SETUP.md). Real provider tests need the merchant's test account and a reachable webhook.
- MSG91 handles OTP. Verify Indian DLT entity, sender and template approval and widget channel mapping with the provider. The initial shop cap is 50 sends per day. A 5,000 SMS month averages about 167 per day over 30 days. Review resend demand, bot controls and costs with the owner before authorizing changes.
- [Amplify Basic](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html) costs $0 within the included allowances. Monitor storage including WebP images against the 1 GiB branch limit. Configure AWS Free Tier usage alerts and a zero-spend budget. Check log charges separately. [MSG91 India](https://msg91.com/in/pricing/otp) lists 5,000 OTP SMS at ₹1,250 before GST. Confirm current pricing, WhatsApp, registration and payment fees separately.
- For a future owned domain, add it to the production environment in Amplify, publish the requested DNS verification and routing records, and wait for valid HTTPS. Update SHOP_ORIGIN, allowed authentication origins and any webhook URLs. Redeploy and verify redirects, canonical links, cookies, login and sitemap before publicizing the domain.
