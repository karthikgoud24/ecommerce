<script lang="ts">
  import { money, weight, label, time, formatAddress, type Bill, type Order } from './model'
  interface Props {
    bill: Bill
    order?: Order | undefined
  }

  const { bill, order = undefined }: Props = $props()
</script>

<section class="panel stack">
  {#if order}<h2>{bill.shop} · {order.ref}</h2>
    <p>Order receipt · {order.payment_state || label(order.status)} {order.capture_id || ''}</p>
    <p>{bill.contact || ''} {bill.location || ''} {bill.gst || ''}</p>{/if}
  <p>
    {bill.name} · {bill.phone}<br />{bill.pickup ? 'Shop pickup' : formatAddress(bill.address)}
    <br />{time(bill.slot)} · {label(bill.payment)}
  </p>
  {#each bill.items as v}<div class="between">
      <div>
        <strong>{v.name} × {v.qty}</strong><br />{weight(v)} · {label(v.basis)} · {label(v.cut)}
        {v.details}<br /><small>{money(v.price)} + {money(v.fee)} per pack</small>
      </div>
      <strong>{money(v.qty * (v.price + v.fee))}</strong>
    </div>{/each}
  <hr />
  {#each [['Items', bill.subtotal], ['Preparation', bill.prep], ['Discount', -bill.discount], ['Delivery', bill.delivery], ['Tax', bill.tax], ['Total', bill.total]] as pair}
    <div class="between">
      {pair[0]}<b>{Number(pair[1]) < 0 ? '−' : ''}{money(Math.abs(Number(pair[1])))}</b>
    </div>{/each}
  {#if order}<p>
      Paid
      {money(order.paid)} · Refunded
      {money(order.refunded)}
    </p>
    <strong>
      Balance due
      {money(['cancelled', 'failed', 'rejected'].includes(order.status) ? 0 : order.total - order.paid)}
    </strong>
    {#each [...order.payments, ...order.refunds] as item}<small>
        {time(item.created)} · {label(item.method)} · {item.reference} · {money(item.amount)}
      </small>{/each}{/if}
</section>
