# Razorpay checkout for Shore Market

Online checkout is optional. Missing credentials hide it from customers. No merchant keys, live transactions or customer records belong in Git.

## Merchant setup

1. Register at the [Razorpay Dashboard](https://dashboard.razorpay.com/). Complete the requested KYC, settlement bank verification, website review and activation steps for your business. Confirm contact details, delivery terms, cancellation and refund eligibility, privacy practices and merchant information before accepting orders.
2. Select Test Mode. Under Account & Settings → API Keys, generate a test key pair. Save the secret in a secure store when shown. See the [API key instructions](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/).
3. Configure automatic capture. Standard Checkout presents eligible methods based on the account and device. The shop records a payment only after server verification of a capture. All amounts use INR paise.
4. In Account & Settings → Webhooks, add `https://<shop-host>/api/payments/webhook`. Use an independent, high-entropy webhook secret and subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed` and `refund.failed`. Confirm the endpoint is reachable from Razorpay without an interactive login. Private previews may block delivery. Keep access controls intact and use an isolated test endpoint for verification.

## Server configuration

Set variables in the server environment before startup. Keep API and webhook secrets in the deployment's secret store. Never prefix these settings with VITE or PUBLIC. Redeploy after configuration changes.

| Variable                | Purpose                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| RAZORPAY_MODE           | Start with `test`. Use `live` only with merchant authorization.                            |
| RAZORPAY_KEY_ID         | Key ID for the selected mode. This is the only key sent to Checkout.                       |
| RAZORPAY_KEY_SECRET     | Private API key secret for that ID.                                                        |
| RAZORPAY_WEBHOOK_SECRET | Secret matching the webhook in the same mode.                                              |
| RAZORPAY_LIVE_APPROVED  | Keep at `no` until explicitly authorized. Live mode requires `yes` and `STAGE=production`. |
| SHOP_ORIGIN             | Exact HTTPS origin without a trailing slash.                                               |

## Test before launch

Use Node 24, `npm ci`, `npm run db:start` and `npm run dev` for the embedded development shop. Supply test variables through the process environment. Do not use production customer data or live credentials. In owner settings enable online payment for the test shop. Hosted previews keep customer OTP disabled, so use the local fixture for checkout testing. See [deployment setup](DEPLOYMENT.md) for the separate Amplify database.

Follow the [Standard Checkout test instructions](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/). Check success, failure, dismissal, refresh, retries, duplicate notifications and a delayed capture on mobile and desktop. Compare the reference, amount, capture status and currency with the test dashboard. Verify that one capture produces one ledger entry. For a failed delivery inspect [webhook validation](https://razorpay.com/docs/webhooks/validate-test/), the original body, mode and secret.

In Admin → Payments, reconcile the captured test order. Test a partial refund in paise, then refund the remaining balance, using a reason and confirming each action. A recent owner login is required. Match the refund IDs and processed totals against Razorpay. A timeout can leave an initiated refund. Reconcile and verify the provider record before attempting any further action. Never manually credit an uncertain payment.

Stock holds last up to 15 minutes. The next catalogue, order or checkout request releases expired reservations. A late capture on a cancelled order needs owner review and refund. Compare the transaction CSV, provider payments, refunds and settlement reports regularly. Net receipts exclude payment provider fees and are not a settlement statement.

## Live approval and rollback

After test sign-off and merchant authorization, generate a separate Live Mode key pair and configure a separate live webhook. Verify automatic capture, HTTPS, backup recovery, owner MFA, OTP protection and customer support contacts. Replace the test variables, enable the live flags and redeploy. Check the merchant's [transaction pricing](https://razorpay.com/pricing/) and messaging charges independently of the hosting plan.

To pause new online orders, deselect online payment in shop settings. Keep credentials and webhooks available for outstanding payments and refunds. Reconcile open orders before rolling back application code. Preserve the database and payment history. Rotate compromised credentials immediately and verify the webhook after rotation.
