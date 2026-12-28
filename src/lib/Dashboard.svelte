<script lang="ts">
  import ThemeToggle from './ThemeToggle.svelte'
  import Payments from './Payments.svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { onMount, untrack } from 'svelte'
  import {
    Sun,
    ClipboardList,
    Fish,
    Boxes,
    Menu,
    ChevronRight,
    RefreshCw,
    Tags,
    Users,
    Truck,
    Ticket,
    ChartColumn,
    Settings,
    History,
    LogOut,
  } from '@lucide/svelte'
  import {
    day,
    api,
    money,
    time,
    weight,
    label,
    csv,
    formatAddress,
    type Dashboard,
    type Product,
    type Batch,
    type Order,
  } from './model'
  import {
    tabs,
    pack,
    fish,
    zone,
    coupon,
    category,
    productText,
    settingsText,
    list,
    actions,
    download,
    reports,
    photo,
  } from './admin'
  import Invoice from './Invoice.svelte'
  const {
    initial,
    tab,
    configured,
    origin,
    local,
  }: { initial: Dashboard; tab: string; configured: boolean; origin: string; local: boolean } = $props()
  let db = $state(untrack(() => initial))
  let modal: HTMLDialogElement,
    mode = $state(''),
    busy = $state(false),
    error = $state(''),
    note = $state(''),
    updated = $state(''),
    sound = $state(false),
    context: AudioContext | undefined
  let query = $state(''),
    status = $state(''),
    payment = $state(''),
    area = $state(''),
    slot = $state(''),
    offset = $state(0),
    start = $state(day()),
    end = $state(day()),
    ref = $state(''),
    packing = $state(false)
  let product = $state(fish()),
    z = $state(zone()),
    promo = $state(coupon()),
    cat = $state(category())
  let settings = $state(untrack(() => ({ ...initial.shop, payments: [...initial.shop.payments] })))
  let preview = $state(false),
    checked = $state<string[]>([])
  let batch = $state({
    product: '',
    supplier: '',
    sell_by: '',
    qty: 0,
    received: '',
    cost: null as number | null,
    notes: '',
  })
  let counted = $state(0),
    reason = $state(''),
    batchId = $state(''),
    response = $state(''),
    driver = $state(''),
    internal = $state(''),
    method = $state('cash'),
    amount = $state(0),
    reference = $state(''),
    actionId = $state(''),
    focus = $state(50)
  let testArea = $state(''),
    testPin = $state(''),
    imports = $state<Product[]>([]),
    rowErrors = $state<string[]>([])
  const name = (id: string) => db.products.find((p) => p.id === id)?.name || id
  const date = (v: string | undefined) =>
    v ? new Date(+new Date(v) + 19800000).toISOString().slice(0, 16) : ''
  const iso = (v: string) => (v ? new Date(v + ':00+05:30').toISOString() : '')
  const nextDay = (s: string, n: number) =>
    new Date(+new Date(s) + 86400000 * n).toISOString().slice(0, 10)
  const filter = (text: string) => text.toLowerCase().includes(query.toLowerCase())
  const sales = $derived(reports(db, start, end))
  const comparison = $derived(
    start && end
      ? reports(
          db,
          nextDay(start, -1 - Math.round((+new Date(end) - +new Date(start)) / 86400000)),
          nextDay(start, -1),
        )
      : null,
  )
  const selected = $derived(db.orders.find((x) => x.ref === ref))
  const filtered = $derived(
    db.orders.filter(
      (o) =>
        filter([o.ref, o.snapshot.name, o.snapshot.phone, o.customer].join(' ')) &&
        (!status || o.status === status) &&
        (!area || o.snapshot.zone === area) &&
        (!payment || (payment === 'paid') === (o.paid === o.total)) &&
        (!slot || o.starts === slot),
    ),
  )
  const metrics = () => [
    ...Object.entries(sales.metrics),
    ['Waste (raw units)', sales.waste],
    ['Cancelled or failed', sales.cancelled],
  ]
  function open(kind: string) {
    mode = kind
    error = ''
    note = ''
    preview = false
    modal.showModal()
  }
  function close() {
    modal.close()
    mode = ''
    error = ''
  }
  async function fetchData() {
    const data = await api<Dashboard>(
      'dashboard',
      { offset, report: ['today', 'reports'].includes(tab) },
      true,
    )
    if (sound && context && data.orders[0] && data.orders[0].ref !== db.orders[0]?.ref) {
      const tone = context.createOscillator()
      tone.connect(context.destination)
      tone.start()
      tone.stop(context.currentTime + 0.14)
    }
    db = data
    if (tab === 'settings') settings = structuredClone(data.shop)
    updated = time(new Date().toISOString())
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    busy = true
    error = ''
    note = ''
    try {
      await fn()
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      error =
        msg === 'DENIED' || msg === 'FRESH'
          ? 'Please sign in again to verify owner access.'
          : msg === 'INPUT'
            ? 'Check all required fields, dates, limits and shop setup.'
            : msg === 'UNAVAILABLE'
              ? 'Could not verify this change. Refresh before retrying. Check for duplicate records.'
              : msg || 'Please try again.'
    } finally {
      busy = false
    }
  }
  function save(op: string, p: unknown, keep = false) {
    return run(async () => {
      await api(op, p, true)
      await fetchData()
      if (!keep) close()
      note = 'Saved'
      checked = []
      actionId = crypto.randomUUID()
    })
  }
  function change(o: Order, status: string) {
    const reason = ['failed', 'rejected', 'cancelled'].includes(status)
      ? prompt('Reason for ' + status)
      : ['refund', 'payment'].includes(status)
        ? reference
        : ''
    if (reason === null || !confirm('Record ' + label(status) + ' for ' + o.ref + '?')) return
    return save(
      'transition',
      {
        key: actionId,
        ref: o.ref,
        status,
        reason,
        ...(['refund', 'payment'].includes(status) ? { method, amount } : {}),
      },
      true,
    )
  }
  function order(o: Order) {
    ref = o.ref
    amount = o.total - o.paid
    driver = o.driver || ''
    internal = o.internal || ''
    reference = ''
    actionId = crypto.randomUUID()
    packing = false
    open('order')
  }
  function edit(p = fish(), duplicate = false) {
    product = JSON.parse(JSON.stringify(p))
    if (duplicate) {
      product.id = ''
      product.slug += '-copy'
      product.state = 'draft'
      for (const v of product.packs) {
        v.id = ''
        v.sku += '-copy'
      }
    }
    open('product')
  }
  function receive() {
    batch = {
      product: db.products[0]?.id || '',
      supplier: '',
      qty: 0,
      received: date(new Date().toISOString()),
      sell_by: '',
      cost: null,
      notes: '',
    }
    open('batch')
  }
  function reconcile(b: Batch) {
    batchId = b.id
    counted = b.available
    reason = ''
    open('adjust')
  }
  async function upload(input: HTMLInputElement, key = '') {
    const file = input.files?.[0]
    if (!file) return
    await run(async () => {
      const src = await photo(file, focus)
      if (key === 'hero' || key === 'logo') settings[key] = src
      else product.photos.push({ src, alt: product.name })
    })
    input.value = ''
  }
  function publish() {
    if (!product.categories.length) {
      error = 'Select at least one category to save this product.'
      return
    }
    if (product.state === 'published' && !product.photos.length) {
      error = 'Upload a photo to publish this product, or save it as a draft.'
      return
    }
    return save('product', {
      ...product,
      photoCredits: product.photoCredits?.filter((credit) =>
        product.photos.some((photo) => photo.src === credit.src),
      ),
      id: product.id || undefined,
      packs: product.packs.map((v) => ({ ...v, id: v.id || undefined, yield_g: v.yield_g || null })),
    })
  }
  function exportOrders() {
    download(
      'orders.csv',
      csv([
        ['Reference', 'IST', 'Status', 'Total paise', 'Paid', 'Refunded', 'Delivery'],
        ...filtered.map((o) => [
          o.ref,
          time(o.created),
          o.status,
          o.total,
          o.paid,
          o.refunded,
          o.snapshot.delivery,
        ]),
      ]),
    )
  }
  function logout() {
    return run(async () => {
      await api('logout', {}, true)
      location.replace('/admin/login')
    })
  }
  function print() {
    window.print()
  }
  async function loadFile(el: HTMLInputElement) {
    await run(async () => {
      const f = el.files?.[0]
      if (!f || f.size > 340000) throw Error('Use a JSON file below 340 KB')
      const rows = JSON.parse(await f.text())
      if (!Array.isArray(rows) || rows.length > 80) throw Error('Use up to 80 products per file')
      imports = rows
      rowErrors = []
      const skus = new SvelteSet<string>(),
        slugs = new SvelteSet<string>()
      for (const [i, p] of imports.entries()) {
        if (
          !p.name ||
          !p.description ||
          !p.slug ||
          slugs.has(p.slug) ||
          !p.packs?.length ||
          !p.categories?.length ||
          p.packs.some((v) => !v.sku || skus.has(v.sku) || v.raw <= 0 || v.price <= 0 || v.weight <= 0)
        )
          rowErrors.push('Row ' + (i + 1) + ' — missing, duplicate or invalid product / SKU')
        slugs.add(p.slug)
        p.packs?.forEach((v) => skus.add(v.sku))
      }
      open('import')
    })
  }
  onMount(() => {
    updated = time(new Date().toISOString())
    const timer = setInterval(() => {
      if (!document.hidden && !mode && !busy && ['today', 'orders'].includes(tab)) void run(fetchData)
    }, 30000)
    return () => clearInterval(timer)
  })
</script>

<div class="admin" data-sveltekit-reload>
  <aside>
    <a class="brand" href="/admin"><img src="/fish.svg" alt="" width="48" />{db.shop.name}</a>
    {#each tabs as s, i}
      {const Icon = $derived(
        [
          Sun,
          ClipboardList,
          Fish,
          Boxes,
          Menu,
          Tags,
          Users,
          Truck,
          Ticket,
          ChartColumn,
          Settings,
          History,
          ClipboardList,
        ][i],
      )}
      <a
        class={{ selected: tab === s, secondary: s === 'more' && tabs.slice(5).includes(tab) }}
        aria-current={tab === s ? 'page' : undefined}
        href={'/admin/' + s}
      >
        {#if Icon}<Icon size={19} />{/if}{s}
      </a>{/each}
    <button class="desktopLogout" onclick={logout}><LogOut size={19} />Sign out</button>
  </aside>
  <main inert={!updated}>
    <div class="between noprint pageHeading">
      <h1>{tab}</h1>
      <div class="dashboardTools">
        <button
          aria-label="Refresh dashboard"
          title={updated || 'Refresh'}
          disabled={busy}
          onclick={() => {
            if (
              tab === 'settings' &&
              JSON.stringify(settings) !== JSON.stringify(db.shop) &&
              !confirm('Discard unsaved settings and refresh?')
            )
              return
            run(fetchData)
          }}
        >
          <RefreshCw size={17} />
          <span>{updated?.split(', ').at(-1) || 'Refresh'}</span>
        </button><ThemeToggle />
      </div>
    </div>
    {#if !mode}{@render message()}{/if}
    {#if tab === 'today' || tab === 'reports'}
      <div class="row shopActions">
        <span class="shopState">{db.shop.enabled ? 'Open' : 'Paused'}</span>
        <button
          class="btn"
          disabled={busy}
          onclick={() => {
            if (confirm('Change ordering availability?'))
              save('settings', { ...db.shop, enabled: !db.shop.enabled })
          }}
        >
          {db.shop.enabled ? 'Pause shop' : 'Open shop'}
        </button><a href="/admin/settings">Setup</a><button class="outline" onclick={receive}>
          Receive batch
        </button>
      </div>
      {#if tab === 'today'}
        <h2>Needs attention</h2>
        {#each db.orders.filter((o) => o.status === 'placed') as o}{@render row(o)}{:else}<p>
            No new orders
          </p>{/each}
        <div class="panel">
          <h3>Upcoming orders</h3>
          {#each db.orders
            .filter((o) => actions(o).length && o.status !== 'placed')
            .sort((a, b) => a.starts.localeCompare(b.starts)) as o}{@render row(o)}{:else}<p>
              No active preparation
            </p>{/each}
        </div>
        {#each db.products.filter((p) => p.stock <= db.shop.threshold || p.sold) as p}<a
            class="notice between"
            href="/admin/stock"
          >
            {p.name} · {p.stock} left {p.sold ? ' · Sold out' : ''}
          </a>{/each}
        {#each db.batches.filter((b) => b.available && +new Date(b.sell_by) < Date.now() + 86400000) as b}<p
            class="warn"
          >
            {name(b.product)} · Sell by {time(b.sell_by)} · {b.available} remaining
          </p>{/each}
      {/if}
      <h2>Business summary</h2>
      <div class="fields dateFields">
        <label>From<input type="date" bind:value={start} /></label><label>
          Through<input type="date" bind:value={end} />
        </label>
      </div>
      {#if !start || !end || start > end}<p class="warn">Choose a valid date range.</p>{/if}
      <p class="muted">Each total includes a comparison with the previous period. All dates use IST.</p>
      <div class="metrics">
        {#each Object.entries(sales.metrics) as [k, n]}<div class="panel">
            {k}
            <strong>{money(n)}</strong>
            <small>{money(comparison?.metrics[k as keyof typeof sales.metrics] || 0)} previous</small>
          </div>{/each}
      </div>
      <p>
        {sales.cancelled} cancelled, rejected or failed · {sales.waste} wasted raw units {sales.missing
          ? ' · Some purchase costs missing'
          : ''}
      </p>
      <h2>Daily sales</h2>
      <table>
        <thead><tr><th>Day</th><th>Booked</th><th>Share</th></tr></thead><tbody>
          {#each Object.entries(sales.dates) as [s, n]}<tr>
              <td>{s}</td><td>{money(n)}</td><td>
                <progress max={Math.max(1, sales.metrics.Booked)} value={n}></progress>
              </td>
            </tr>{:else}<tr><td colspan="3">No daily sales for these dates.</td></tr>{/each}
        </tbody>
      </table>
      <h2>Top SKUs</h2>
      {#each Object.entries(sales.sku).sort((a, b) => b[1] - a[1]) as [sku, n]}<p class="between">
          {sku}<strong>{money(n)}</strong>
        </p>{:else}<p>No sales in this period</p>{/each}
      {#if tab === 'reports'}<div class="row">
          <button
            class="btn"
            disabled={!updated}
            onclick={() =>
              download(
                'report.csv',
                csv([
                  ['Metric', 'Paise or units'],
                  ...metrics(),
                  ...Object.entries(sales.dates),
                  ...Object.entries(sales.sku),
                  ['Unpaid reference', 'Balance'],
                  ...sales.valid.filter((o) => o.total > o.paid).map((o) => [o.ref, o.total - o.paid]),
                ]),
              )}
          >
            Export report
          </button><button onclick={print}>Print</button>
        </div>{/if}
    {:else if tab === 'payments'}<Payments />
    {:else if tab === 'orders'}
      <div class="fields">
        <label>Search<input placeholder="Order, contact or customer" bind:value={query} /></label>
        <label>
          Status<select bind:value={status}>
            <option value="">All</option>{#each [...new Set(db.orders.map((o) => o.status))] as s}<option
                value={s}
              >
                {label(s)}
              </option>{/each}
          </select>
        </label>
        <label>
          Payment<select bind:value={payment}>
            <option value="">All</option><option value="paid">Paid</option><option value="due">
              Due
            </option>
          </select>
        </label>
        <label>
          Zone<select bind:value={area}>
            <option value="">All</option>{#each db.zones as a}<option>{a.name}</option>{/each}
          </select>
        </label>
        <label>
          Slot<select bind:value={slot}>
            <option value="">All</option>{#each [...new Set(db.orders.map((o) => o.starts))] as s}<option
                value={s}
              >
                {time(s)}
              </option>{/each}
          </select>
        </label>
      </div>
      <div class="row">
        <button
          onclick={() => {
            context ??= new AudioContext()
            context.resume()
            sound = !sound
          }}
        >
          Sound {sound ? 'on' : 'off'}
        </button><button onclick={exportOrders}>Export filtered CSV</button>
      </div>
      {#each filtered as o}{@render row(o)}{:else}<p>No matching orders.</p>{/each}
      <div class="row">
        {#if offset}<button
            onclick={() => {
              offset -= 200
              run(fetchData)
            }}
          >
            Previous
          </button>{/if}{#if db.orders.length === 200}<button
            onclick={() => {
              offset += 200
              run(fetchData)
            }}
          >
            Next 200
          </button>{/if}
      </div>
    {:else if tab === 'products'}
      <div class="row productActions">
        <button class="btn" onclick={() => edit()}>Add fish</button><a
          class="outline"
          href="/admin/categories"
        >
          Categories
        </a>
        <button class="outline" onclick={() => download('products.json', JSON.stringify(db.products))}>
          Export JSON
        </button>
        <label>
          Import JSON<input type="file" accept=".json" onchange={(e) => loadFile(e.currentTarget)} />
        </label>
      </div>
      <label>Search products<input bind:value={query} /></label>
      {#if checked.length}<div class="row">
          {#each ['published', 'draft', 'archived'] as state}<button
              onclick={() => {
                if (confirm('Set selected to ' + state + '?'))
                  save('import', {
                    products: db.products
                      .filter((p) => checked.includes(p.id))
                      .map((p) => ({ ...p, state })),
                  })
              }}
            >
              {state}
            </button>{/each}
        </div>{/if}
      {#each db.products.filter((p) => filter(p.name + p.aliases)) as p}
        <div class="panel productRow">
          <label>
            <input type="checkbox" bind:group={checked} value={p.id} /><img
              width="72"
              height="54"
              alt=""
              src={p.photos[0]?.src || '/fish.svg'}
            />{p.name}
          </label>
          <span class="productMeta">
            {p.state} · {money(p.packs[0].price)} · {p.stock.toLocaleString('en-IN')}
            {p.packs[0].basis === 'piece' ? 'pieces' : 'g'} available
          </span>
          <div class="row actions">
            <button onclick={() => edit(p)}>Edit</button><button onclick={() => edit(p, true)}>
              Duplicate
            </button>
            <button class="outline" onclick={() => save('product', { ...p, sold: !p.sold })}>
              {p.sold ? 'Restore' : 'Sold out'}
            </button>
          </div>
        </div>
      {:else}<p class="panel">No products found. Try a different name or add a fish.</p>
      {/each}
    {:else if tab === 'stock'}
      <button class="btn" onclick={receive}>Receive batch</button>
      <p>Enter grams or whole units consistently for each product.</p>
      {#each db.batches as b}<div class="panel stack">
          <div class="between">
            <h3>{name(b.product)}</h3>
            <small>{b.supplier} · {b.id.slice(0, 6)}</small>
          </div>
          <p>
            Sell by {time(b.sell_by)} · Received {time(b.received)} · {b.cost === null
              ? 'Cost unknown'
              : money(b.cost)}
          </p>
          <p>
            Received {b.qty} · Available {b.available} · Reserved {b.committed} · Consumed {b.consumed} · Waste
            {b.wasted}
          </p>
          {#if b.notes}<p>{b.notes}</p>{/if}
          <button class="outline" onclick={() => reconcile(b)}>Reconcile count</button>
          <details>
            <summary>Ledger</summary>{#each db.ledger.filter((l) => l.batch === b.id) as entry}<p>
                {time(entry.created)} · {entry.reason} · {entry.qty}
              </p>{/each}
          </details>
        </div>{/each}
    {:else if tab === 'more'}
      {#each tabs.slice(5) as item}<a class="panel between" href={'/admin/' + item}>
          {item}<ChevronRight />
        </a>{/each}
      <button class="outline" onclick={logout}>Sign out</button>
    {:else if tab === 'customers'}
      <label>Search by name or last four digits<input bind:value={query} /></label>
      {#each db.customers.filter((c) => filter(c.name + c.phone)) as c}
        <details class="panel">
          <summary>{c.name || 'Customer'} · ••••{c.phone}</summary>
          {#each db.orders.filter((o) => o.customer === c.id) as o}{@render row(o)}{/each}
          {#each db.tickets.filter((t) => t.customer === c.id) as item}
            <p>{item.kind} · {item.body}</p>
            {#if item.resolution}<p>{item.resolution}</p>{:else}<label>
                Resolution<input bind:value={response} />
              </label><button onclick={() => save('resolve', { id: item.id, resolution: response })}>
                Resolve
              </button>{/if}
          {/each}
        </details>{:else}<p class="panel">No matching customers.</p>{/each}
      <h2>Verified reviews</h2>
      {#if !db.products.some((p) => p.reviews.length)}<p>No reviews yet.</p>{/if}
      {#each db.products as p}{#each p.reviews as r}<p>
            {p.name} · {r.rating} / 5 · {r.body}
          </p>{/each}{/each}
    {:else if tab === 'delivery'}
      <button
        class="btn"
        onclick={() => {
          z = zone()
          open('zone')
        }}
      >
        Add zone or pickup
      </button>
      {#each db.zones as item}<div class="panel row zoneRow">
          <div class="grow">
            <strong>{item.name}{item.pin ? ' · ' + item.pin : ''}</strong><br /><small>
              {item.paused
                ? 'Paused'
                : item.slots[0]
                  ? 'Next slot · ' + time(item.slots[0])
                  : 'No open slots'}
            </small>
          </div>
          <button
            onclick={() => {
              z = JSON.parse(JSON.stringify(item))
              open('zone')
            }}
          >
            Edit
          </button>
          <button class="outline" onclick={() => save('zone', { ...item, paused: !item.paused })}>
            {item.paused ? 'Resume' : 'Pause'}
          </button>
        </div>{/each}
      <h2>Check delivery coverage</h2>
      <div class="fields">
        <label>Locality<input bind:value={testArea} /></label><label>
          PIN<input bind:value={testPin} />
        </label>
      </div>
      {#if testPin}{#each db.zones.filter((a) => !a.paused && !a.pickup && a.pin === testPin && a.name.toLowerCase() === testArea
                .trim()
                .toLowerCase()) as match}<p>
            {money(match.fee)} · {match.slots.length} open slots
          </p>{:else}<p>Not served</p>{/each}{/if}
    {:else if tab === 'categories'}
      <button
        class="btn"
        onclick={() => {
          cat = category()
          open('category')
        }}
      >
        Add category
      </button>
      {#each db.categories as item}<button
          class="panel between"
          onclick={() => {
            cat = { ...item }
            open('category')
          }}
        >
          {item.name}<ChevronRight size={18} />
        </button>{/each}
    {:else if tab === 'promotions'}
      <button
        class="btn"
        onclick={() => {
          promo = coupon()
          open('coupon')
        }}
      >
        New coupon
      </button>
      {#each db.coupons as item}<button
          class="panel between"
          onclick={() => {
            promo = { ...item }
            open('coupon')
          }}
        >
          {item.code} · {item.state}<ChevronRight size={18} />
        </button>{/each}
    {:else if tab === 'audit'}
      {#each db.audit as entry}<div class="auditLine">
          <small>{time(entry.created)}</small><b>{entry.action}</b><span>{entry.object || ''}</span>
        </div>{:else}<p>No recent activity.</p>{/each}
      <button
        onclick={() => {
          if (confirm('Revoke every owner session?'))
            run(async () => {
              await api('revoke', {}, true)
              location.replace('/admin/login')
            })
        }}
      >
        Revoke owner sessions
      </button>
    {:else if tab === 'settings'}
      <form
        class="stack"
        onsubmit={(e) => {
          e.preventDefault()
          save('settings', settings)
        }}
      >
        <div class="panel">
          <h2>Launch checks</h2>
          <p>
            {origin || 'Local origin'} · {configured
              ? local
                ? 'Local OTP only'
                : 'OTP configured'
              : 'Messaging setup required'}
          </p>
          <p>
            {db.products.filter((p) => p.state === 'published' && p.stock && !p.sold).length} stocked products
            · {db.zones.filter((a) => a.slots.length).length} active zones
          </p>
          <p>
            Verify business details, policies, prices, stock, hours, pickup, fees, tax, payments and
            approved messaging before opening.
          </p>
        </div>
        <div class="fields settingsFields">
          {#each Object.entries(settingsText) as [title, k]}<label>
              {title}{#if ['policy', 'about', 'faq', 'announcement', 'description'].includes(k)}
                <textarea rows="4" bind:value={settings[k]}></textarea>
              {:else}<input bind:value={settings[k]} />{/if}
            </label>{/each}
          <label>
            Logo<input type="file" accept="image/*" onchange={(e) => upload(e.currentTarget, 'logo')} />
          </label>
          <label>
            Homepage photo<input
              type="file"
              accept="image/*"
              onchange={(e) => upload(e.currentTarget, 'hero')}
            />
          </label>
          <label>Tax (basis points)<input type="number" bind:value={settings.tax} /></label>
          <label>Low stock threshold<input type="number" bind:value={settings.threshold} /></label>
          <label>OTP daily limit<input type="number" bind:value={settings.daily} /></label>
          <label>Latitude<input type="number" step="any" bind:value={settings.lat} /></label>
          <label>Longitude<input type="number" step="any" bind:value={settings.lng} /></label>
        </div>
        <div class="row">
          {#each ['cash', 'upi', 'razorpay'] as k}<label>
              <input type="checkbox" value={k} bind:group={settings.payments} />
              {label(k)}
            </label>{/each}
        </div>
        <label>
          <input type="checkbox" bind:checked={settings.verified} /> Shop details and launch checks verified
        </label><label><input type="checkbox" bind:checked={settings.enabled} /> Accept orders</label>
        <button type="button" onclick={() => (preview = !preview)}>Preview content</button>
        {#if preview}<div class="panel">
            {#if settings.hero}<img src={settings.hero} alt="" />{/if}
            <h2>{settings.name}</h2>
            {#each Object.values(settingsText) as k}<p>{settings[k] || ''}</p>{/each}
          </div>{/if}
        <button class="btn" disabled={busy}>Save settings</button>
      </form>
    {/if}
  </main>
  <dialog
    bind:this={modal}
    onclose={() => {
      mode = ''
      error = ''
    }}
  >
    <div class="between noprint modalHeading">
      <h2>{mode}</h2>
      <button onclick={close}>Close</button>
    </div>
    {@render message()}
    {#if mode === 'order' && selected}
      {const o = $derived(selected)}
      <div class="stack">
        <div class="between">
          <h2>{o.ref}</h2>
          <strong>{label(o.status)}</strong>
        </div>
        {#if packing}<p>Pack for {o.snapshot.name} · {time(o.starts)}</p>
          {#each o.snapshot.items as v}<p>
              {v.qty} × {v.name} · {v.cut} · {weight(v)} · {v.details}
            </p>{/each}
        {:else}<Invoice bill={o.snapshot} order={o} />{/if}
        <p>{o.snapshot.notes} {o.snapshot.address?.notes || ''}</p>
        <div class="noprint stack">
          <div class="row">
            <a href={'tel:+91' + o.snapshot.phone}>Call customer</a>
            {#if o.snapshot.address}
              {const a = $derived(o.snapshot.address)}
              <a
                rel="noreferrer"
                target="_blank"
                href={'https://www.google.com/maps/dir/?api=1&destination=' +
                  encodeURIComponent(a.lat !== undefined ? a.lat + ',' + a.lng : formatAddress(a))}
              >
                Directions
              </a>
            {/if}
            <button onclick={() => (packing = !packing)}>
              {packing ? 'Receipt' : 'Packing ticket'}
            </button><button onclick={print}>Print</button>
          </div>
          <div class="choices">
            {#each actions(o) as s}<button disabled={busy} onclick={() => change(o, s)}>
                {label(s)}
              </button>{/each}
          </div>
          <label>Delivery person<input bind:value={driver} /></label><label>
            Internal notes<textarea bind:value={internal}></textarea>
          </label><button onclick={() => save('assign', { ref, driver, internal }, true)}>
            Save notes
          </button>
          {#if o.snapshot.payment === 'razorpay'}<a href={'/admin/payments?ref=' + o.ref}>
              View online payment · {o.payment_state}
            </a>{:else}
            <h3>Reconciliation</h3>
            <p>Record verified transfers only. This does not move funds.</p>
            <label>
              Method<select bind:value={method}>
                <option value="cash">Cash</option><option value="upi">UPI</option>
              </select>
            </label><label>
              Amount in paise<input type="number" min="1" bind:value={amount} />
            </label><label>Receipt reference<input bind:value={reference} /></label>
            <div class="row">
              <button
                disabled={busy || !reference || amount <= 0 || amount > o.total - o.paid}
                onclick={() => change(o, 'payment')}
              >
                Record payment
              </button>
              <button
                disabled={busy || !reference || amount <= 0 || amount > o.paid - o.refunded}
                onclick={() => change(o, 'refund')}
              >
                Record refund
              </button>
            </div>
          {/if}
          {#each o.events as entry}<p>
              {time(entry.created)} · {label(entry.status)} · {entry.reason || ''}
            </p>{/each}
        </div>
      </div>
    {:else if mode === 'import'}
      <p>{imports.length} products</p>
      {#each rowErrors as issue}<p class="warn">{issue}</p>{/each}
      {#each imports as p}<p>{p.name} · {p.slug} · {p.state}</p>{/each}
      <button
        class="btn"
        disabled={busy || !!rowErrors.length}
        onclick={() => save('import', { products: imports })}
      >
        Confirm import
      </button>
    {:else if mode}
      <form
        class="stack"
        onsubmit={(e) => {
          e.preventDefault()
          if (mode === 'product') publish()
          if (mode === 'category') save(mode, cat)
          if (mode === 'zone') save(mode, z)
          if (mode === 'coupon') save(mode, promo)
          if (mode === 'adjust') save(mode, { id: batchId, qty: counted, reason })
          if (mode === 'batch')
            save(mode, {
              ...batch,
              cost: batch.cost ?? null,
              received: iso(batch.received),
              sell_by: iso(batch.sell_by),
            })
        }}
      >
        {#if mode === 'product'}
          <div class="fields">
            {#each Object.entries(productText) as [title, k]}<label>
                {title}<input
                  required={['name', 'slug', 'description'].includes(k)}
                  bind:value={product[k]}
                />
              </label>{/each}
          </div>
          <div class="row">
            <strong>Category (required)</strong>
            {#each db.categories as item}<label>
                <input type="checkbox" bind:group={product.categories} value={item.id} />
                {item.name}
              </label>{:else}<a href="/admin/categories">Create a category first</a>{/each}
          </div>
          <div class="row">
            <label><input type="checkbox" bind:checked={product.sold} /> Sold out</label><label>
              <input type="checkbox" bind:checked={product.featured} /> Featured
            </label>
            <label>Display order<input type="number" bind:value={product.rank} /></label>
          </div>
          <label>Crop position<input type="range" bind:value={focus} /></label>
          <label>
            Upload photo (required to publish)<input
              type="file"
              accept="image/*"
              onchange={(e) => upload(e.currentTarget)}
            />
          </label>
          {#each product.photos as img, i}<div class="row">
              <img width="96" src={img.src} alt={img.alt} /><label>
                Alt text<input required bind:value={img.alt} />
              </label>
              <button
                type="button"
                onclick={() => product.photos.unshift(...product.photos.splice(i, 1))}
              >
                Make first
              </button><button type="button" onclick={() => product.photos.splice(i, 1)}>Remove</button>
            </div>{/each}
          <h3>Packs and cuts</h3>
          {#each product.packs as v, i}
            <div class="panel fields">
              <label>SKU<input required bind:value={v.sku} /></label>
              <label>
                Cut<select bind:value={v.cut}>
                  {#each ['whole', 'cleaned', 'curry', 'fry', 'boneless'] as k}<option value={k}>
                      {label(k)}
                    </option>{/each}
                </select>
              </label>
              <label>
                Basis<select bind:value={v.basis}>
                  {#each ['gross', 'net', 'piece'] as k}<option value={k}>{label(k)}</option>{/each}
                </select>
              </label>
              <label>
                Pack grams or pieces<input required type="number" min="1" bind:value={v.weight} />
              </label>
              <label>Raw consumption<input required type="number" min="1" bind:value={v.raw} /></label>
              <label>Price in paise<input required type="number" min="1" bind:value={v.price} /></label>
              <label>Prep fee in paise<input required type="number" min="0" bind:value={v.fee} /></label>
              <label>Estimated yield (g)<input type="number" bind:value={v.yield_g} /></label>
              <label>Head, tail, skin and prep<input bind:value={v.details} /></label>
              <button
                type="button"
                disabled={product.packs.length === 1}
                onclick={() => product.packs.splice(i, 1)}
              >
                Remove pack
              </button>
            </div>
          {/each}
          <button type="button" onclick={() => product.packs.push(pack())}>Add pack</button>
          {@render schedule(product)}
          <button type="button" onclick={() => (preview = !preview)}>Preview</button>
          {#if preview}<div class="panel">
              <h2>{product.name}</h2>
              <p>{product.description}</p>
              {#each product.packs as v}<p>
                  {weight(v)} · {label(v.cut)} · {money(v.price + v.fee)}
                </p>{/each}
            </div>{/if}
        {:else if mode === 'category'}
          <label>Slug<input required bind:value={cat.id} /></label><label>
            Name<input required bind:value={cat.name} />
          </label>
          <label>Description<textarea bind:value={cat.description}></textarea></label><label>
            Order<input type="number" bind:value={cat.rank} />
          </label>
        {:else if mode === 'zone'}
          <label>Locality<input required bind:value={z.name} /></label>
          <label>PIN<input required={!z.pickup} bind:value={z.pin} /></label>
          <label><input type="checkbox" bind:checked={z.pickup} /> Pickup</label><label>
            <input type="checkbox" bind:checked={z.paused} /> Paused
          </label>
          <div class="fields">
            <label>Priority<input type="number" bind:value={z.priority} /></label><label>
              Fee in paise<input type="number" bind:value={z.fee} />
            </label><label>Minimum in paise<input type="number" bind:value={z.minimum} /></label><label>
              Free threshold in paise<input type="number" bind:value={z.free} />
            </label>
            <label>Capacity per time<input type="number" bind:value={z.capacity} /></label><label>
              Lead minutes<input type="number" bind:value={z.lead} />
            </label><label>Cutoff<input type="time" required bind:value={z.cutoff} /></label><label>
              Radius in metres (0 disables)<input type="number" bind:value={z.radius} />
            </label>
          </div>
          <div class="row">
            {#each ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as s, i}<label>
                <input type="checkbox" value={String(i)} bind:group={z.days} />
                {s}
              </label>{/each}
          </div>
          <label>
            Slot times (HH:MM, comma separated)<input
              value={z.times.join(', ')}
              onchange={(e) => (z.times = list(e.currentTarget.value))}
            />
          </label>
          <label>
            Closed dates (YYYY-MM-DD, comma separated)<input
              value={z.closed.join(', ')}
              onchange={(e) => (z.closed = list(e.currentTarget.value))}
            />
          </label>
        {:else if mode === 'coupon'}
          <label>Code<input bind:value={promo.code} required /></label><label>
            Type<select bind:value={promo.type}>
              <option value="flat">Flat</option><option value="percent">Percentage</option><option
                value="delivery"
              >
                Free delivery
              </option>
            </select>
          </label>
          <label>Amount (paise or basis points)<input type="number" bind:value={promo.amount} /></label>
          <label>Cap in paise<input type="number" bind:value={promo.cap} /></label>
          <label>Minimum in paise<input type="number" bind:value={promo.minimum} /></label>
          <label>Global limit<input type="number" bind:value={promo.limit} /></label><label>
            Per customer<input type="number" bind:value={promo.per} />
          </label>
          <p>Eligible products · leave blank for all</p>
          <div class="row">
            {#each db.products as p}<label>
                <input type="checkbox" value={p.id} bind:group={promo.products} />
                {p.name}
              </label>{/each}
          </div>
          {@render schedule(promo)}
        {:else if mode === 'batch'}
          <label>
            Product<select bind:value={batch.product}>
              {#each db.products as p}<option value={p.id}>{p.name}</option>{/each}
            </select>
          </label>
          <label>Supplier<input required bind:value={batch.supplier} /></label>
          <label>Received<input type="datetime-local" required bind:value={batch.received} /></label>
          <label>Sell by<input type="datetime-local" required bind:value={batch.sell_by} /></label>
          <label>
            Received grams or pieces<input type="number" required min="1" bind:value={batch.qty} />
          </label>
          <label>Cost in paise<input type="number" bind:value={batch.cost} /></label><label>
            Notes<input bind:value={batch.notes} />
          </label>
        {:else if mode === 'adjust'}<label>
            Counted available raw units<input min="0" type="number" bind:value={counted} />
          </label>
          <label>
            Reason<input required placeholder="Closing count, spoilage, damage…" bind:value={reason} />
          </label>{/if}
        <button class="btn" disabled={busy}>Save {mode}</button>
      </form>
    {/if}
  </dialog>
</div>
{#snippet message()}{#if error}<p class="warn" role="alert">
      {error}
      {#if error === 'Please sign in again to verify owner access.'}<a href="/admin/login">
          Sign in
        </a>{/if}
    </p>{:else if note}<p class="notice" role="status">{note}</p>{/if}{/snippet}
{#snippet row(o: Order)}<button class="orderRow" onclick={() => order(o)}>
    <b>{o.ref}</b>
    {label(o.status)} · {o.snapshot.zone} · {time(o.starts)}
    <span>{money(o.total)} · {o.paid === o.total ? 'Paid' : 'Due'}</span>
  </button>{/snippet}
{#snippet schedule(item: { state: string; from?: string; until?: string })}
  <label>
    Publication<select value={item.state} onchange={(e) => (item.state = e.currentTarget.value)}>
      <option value="draft">Draft</option><option value="published">Published</option><option
        value="archived"
      >
        Archived
      </option>
    </select>
  </label>
  <label>
    Start IST<input
      type="datetime-local"
      value={date(item.from)}
      onchange={(e) => (item.from = iso(e.currentTarget.value))}
    />
  </label><label>
    End IST<input
      type="datetime-local"
      value={date(item.until)}
      onchange={(e) => (item.until = iso(e.currentTarget.value))}
    />
  </label>
{/snippet}

<style>
  .admin {
    display: grid;
    grid-template-columns: 234px 1fr;
    max-width: 1440px;
    margin: auto;
    min-height: 100vh;
  }
  .admin main {
    padding: 32px 5% 100px;
  }
  .pageHeading {
    margin-bottom: 24px;
  }
  .pageHeading h1 {
    margin: 0;
    font-size: clamp(28px, 3.2vw, 42px);
    overflow-wrap: normal;
  }
  .shopState {
    font-size: 14px;
    font-weight: 700;
    color: var(--teal);
    margin-right: auto;
  }
  .shopActions {
    padding-bottom: 18px;
    border-bottom: 1px solid var(--line);
  }
  .productActions {
    margin-bottom: 20px;
  }
  .productActions label {
    width: min(100%, 320px);
    margin-left: auto;
  }
  .productRow {
    display: grid;
    align-items: center;
    grid-template-columns: minmax(220px, 1fr) 1fr auto;
    gap: 14px;
    padding: 16px;
  }
  .productRow img {
    width: 64px;
    height: 54px;
    border-radius: 8px;
    object-fit: cover;
    flex: none;
  }
  .productRow label {
    font-size: 16px;
  }
  .productMeta {
    font-size: 14px;
    color: var(--muted);
  }
  .productMeta::first-letter {
    text-transform: uppercase;
  }
  .actions {
    gap: 8px;
  }
  .actions button,
  .zoneRow button {
    font-size: 14px;
    border-radius: 9px;
    padding: 8px 12px;
    min-height: 44px;
  }
  .actions button:not(.outline),
  .zoneRow button:not(.outline) {
    background: var(--subtle);
    border: 1px solid var(--line);
  }
  .actions button:hover,
  .zoneRow button:hover,
  aside a:not(.brand):hover,
  .panel.between:hover,
  .orderRow:hover {
    background: var(--tint);
    text-decoration: none;
  }
  .auditLine {
    padding-block: 14px;
    display: grid;
    grid-template-columns: 160px 1fr 2fr;
    gap: 8px;
    border-bottom: 1px solid var(--line);
  }
  .desktopLogout {
    justify-content: flex-start;
    padding: 10px 14px;
    margin-top: auto;
    border-top: 1px solid var(--line);
  }
  .admin .settingsFields {
    grid-template-columns: repeat(auto-fit, minmax(min(290px, 100%), 1fr));
    gap: 20px;
    margin: 0;
  }
  .admin .settingsFields label {
    align-self: start;
  }
  .admin .dateFields {
    max-width: 510px;
  }
  .admin dialog .fields {
    grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  }
  .modalHeading {
    position: sticky;
    top: -22px;
    padding-block: 10px;
    background: var(--surface);
    z-index: 1;
    border-bottom: 1px solid var(--line);
    margin-bottom: 16px;
  }
  .modalHeading h2,
  .panel h2:first-child {
    margin-top: 0;
  }
  .modalHeading h2 {
    margin-bottom: 0;
  }
  dialog {
    scroll-padding-top: 76px;
  }
  .panel p + p,
  .panel h3 + p {
    margin-top: 6px;
  }
  .stack > p + p {
    margin-top: 0;
  }
  .panel.between {
    width: 100%;
    min-height: 56px;
    text-align: left;
    justify-content: space-between;
  }
  .dashboardTools {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    gap: 10px;
  }
  .dashboardTools button {
    min-width: 44px;
    font-size: 14px;
  }
  @media (max-width: 369px) {
    .dashboardTools button span {
      display: none;
    }
    .dashboardTools {
      gap: 2px;
    }
  }
  aside {
    position: sticky;
    align-self: start;
    top: 0;
    height: 100dvh;
    overflow-y: auto;
    background: var(--surface);
    border-right: 1px solid var(--line);
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  aside a:not(.brand) {
    text-transform: capitalize;
    color: var(--ink);
    padding: 10px 14px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 44px;
  }
  aside .brand {
    margin: 12px 0 28px;
    font-size: 20px;
  }
  aside .brand img {
    width: 44px;
  }
  aside .selected {
    background: var(--tint);
    color: var(--teal);
  }
  aside a:nth-child(6) {
    display: none;
  }
  h1,
  .modalHeading h2,
  a.panel.between {
    text-transform: capitalize;
  }
  h2 {
    margin: 20px 0 12px;
  }
  .metrics,
  .fields {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fit, minmax(min(185px, 100%), 1fr));
    margin-block: 16px;
  }
  .metrics .panel {
    margin: 0;
    display: grid;
    gap: 5px;
    font-weight: 600;
    font-size: 14px;
    padding: 16px;
  }
  .metrics strong {
    font-size: clamp(20px, 2vw, 28px);
    letter-spacing: -0.03em;
  }
  .metrics small {
    font-weight: 450;
    font-size: 13px;
  }
  .fields {
    align-items: end;
  }
  .admin dialog {
    width: min(660px, 100%);
    max-height: 94dvh;
  }
  table {
    width: 100%;
    table-layout: fixed;
    text-align: left;
  }
  th,
  td {
    border-bottom: 1px solid var(--line);
    padding: 10px 4px;
    font-size: 14px;
  }
  .orderRow {
    display: flex;
    justify-content: space-between;
    width: 100%;
    flex-wrap: wrap;
    background: var(--surface);
    padding: 14px;
    border: 1px solid var(--line);
    margin: 8px 0;
    border-radius: 10px;
    text-align: left;
  }
  summary {
    cursor: pointer;
    min-height: 44px;
  }
  @media (max-width: 1110px) {
    .productRow {
      grid-template-columns: 1fr auto;
      gap: 6px 12px;
    }
    .actions {
      grid-column: 2;
      grid-row: 1 / 3;
    }
  }
  @media (max-width: 850px) {
    .desktopLogout {
      display: none;
    }
    .auditLine {
      grid-template-columns: 1fr;
      gap: 3px;
    }
    .productActions label {
      width: 100%;
    }
    .productActions {
      gap: 10px;
    }
    .productActions :is(button, a) {
      padding-inline: 10px;
      font-size: 14px;
    }
    .pageHeading {
      margin-bottom: 18px;
    }
    .admin {
      display: block;
    }
    .admin .panel.row .grow {
      flex: 1 0 100%;
    }
    .admin .panel.row {
      align-items: center;
      gap: 8px 16px;
    }
    .admin main {
      padding: 14px 16px 120px;
    }
    aside {
      position: fixed;
      top: auto;
      height: auto;
      border-right: 0;
      bottom: 0;
      z-index: 4;
      flex-direction: row;
      width: 100%;
      padding: 8px 4px calc(8px + env(safe-area-inset-bottom));
      border-top: 1px solid var(--line);
    }
    aside .secondary {
      background: var(--tint);
      color: var(--teal);
    }
    aside a:not(.brand),
    aside a:nth-child(6) {
      display: flex;
      flex: 1;
      flex-direction: column;
      font-size: 12px;
      padding: 5px 1px;
      gap: 3px;
    }
    aside a.brand,
    aside a:nth-child(n + 7):not(.brand) {
      display: none;
    }
    .metrics {
      grid-template-columns: 1fr 1fr;
    }
    .metrics .panel {
      padding: 12px;
    }
    h2 {
      font-size: 22px;
    }
  }
  @media (max-width: 600px) {
    .modalHeading {
      top: -16px;
    }
    .productRow {
      grid-template-columns: 1fr;
      padding: 14px;
      gap: 10px;
    }
    .actions {
      grid-column: auto;
      grid-row: auto;
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
    }
    .actions button {
      padding-inline: 2px;
      font-size: 13px;
    }
    .shopActions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .shopActions :is(a, button) {
      font-size: 14px;
      padding-inline: 5px;
      justify-content: center;
    }
    .shopActions a {
      grid-column: 1;
      grid-row: 2;
    }
    .shopState {
      margin: auto;
    }
    .admin .dateFields {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .dateFields input {
      padding-inline: 5px;
      font-size: 14px;
    }
    .admin .zoneRow .grow {
      flex: 1 1 100%;
    }
    .zoneRow button {
      flex: 1;
    }
    .productActions :is(button, a) {
      flex: 1;
      padding-inline: 3px;
      font-size: 13px;
    }
  }
  @media (max-width: 410px) {
    .dashboardTools button span {
      display: none;
    }
    .dashboardTools {
      gap: 2px;
    }
  }
  @media (max-width: 355px) {
    .pageHeading h1 {
      font-size: 25px;
    }
    .admin .dateFields {
      grid-template-columns: 1fr;
    }
  }
  @media print {
    .admin {
      display: block;
    }
    .admin:has(dialog[open]) main {
      display: none;
    }
    .admin dialog[open] {
      position: static;
      width: 100%;
      height: auto;
      max-height: none;
      overflow: visible;
      border: none;
    }
    .admin dialog::backdrop {
      background: var(--surface);
    }
  }
</style>
