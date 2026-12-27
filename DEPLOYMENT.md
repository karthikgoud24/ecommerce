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

Run `aws login` and verify the account with `aws sts get-caller-identity`. Check `aws amplifygen3 app list --region ap-south-1` for a naming conflict with shore-market. Run `npm run build` and `npm run deploy`. The deploy script explicitly targets preview in Mumbai. Use `--region ap-south-1` for subsequent Amplify commands. Keep access controls enabled. Set STAGE to preview and SHOP_ORIGIN to the HTTPS origin from the Visit URL without a trailing slash. Redeploy after changing variables. Check /health, the storefront, owner login and an image upload.

## Owner

Create a verified Amplify Auth email/password user on the correct branch. Use its UUID as OWNER_ID and insert that same UUID into market.owners(id) in the branch database. Provision a unique random Base32 secret in the owner's authenticator and the server-only OWNER_TOTP_SECRET variable. Use standard six-digit, 30-second codes. Keep all secrets out of Git. Photos are stored in market.images with a 350 KB WebP limit.

## Before opening

Leave OTP_PROTECTION_VERIFIED and OTP_VERIFIED set to no until bot protection and real OTP delivery have been tested. The flags do not install protection. Customer login and ordering stay disabled in preview. Production requires a separate HTTPS origin, STAGE=production, MSG91_KEY as a secret, MSG91_WIDGET, SMS_CHANNEL and optionally WHATSAPP_CHANNEL. Verify owner access, inventory, pricing and order handling before opening.
