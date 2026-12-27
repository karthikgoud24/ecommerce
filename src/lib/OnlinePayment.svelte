<script lang="ts">
  import { goto } from '$app/navigation'
  import { onMount } from 'svelte'
  import { api, money, time, type Order } from './model'
  const { order, refresh }: { order: Order; refresh: () => Promise<void> } = $props()
  type Result = { razorpay_signature: string; razorpay_order_id: string; razorpay_payment_id: string }
  type Checkout = new (options: Record<string, unknown>) => {
    open: () => void
    on: (type: string, fn: () => void) => void
  }
  let busy = $state(false),
    message = $state(''),
    checking = $state(false)
  const eligible = $derived(
    order.status === 'placed' && !order.paid && order.payment_state !== 'authorized',
  )
  async function script() {
    const win = window as Window & { Razorpay?: Checkout }
    if (!win.Razorpay)
      await new Promise<void>((resolve, reject) => {
        const s = document.createElement('script')
        s.src = 'https://checkout.razorpay.com/v1/checkout.js'
        s.onload = () => resolve()
        s.onerror = () => reject(Error('Unavailable'))
        document.head.appendChild(s)
      })
    if (!win.Razorpay) throw Error('Unavailable')
    return win.Razorpay
  }
  async function check(result?: Result) {
    if (checking) return
    checking = true
    message = 'Checking payment with Razorpay…'
    try {
      const state = await api<{ paid: number; status: string }>(
        result ? 'payments/verify' : 'payments/status',
        { ref: order.ref, ...result },
      )
      await refresh()
      message = state.paid
        ? 'Payment verified.'
        : 'No capture confirmed yet. If debited, check again before retrying.'
    } catch {
      message = 'Verification unavailable. Check your order again before making another payment.'
    } finally {
      checking = false
      busy = false
    }
  }
  async function pay() {
    if (busy || checking || !eligible) return
    busy = true
    message = 'Opening secure checkout…'
    try {
      const Checkout = await script()
      const options = await api<{ refresh?: boolean }>('payments/create-order', { ref: order.ref })
      if (options.refresh) {
        await refresh()
        busy = false
        message = 'Payment status updated.'
        return
      }
      const checkout = new Checkout({
        ...options,
        name: order.snapshot.shop,
        description: order.ref,
        prefill: { name: order.snapshot.name, contact: '+91' + order.snapshot.phone },
        handler: (result: Result) => void check(result),
        modal: {
          ondismiss: () => {
            busy = false
            message = 'Checkout closed. Check payment status before retrying.'
            void refresh().catch(() => {})
          },
        },
      })
      checkout.on('payment.failed', () => {
        message = 'Payment failed. You can retry before the stock hold ends.'
      })
      checkout.open()
    } catch {
      busy = false
      message = 'Checkout unavailable. Check the payment status and try again.'
      await refresh().catch(() => {})
    }
  }
  onMount(() => {
    const params = new URLSearchParams(location.search)
    if (params.get('pay') === '1') {
      void goto(location.pathname, { shallow: true, replace: true })
      if (eligible) void pay()
    } else if (order.gateway_id && !order.paid) void check()
  })
</script>

<section class="panel stack">
  <h2>Online payment</h2>
  <strong>{order.payment_state} · {money(order.total)}</strong>
  {#if order.payment_state === 'refund required'}<p>
      Your payment was received for a closed order. Contact the shop for a refund. Do not pay again.
    </p>{/if}
  {#if order.status === 'placed' && !order.paid && order.hold_until}<p>
      Stock held until {time(order.hold_until)}. Preparation starts only after payment is verified.
    </p>{/if}
  <p role="status">{message}</p>
  <div class="row noprint">
    {#if eligible}<button class="btn" disabled={busy || checking} onclick={pay}>
        {order.gateway_id ? 'Retry payment' : 'Pay online'} · {money(order.total)}
      </button>{/if}
    {#if order.gateway_id}<button class="outline" disabled={busy || checking} onclick={() => check()}>
        Check payment
      </button>{/if}
  </div>
</section>
