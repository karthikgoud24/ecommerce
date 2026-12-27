# Shore Market

A single-shop fish counter for Karimnagar. The editable name is a working title. Launch starts closed. No automated payment collection, marketing messages or live tracking.

## Run on Windows

Use PowerShell in this repository with Node 24 and npm. Use a non-administrator terminal. These commands need no cloud credentials or Docker.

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

Keep production environment variables out of the test terminal. Leave ports 5174 free. Playwright starts a separate server and resets only the local `shore_e2e` database. Database integration tests and the restore drill create uniquely named local databases and drop only their own targets.

```powershell
npx playwright install chromium webkit firefox
npm run db:start
npm run quality
```

Run checks individually with `npm run lint`, `npm run format:check`, `npm run check`, `npm test`, `npm run db:test`, `npm run restore:test`, `npm run test:e2e` and `npm run build`. `npm run types:db` regenerates table types from local PostgreSQL. Run `npm run format` after regeneration. CI uses the committed lockfile and the npm peer-resolution option in `.npmrc`. It does not deploy.

## Deployment

See [Amplify setup](DEPLOYMENT.md) for the full stack, preview, authentication and deployment checks.

## Search launch

- Confirm the owner-approved business name, exact address or service area, opening hours, support number, policies and photographs. Inspect visible names, prices, stock, image URLs, canonical HTTPS and structured data on the live host. Check [Product](https://developers.google.com/search/docs/appearance/structured-data/product) and [local business](https://developers.google.com/search/docs/appearance/structured-data/local-business) results in the [Rich Results Test](https://search.google.com/test/rich-results). No indexing or ranking is guaranteed.
- The owner must verify the final domain via DNS in [Search Console](https://search.google.com/search-console), submit `/sitemap.xml`, inspect the homepage and representative product, category and delivery pages and request indexing after fixing any errors. Check private routes stay excluded.
- If eligible, claim and verify an accurate [Google Business Profile](https://support.google.com/business/answer/7091/). Use the real trading name, appropriate fish or seafood market category, true storefront or service area, regular and holiday hours, website and current contact details. Upload genuine shop photographs. Invite honest customer feedback without incentives.
- Optional free Merchant Center listings require eligibility, verified website control, consistent availability, product identifiers where applicable, fulfilment, returns and contact policies. Review actual account rules for perishable local products. Do not enable ads or paid campaigns.

See [owner operations, costs and recovery](OPERATIONS.md).
