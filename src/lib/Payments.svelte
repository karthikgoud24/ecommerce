<script lang="ts">
  import { onMount } from 'svelte'
  import { SvelteDate } from 'svelte/reactivity'
  import { api, day, time, csv, money, label, type Order } from './model'
  import { download } from './admin'
  import { explain } from './errors'
  type Entry = { kind: string; provider_id: string; created: string }
  type Row = Order & {
    name: string
    phone: string
    method: string
    logs: Entry[] | null
    ledger: Entry[] | null
    returns: { state: string; reason: string; amount: number; provider_id: string }[] | null
  }
  let rows = $state<Row[]>([]),
    query = $state(''),
    from = $state(''),
    until = $state(''),
    method = $state(''),
    filterState = $state(''),
    period = $state('Day'),
    busy = $state(false),
    notice = $state('')
  const status = (r: Row) =>
    r.payment_state ||
    (r.refunded
      ? r.refunded === r.paid
        ? 'refunded'
        : 'partially refunded'
      : r.paid === r.total
        ? 'paid'
        : ['cancelled', 'failed', 'rejected'].includes(r.status)
          ? r.status
          : 'pending')
  const channel = (r: Row) => r.gateway_method || r.method
  const matches = $derived(
    rows.filter((r) => {
      const date = day(new Date(r.created))
      return (
        (!from || date >= from) &&
        (!until || date <= until) &&
        (!method || method === channel(r)) &&
        (!filterState || status(r) === filterState) &&
        [
          r.ref,
          r.name,
          r.phone,
          r.capture_id,
          r.gateway_id,
          ...(r.returns || []).map((v) => v.provider_id),
        ]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      )
    }),
  )
  const total = (list: Row[]) => list.reduce((sum, r) => sum + r.paid, 0)
  const refunds = $derived(matches.reduce((sum, r) => sum + r.refunded, 0))
  const paid = $derived(matches.filter((r) => r.paid > 0 && r.total === r.paid).length)
  const groups = $derived.by(() => {
    const buckets: Record<string, number> = {}
    for (const r of matches) {
      const date = day(new Date(r.created))
      const monday = new SvelteDate(date + 'T00:00:00Z')
      monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
      const k =
        period === 'Month'
          ? date.slice(0, 7)
          : period === 'Week'
            ? day(monday)
            : period === 'Method'
              ? channel(r)
              : date
      buckets[k] = (buckets[k] || 0) + r.paid - r.refunded
    }
    return Object.entries(buckets)
  })
  async function load() {
    const all: Row[] = []
    for (;;) {
      const page = await api<Row[]>('payments/history', { offset: all.length }, true)
      all.push(...page)
      if (page.length < 200) break
    }
    rows = all
  }
  async function run(action?: () => Promise<void>) {
    if (busy) return
    busy = true
    notice = ''
    try {
      if (action) await action()
      await load()
    } catch (e) {
      notice = explain(e) + ' Check the gateway before repeating any refund.'
    } finally {
      busy = false
    }
  }
  onMount(() => {
    query = new URLSearchParams(location.search).get('ref') || ''
    void run()
  })
  function refund(r: Row, form: HTMLFormElement) {
    const data = new FormData(form)
    const amount = Number(data.get('amount')),
      reason = String(data.get('reason')).trim()
    if (!confirm('Send ' + money(amount) + ' back to the original payment for ' + r.ref + '? ' + reason))
      return
    void run(async () => {
      await api('payments/refund', { key: crypto.randomUUID(), ref: r.ref, amount, reason }, true)
      notice = 'Refund request recorded. Check the gateway status below.'
    })
  }
  function exportRows() {
    download(
      'transactions-' + day() + '.csv',
      csv([
        [
          'Order',
          'Created',
          'Name',
          'Order status',
          'Payment status',
          'Method',
          'Gross paise',
          'Refunded paise',
          'Order ID',
          'Payment ID',
          'Refund IDs',
        ],
        ...matches.map((r) => [
          r.ref,
          r.created,
          r.name,
          r.status,
          status(r),
          channel(r),
          r.paid,
          r.refunded,
          r.gateway_id,
          r.capture_id,
          r.returns?.map((t) => t.provider_id).join(' '),
        ]),
      ]),
    )
  }
</script>

<section class="stack">
  <div class="panel stack">
    <label>
      Search transactions<input
        type="search"
        placeholder="Order, customer or gateway ID"
        bind:value={query}
      />
    </label>
    <div class="choices">
      <label>From<input type="date" bind:value={from} /></label>
      <label>Through<input type="date" bind:value={until} /></label>
      <label>
        Method<select bind:value={method}>
          <option value="">All methods</option>{#each [...new Set(rows.map(channel))] as k}<option
              value={k}
            >
              {label(k)}
            </option>{/each}
        </select>
      </label>
      <label>
        Payment status<select bind:value={filterState}>
          <option value="">All statuses</option>{#each [...new Set(rows.map(status))] as k}<option
              value={k}
            >
              {k}
            </option>{/each}
        </select>
      </label>
    </div>
    <div class="row">
      <button disabled={busy} onclick={() => run()}>Refresh payments</button><button
        disabled={busy || !matches.length}
        onclick={exportRows}
      >
        Export CSV
      </button>
    </div>
    <p role="status">{busy ? 'Updating payments…' : notice}</p>
  </div>
  <div class="panel stack">
    <h2>Net receipts · {money(total(matches) - refunds)}</h2>
    <p>
      Collected {money(total(matches))} · Online {money(
        total(matches.filter((r) => r.method === 'razorpay')),
      )} · Cash {money(total(matches.filter((r) => r.method === 'cash')))} · UPI at handover {money(
        total(matches.filter((r) => r.method === 'upi')),
      )}
    </p>
    <p>
      {paid} paid of {matches.length} orders ({matches.length
        ? Math.round((paid * 100) / matches.length)
        : 0}%) · {matches.filter((r) => ['pending', 'processing', 'authorized'].includes(status(r)))
        .length} pending · {matches.filter((r) => status(r) === 'failed').length} failed · {matches.filter(
        (r) => r.refunded,
      ).length} refunded ({money(refunds)})
    </p>
    <label>
      Net receipts by order date (IST) or method<select bind:value={period}>
        {#each ['Day', 'Week', 'Month', 'Method'] as k}<option>{k}</option>{/each}
      </select>
    </label>
    {#each groups as [key, value]}<div class="between">
        <span>{key}</span><b>{money(value)}</b>
      </div>{/each}
  </div>
  {#each matches as r (r.ref)}
    <details class="panel">
      <summary>{r.ref} · {r.name} · {status(r)} · {money(r.total)}</summary>
      <div class="stack">
        <p>{time(r.created)} · {r.phone} · {label(r.status)} · {label(channel(r))}</p>
        <p>Collected {money(r.paid)} · Refunded {money(r.refunded)}</p>
        {#if r.method === 'razorpay'}
          <p>
            {r.gateway_id || 'Checkout not opened'} · {r.capture_id || 'No capture'}
            {r.payment_error || ''}
          </p>
          {#if r.gateway_id}<button
              disabled={busy}
              onclick={() =>
                run(async () => {
                  await api('payments/reconcile', { ref: r.ref }, true)
                })}
            >
              Reconcile with Razorpay
            </button>{/if}
          {#each r.returns || [] as item}<p>
              {item.state} · {money(item.amount)} · {item.reason} · {item.provider_id ||
                'Awaiting reference'}
            </p>{/each}
          {#if r.paid > r.refunded && !r.returns?.some( (t) => ['pending', 'initiated'].includes(t.state) )}
            <form
              class="stack"
              onsubmit={(e) => {
                e.preventDefault()
                refund(r, e.currentTarget)
              }}
            >
              <label>
                Refund amount in paise<input
                  type="number"
                  name="amount"
                  min="1"
                  max={r.paid - r.refunded}
                  required
                />
              </label>
              <label>Reason<input name="reason" minlength="3" maxlength="180" required /></label>
              <button disabled={busy}>Review refund</button>
            </form>
          {/if}
        {:else}<a href="/admin/orders">Record handover payments in Orders</a>{/if}
        <h3>Payment activity</h3>
        {#each [...(r.logs || []), ...(r.ledger || [])] as l}<small>
            {time(l.created)} · {l.kind} · {l.provider_id || ''}
          </small>{/each}
      </div>
    </details>
  {:else}{#if !busy}<p>No matching transactions.</p>{/if}{/each}
</section>
