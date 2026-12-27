# Owner handbook

## Before opening

- Sign in privately at /admin/login. Use the authenticator code on your own device. Never share the account with a driver. Use More → Audit to revoke sessions and More to sign out.
- In Settings enter the shop name, phone number, address, hours, identifiers only when applicable, support arrangements, privacy, cancellations, missing-item and refund policies. Upload a logo and optional cover. Preview the content in light and dark mode. Choose cash and/or UPI at handover. Tax is zero until an applicable rate is supplied. Use integer basis points, where 100 means 1%. Review the calculation with the shop's adviser.
- In Delivery, enter one unambiguous locality and six-digit PIN per zone. Use priorities, days, start times in 24-hour IST, local cutoff, lead minutes, per-slot capacity, blackouts, fees, minimum and free threshold. Zero free threshold makes all orders free for delivery. Create just one pickup rule. Test each pair. Enable a radius only after setting verified shop coordinates. A flagged pin can be removed for a confirmed manual address. A pin never supplies a house number.
- Categories come first. Add a fish, enter a description, aliases, SKU, weight basis, raw consumption per pack, prep options and fees, and upload owned images. Choose the crop position before selecting a photo. Use distinct SKUs for each option. Duplicate, edit, review and publish. Make no substantial changes to the meaning of an existing SKU. Retire it and create another. Reordering uses the display order. JSON exports can be edited and reimported with the IDs preserved. Check row feedback before confirming. Never bulk replace live products without a backup.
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

| Relations in market                                       | Purpose                                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| settings, owners, customers, sessions, challenges, limits | Single shop, owner authorization, phone identities, hashed session and challenge bindings, spend limits |
| categories, products, variants, photos, redirects         | Published catalogue, pack rules and preserved links                                                     |
| addresses, zones, slots                                   | Address ownership, availability rules and capacity                                                      |
| carts, merges, favourites                                 | Customer selections and replay-safe guest merges                                                        |
| batches, ledger, allocations                              | Received, reserved, consumed and discarded raw units with batch history                                 |
| orders, order_items, events                               | Immutable price, address and cut details, transitions and customer-visible reasons                      |
| coupons, redemptions, payments, refunds                   | Usage limits, collections and refunds                                                                   |
| reviews, tickets, audit                                   | Verified purchases, support requests and redacted owner actions                                         |

The Worker calls the restricted public RPCs through server-only credentials. Anonymous pages read one batched catalogue. Private requests use hashed cookie lookups. The order function locks the customer, zone, coupon and affected inventory in a consistent sequence and writes all records in one transaction. Allocation uses earliest eligible sell-by first. Catalogue and account content is dynamic. Application responses use no-store to avoid stale stock and private content leakage. No synthetic keep-alive job runs.

## Recovery

Use the Amplify backend recovery tools for the affected branch. Verify inventory, orders, payments and image counts in isolation before reopening. The embedded backup and restore scripts use a separate local migration ledger. Do not run them against Amplify.

For a compromised owner account, deactivate the matching market.owners row and increment its epoch to revoke sessions. Rotate the password and authenticator secret before restoring access.

## Content review before launch

Confirm that each species matches the name and photograph shown. Review pack units, gross and net weights, preparation fees, cancellation and refund terms, addresses, taxes, receipts and delivery times. Check the storefront and owner dashboard in both themes on a phone. Replace all example copy and record approval.
