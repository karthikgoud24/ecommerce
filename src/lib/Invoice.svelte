<script lang="ts">
  import { money, weight, label, time, formatAddress, type Bill, type Order } from './model'
  interface Props {
    bill: Bill
    te?: boolean
    order?: Order | undefined
  }

  const { bill, te = false, order = undefined }: Props = $props()
  const t = (a: string, b: string) => (te ? b : a)
</script>

<section class="panel stack">
  {#if order}<h2>{bill.shop} · {order.ref}</h2>
    <p>{bill.contact || ''} {bill.location || ''} {bill.gst || ''}</p>{/if}
  <p>
    {bill.name} · {bill.phone}<br />{bill.pickup
      ? t('Shop pickup', 'దుకాణంలో తీసుకోండి')
      : formatAddress(bill.address)} <br />{time(bill.slot, te)} · {label(bill.payment, te)}
  </p>
  {#each bill.items as v}<div class="between">
      <div>
        <strong>{t(v.name, v.te)} × {v.qty}</strong><br />{weight(v, te)} · {label(v.basis, te)} · {label(
          v.cut,
          te,
        )}
        {v.details}<br /><small>{money(v.price)} + {money(v.fee)} {t('per pack', 'ఒక్కో ప్యాక్')}</small>
      </div>
      <strong>{money(v.qty * (v.price + v.fee))}</strong>
    </div>{/each}
  <hr />
  {#each [[t('Items', 'వస్తువులు'), bill.subtotal], [t('Preparation', 'తయారీ'), bill.prep], [t('Discount', 'తగ్గింపు'), -bill.discount], [t('Delivery', 'డెలివరీ'), bill.delivery], [t('Tax', 'పన్ను'), bill.tax], [t('Total', 'మొత్తం'), bill.total]] as pair}
    <div class="between">
      {pair[0]}<b>{Number(pair[1]) < 0 ? '−' : ''}{money(Math.abs(Number(pair[1])))}</b>
    </div>{/each}
  {#if order}<p>
      {t('Paid', 'చెల్లించారు')}
      {money(order.paid)} · {t('Refunded', 'తిరిగి చెల్లించారు')}
      {money(order.refunded)}
    </p>
    <strong>
      {t('Balance due', 'చెల్లించాల్సినది')}
      {money(['cancelled', 'failed', 'rejected'].includes(order.status) ? 0 : order.total - order.paid)}
    </strong>
    {#each [...order.payments, ...order.refunds] as item}<small>
        {time(item.created, te)} · {label(item.method, te)} · {item.reference} · {money(item.amount)}
      </small>{/each}{/if}
</section>
