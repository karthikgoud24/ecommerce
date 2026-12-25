# Owner handbook

## Before opening

- Sign in privately at /admin/login. Use the authenticator code on your own device. Never share the account with a driver. Use More → Audit to revoke sessions and More to sign out.
- In Settings enter the real English and Telugu names, phone number, address, hours, identifiers only when applicable, support arrangements, privacy, cancellations, missing-item and refund policies. Upload a logo and optional cover. Preview both languages. Choose cash and/or UPI at handover. Tax is zero until an applicable rate is supplied. Use integer basis points, where 100 means 1%. Review the calculation with the shop's adviser.
- In Delivery, enter one unambiguous locality and six-digit PIN per zone. Use priorities, days, start times in 24-hour IST, local cutoff, lead minutes, per-slot capacity, blackouts, fees, minimum and free threshold. Zero free threshold makes all orders free for delivery. Create just one pickup rule. Test each pair. Enable a radius only after setting verified shop coordinates. A flagged pin can be removed for a confirmed manual address. A pin never supplies a house number.
- Categories come first. Add a fish, enter both descriptions, aliases, SKU, weight basis, raw consumption per pack, prep options and fees, and upload owned images. Choose the crop position before selecting a photo. Use distinct SKUs for each option. Duplicate, edit, review and publish. Make no substantial changes to the meaning of an existing SKU. Retire it and create another. Reordering uses the display order. JSON exports can be edited and reimported with the IDs preserved. Check row feedback before confirming. Never bulk replace live products without a backup.
- In Stock, receive a batch with the supplier, actual weight or pieces, time, sell-by, cost when known and notes. Use the same raw unit consistently for every pack of a fish. Enter all monetary values in **paise**. A ₹120 pack costs 12000 paise. A guaranteed 500 g net pack might require more raw stock. Determine consumption from your own preparation records. A gross pack uses its listed raw weight. Estimated yield is separate.
- Review Today for active work, the next slots and stock. Use Settings to confirm the launch checks. Open the shop only after the approved verification described in README. Use Pause shop for a store-wide stop, Pause for an individual zone and Sold out for an item. Agreed slots and prices on existing orders remain unchanged.

## Processing an order

1. Check the reference, promised time, delivery details, notes and packs. Accept, or reject with an honest reason. Resolve any mismatch directly before proceeding. Never silently substitute.
2. Switch to Preparing when cutting begins. The reservation becomes consumed. Print the packing ticket. Mark Packed, then Ready for pickup or Out for delivery. Give only the information needed for the delivery to the assigned person. Directions opens Google Maps for the confirmed location or formatted address.
3. Verify cash or the actual bank credit yourself. Enter method, amount in paise and receipt reference. Use Record payment once. The button records money already received. It cannot move funds. A screenshot or a customer's phone screen is insufficient. Confirm Delivered or Collected. Print the receipt if needed.
4. If delivery fails, record a reason. For complaints, use Customers to review the ticket and order. Contact the customer, record the decision, arrange any actual refund outside the system and record the exact refund reference and amount. Refunds may be partial. Check the paid and refunded totals. Do not put account numbers or private staff comments in customer-visible reasons. Use Internal notes.
5. Before prep, cancellation or rejection releases the slot, coupon and reservation. After cutting, cancellation requires owner action and records prepared loss. Do not put it back into sellable stock. Resolve privacy requests after identity verification. Give customers only their own data, correct inaccuracies and follow the approved retention schedule for accounting records. Support resolution alone does not erase data. Use the controlled database procedure for retention-sensitive redaction after owner approval.
6. At close, pause if needed, count available stock excluding committed packs and enter a closing reconciliation for each batch. Write the reason, including spoilage or damage. Investigate unexplained adjustments. Reconcile cash, UPI receipts, outstanding balances and actual refunds against Reports for the IST date. Booked sales exclude rejected, cancelled and failed orders. Cash and UPI use collection dates. SKU sales include prep before discounts and exclude shipping. Purchase costs are incomplete if any batch is missing cost. No profit is inferred. Export and store reports privately.

## Calculation and data dictionary

PostgreSQL stores integer paise and integer raw units. Time instants use timestamptz. Schedules, reports and daily message budgets use Asia/Kolkata. Each server quote totals unit price × quantity, preparation × quantity, one discount limited to eligible item value and coupon cap, then configured tax on discounted items plus preparation. It rounds percentages half up in integer basis points. Delivery is added last. The minimum and free threshold use the pre-discount merchandise subtotal. Pickup always has zero shipping. Slots start strictly after lead time and must precede batch expiry. The booking cutoff is exclusive. A request key and server fingerprint bind one checkout attempt. The browser checks a pending key after uncertain completion. Look up the existing order before placing another.

| Relations in market                                             | Purpose                                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| settings, owners, customers, sessions, challenges, limits       | Single shop, owner authorization, phone identities, hashed session and challenge bindings, spend limits |
| categories, products, translations, variants, photos, redirects | Published catalogue, bilingual text, pack rules and preserved links                                     |
| addresses, zones, slots                                         | Address ownership, availability rules and capacity                                                      |
| carts, merges, favourites                                       | Customer selections and replay-safe guest merges                                                        |
| batches, ledger, allocations                                    | Received, reserved, consumed and discarded raw units with batch history                                 |
| orders, order_items, events                                     | Immutable price, address and cut details, transitions and customer-visible reasons                      |
| coupons, redemptions, payments, refunds                         | Usage limits, collections and refunds                                                                   |
| reviews, tickets, audit                                         | Verified purchases, support requests and redacted owner actions                                         |

The Worker calls the restricted public RPCs through server-only credentials. Anonymous pages read one batched catalogue. Private requests use hashed cookie lookups. The order function locks the customer, zone, coupon and affected inventory in a consistent sequence and writes all records in one transaction. Allocation uses earliest eligible sell-by first. Catalogue and account content is dynamic. Application responses use no-store to avoid stale stock and private content leakage. No synthetic keep-alive job runs.

## Backup, restore and recovery

Use an encrypted workstation and a restricted directory. CLI backup exports carry customer and address information. Keep them outside Git and public storage. Adopt a retention window with the owner. Repeat daily and before bulk changes. On Free, plan for manual [Supabase backups](https://supabase.com/docs/guides/platform/backups).

```powershell
npm run backup -- backups/store.json.gz
npm run photos -- backups/photos
npm run restore:test
```

Use new names for each backup. The gzip export uses a repeatable-read snapshot of business relations and migration versions. Sessions, challenges, rate buckets, Auth credentials and image bytes are excluded. Photos are a separate Storage export. Record the source revision and project. The local restore test creates a fresh DB, runs the matching migrations, restores the rows and sequences, checks counts, totals and stock and refuses a second restore into the same target.

For an authorised recovery drill use **only a fresh, isolated project** and matching code revision. Configure the new database and Storage credentials and STAGE=restore. Confirm both projects are distinct. Run the following.

```powershell
npm run restore -- backups/store.json.gz
npm run restore-photos -- backups/photos
```

The restored shop is closed and all owner records are disabled. Provision a new Auth identity, re-enrol TOTP and update the allowlist. On a new Storage host update the old public photo URLs in products, logo and cover to the new project and validate each photo. Compare orders, reservations, receipts and the latest audit records. Reconcile the time since the backup manually. If recovery is necessary, authorise the cutover separately.

For lost MFA or a replacement owner, verify ownership through trusted Supabase project access first. Pause ordering, revoke Supabase sessions, disable the previous owner and invalidate application sessions from the trusted SQL editor.

```sql
begin;
update market.settings set doc = doc || '{"enabled":false}';
update market.owners set active=false, epoch=epoch+1, enroll_until=null where active;
delete from market.sessions where owner_id is not null;
commit;
```

Use a new confirmed owner identity and update OWNER_ID. For expired first enrolment only, verify no factor was registered, remove stale unverified factors in Supabase and re-open the private enrolment window for that verified identity for 30 minutes. On a suspected secret leak rotate the Worker secrets and audit access before reopening. Never log OTPs or full phone numbers. Share only the error ID when requesting help.

## Capacity and cost review

Provider pages checked on 25 December 2026. Recheck at activation. Account-level eligibility and spending are unverified.

- [Workers Free pricing](https://developers.cloudflare.com/workers/platform/pricing/) gives 100,000 dynamic requests per day and 10 ms CPU per invocation. [Static asset requests](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) are free. [Turnstile Free](https://developers.cloudflare.com/turnstile/plans/) allows 20 widgets. Check CPU, failures and request counts daily. Local wall-clock timings do not measure production CPU.
- [Supabase Free](https://supabase.com/pricing) lists two active projects, a 500 MB database, 1 GB file storage, 5 GB egress, 5 GB cached egress and 50,000 monthly active users. Projects can pause after one week of inactivity. Resume through the project dashboard, check health, reconcile stock and test checkout before reopening.
- [MSG91 Widget pricing](https://msg91.com/in/pricing/otpwidget) varies by channel and volume. Check [default setup eligibility](https://msg91.com/help/sendotp/how-to-integrate-the-new-login-with-otp-widget/msg91-otp-widget-subscription-) and [WhatsApp template restrictions](https://msg91.com/en/help/whatsapp/whatsapp-otp). A dedicated number can incur a [monthly platform fee](https://msg91.com/help/all-service-deductions-). Do not activate one or purchase credits without approval. Check the live per-send rate including tax, cap the account wallet where supported and set the daily limit. Count retry attempts separately.
- Planning example using a measured cold mobile home transfer of about 484 KB, local fixture thumbnails of 18–27 KB each and six items. At 100 cold visits per day this is about 1.45 GB/month in client transfers. That excludes additional browsing. The live 960 px owner photos may be considerably larger. At six 90 KB photos × 100 visits × 30 days, uncached image transfer alone is about 1.62 GB from Storage. A browse page uses one catalogue RPC plus a session lookup for signed-in users. Ten dynamic requests per visit would mean roughly 1,000 Worker requests per day. With 20 new logins and five retries per day, plan for about 750 OTP attempts/month, priced per actual channel. These are estimates.
- Review database size, file storage, egress by type, active users, Worker requests and CPU, failed sends and wallet balance each week. Investigate at 70% of a free quota. Reduce image sizes and polling first. Pause ordering before reliability suffers. Approve any upgrade separately. Domain registration and OTP usage are the intended launch expenses.

## Telugu review before launch

Have a Karimnagar speaker verify local species names and spelling, especially Rohu, Catla and ప్రాంతీయ names such as బొచ్చ. Validate them against the actual fish and photo. Review pack units, gross versus net phrasing, head/tail/skin options, prep fees, address labels, dates, cancellation and refund text, errors and support. Check glyph shaping and line wraps on Android in both languages. Confirm English and Telugu prices, tax, receipts and slot times match. Replace all example copy and record approval.
