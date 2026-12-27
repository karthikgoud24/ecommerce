<script lang="ts">
  import { untrack } from 'svelte'
  import OnlinePayment from './OnlinePayment.svelte'
  import { preventDefault } from 'svelte/legacy'

  import { onMount } from 'svelte'
  import type { PageData } from '../routes/[...path]/$types'
  import {
    api,
    formatAddress,
    label,
    time,
    money,
    available,
    type Address,
    type Bag,
    type Me,
    type Bill,
    type Order,
  } from './model'
  import { explain } from './errors'
  import Invoice from './Invoice.svelte'
  interface Props {
    data: PageData
    names: Record<string, string>
    heading: string
    url: (s?: string) => string
    me: Me | null
    signed: (m: Me) => void
    cart: Bag
    area: string
    chooseZone: (id: string) => void
  }

  const { data, names, heading, url, me, signed, cart, area, chooseZone }: Props = $props()
  const { route, slug, params, db } = untrack(() => data)
  const { shop, zones } = db
  const account = route === 'account',
    checkout = route === 'checkout',
    addresses = route === 'addresses',
    login = route === 'login',
    tracking = ['orders', 'confirmation', 'receipt'].includes(route)
  const initial = untrack(() => me)
  const tel = 'Mobile number'
  const submit = 'Save'
  let name = $state(initial?.name || ''),
    phone = $state(initial?.phone || ''),
    code = $state(''),
    sent = $state(false),
    left = $state(0),
    channel = $state(untrack(() => data.whatsapp) ? 'whatsapp' : 'sms')
  let captcha = $state(''),
    securityError = $state(''),
    captchaEl = $state<HTMLDivElement>()
  let turn:
    | {
        render: (el: HTMLElement, opts: object) => string
        reset: (id: string) => void
        remove: (id: string) => void
      }
    | undefined
  let widget: string | undefined
  let mounted = $state(false),
    busy = $state(false),
    error = $state(''),
    success = $state(''),
    orders: Order[] = $state([]),
    loaded = $state(false),
    offset = $state(0)
  let notes = $state(''),
    coupon = $state(params.coupon || ''),
    payment = $state(shop.payments?.[0] || ''),
    bill: Bill | null = $state(null),
    slot = $state(''),
    key = $state(''),
    confirm = $state(false)
  const blank = (): Address => ({
    name,
    phone,
    label: 'Home',
    house: '',
    street: '',
    locality: zones.find((z) => z.id === area && !z.pickup)?.name || '',
    landmark: '',
    city: 'Karimnagar',
    state: 'Telangana',
    pin: '',
    notes: '',
    primary: true,
  })
  let address = $state(blank()),
    editing = $state(false),
    confirmed = $state(false),
    selected = $state(initial?.addresses[0]?.id || ''),
    pickup = $state(
      zones.find((z) => z.id === area)?.pickup || !zones.some((z) => !z.pickup && !z.paused),
    )
  let kind = $state('issue'),
    body = $state(''),
    rating = $state(5),
    review = $state('')
  let geo = $state('')
  const addr = $derived(me?.addresses.find((a) => a.id === selected))
  const zone = $derived(
    zones.find(
      (z) =>
        !z.paused &&
        (pickup
          ? z.pickup
          : !z.pickup && z.pin === addr?.pin && z.name.toLowerCase() === addr?.locality.toLowerCase()),
    ),
  )
  $effect(() => {
    if (zone && !zone.slots.includes(slot)) slot = zone.slots[0] || ''
  })
  const input = $derived({
    name,
    phone,
    zone: zone?.id,
    address: pickup ? undefined : selected,
    slot,
    payment,
    notes,
    coupon,
    key,
    items: cart,
  })
  $effect(() => {
    if (input) {
      bill = null
      confirm = false
    }
  })
  const back =
    params.next &&
    /^\/(?:product\/[a-z0-9-]+|account|orders(?:\/K\d+)?|checkout(?:\?coupon=[\w-]+)?|addresses|cart|favourites|profile|shop)$/.test(
      params.next,
    )
      ? params.next
      : ''
  async function run(fn: () => Promise<void>) {
    if (busy) return
    busy = true
    error = ''
    success = ''
    try {
      await fn()
    } catch (e) {
      error = explain(e)
      if (e instanceof Error && e.message === 'AUTH')
        location.assign(url('login') + '?next=' + encodeURIComponent(data.path))
    } finally {
      busy = false
    }
  }
  const print = () => window.print()
  async function send(ch: string) {
    if (data.siteKey && !captcha) return
    await run(async () => {
      try {
        await api('send', { phone, channel: ch, captcha })
      } finally {
        captcha = ''
        if (widget !== undefined) turn?.reset(widget)
      }
      channel = ch
      sent = true
      left = 30
      code = ''
    })
  }
  async function verify() {
    await run(async () => {
      await api('verify', { code })
      location.replace(back || url(area ? 'account' : 'delivery'))
    })
  }
  async function loadOrders() {
    orders = await api<Order[]>('orders', { ref: slug || undefined, offset })
    loaded = true
  }
  onMount(() => {
    mounted = true
    let timer: ReturnType<typeof setInterval>
    if (login) {
      timer = setInterval(() => (left = Math.max(0, left - 1)), 1000)
      if (data.siteKey) {
        const start = () => {
          if (!captchaEl) return
          turn = (window as unknown as { turnstile: typeof turn }).turnstile
          widget = turn?.render(captchaEl, {
            sitekey: data.siteKey,
            action: 'login',
            size: 'flexible',
            callback: (v: string) => {
              captcha = v
              securityError = ''
            },
            'error-callback': () => {
              captcha = ''
              securityError = 'Security check failed. Reload the page to try again.'
            },
            'expired-callback': () => (captcha = ''),
          })
        }
        if ('turnstile' in window) start()
        else {
          const script = document.createElement('script')
          script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
          script.onload = start
          script.onerror = () => (error = 'Verification unavailable. Please reload.')
          document.head.appendChild(script)
        }
      }
    }
    if (checkout) {
      key = sessionStorage.getItem('checkout') || crypto.randomUUID()
      sessionStorage.setItem('checkout', key)
      void run(async () => {
        const ref = await api<string | null>('result', { key })
        if (ref) complete(ref)
      })
      if (addr && !name) name = addr.name
    }
    if (tracking || (account && me)) {
      void run(loadOrders)
      let tick = 0
      timer = setInterval(() => {
        if (
          document.visibilityState === 'visible' &&
          !busy &&
          orders.some(
            (o) => !['cancelled', 'rejected', 'delivered', 'collected', 'failed'].includes(o.status),
          ) &&
          ++tick % (slug ? 1 : 3) === 0
        )
          void loadOrders().catch(() => (error = 'Refresh failed'))
      }, 20000)
    }
    return () => {
      clearInterval(timer)
      if (widget !== undefined) turn?.remove(widget)
    }
  })
  async function logout(all = false) {
    await run(async () => {
      await api(all ? 'everywhere' : 'logout')
      sessionStorage.removeItem('checkout')
      location.replace(url())
    })
  }
  function startEdit(a?: Address) {
    address = a ? { ...a } : blank()
    editing = true
    confirmed = false
    geo = ''
  }
  function removePin() {
    delete address.lat
    delete address.lng
    delete address.accuracy
    address = { ...address }
    geo = ''
  }
  function locate() {
    removePin()
    if (!navigator.geolocation || !window.isSecureContext) {
      geo = 'Location unavailable. Enter address manually.'
      return
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        if (c.accuracy > 100) {
          geo = 'Low accuracy. Try again or enter manually.' + ' ±' + Math.ceil(c.accuracy) + ' m'
          return
        }
        address = { ...address, lat: c.latitude, lng: c.longitude, accuracy: c.accuracy }
        confirmed = false
      },
      (e) =>
        (geo =
          e.code === 1
            ? 'Permission denied. Enter manually.'
            : 'Location timed out or unavailable. Enter manually.'),
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 0 },
    )
  }
  async function saveAddress() {
    await run(async () => {
      const user = await api('address', address)
      signed(user)
      selected =
        address.id ||
        user.addresses.find((a) => a.house === address.house && a.pin === address.pin)?.id ||
        ''
      editing = false
      name = address.name
      phone = address.phone
      bill = null
    })
  }
  function complete(ref: string) {
    sessionStorage.removeItem('checkout')
    location.replace(url('orders/' + ref))
  }
  async function place() {
    await run(async () => {
      if (!bill) {
        bill = await api<Bill>('quote', input)
        return
      }
      if (!confirm) return
      try {
        const ref = await api<string>('place', { ...input, quote: bill.quote })
        sessionStorage.removeItem('checkout')
        location.replace(
          payment === 'razorpay' ? url('orders/' + ref) + '?pay=1' : url('confirmation/' + ref),
        )
      } catch (e) {
        const ref = await api<string | null>('result', { key })
        if (ref) complete(ref)
        else {
          bill = null
          throw e
        }
      }
    })
  }
  async function ticket(ref?: string) {
    await run(async () => {
      signed(await api('ticket', { ref, kind, body }))
      body = ''
      success = 'Request received'
    })
  }
  async function reorder(o: Order) {
    await run(async () => {
      const items = { ...cart }
      let skipped = false
      for (const v of o.snapshot.items) {
        const p = db.products.find((f) => f.id === v.product),
          pack = p?.packs.find((w) => w.id === v.variant)
        if (!p || !pack || !available(p, pack)) {
          skipped = true
          continue
        }
        items[v.variant] = Math.min(20, Math.floor(p.stock / pack.raw), (items[v.variant] || 0) + v.qty)
      }
      signed(await api('cart', { items, saved: me?.saved || {} }))
      if (skipped) success = 'Some packs are unavailable. Review your cart.'
      else location.assign(url('cart'))
    })
  }
</script>

<h1>
  {route === 'confirmation' && orders[0] && !orders[0].payment_state
    ? 'Order confirmed'
    : heading}{#if slug}<small class="orderRef">
      {slug}
    </small>{/if}
</h1>
{#if success}<p class="notice" role="status">
    {success}
    {#if tracking}<a href={url('cart')}>{names.cart}</a>{/if}
  </p>{/if}
{#if login}
  <form class="panel stack signIn" onsubmit={preventDefault(() => (sent ? verify() : send(channel)))}>
    {#if !data.auth}<p>Phone sign-in is paused. You can still browse the menu.</p>
      <a class="btn" href={url('shop')}>Browse fish</a>
      {@render support()}
    {:else if !sent}
      <label>
        +91 · {tel}<input
          disabled={!mounted}
          required
          type="tel"
          inputmode="tel"
          maxlength="18"
          placeholder="10-digit mobile number"
          autocomplete="tel-national"
          bind:value={phone}
        />
      </label>
      <p>
        {data.local
          ? 'Use a test mobile number. Your code will appear here.'
          : channel === 'whatsapp'
            ? 'We’ll send one six-digit code by WhatsApp.'
            : 'We’ll send one six-digit code by SMS.'}
      </p>
    {:else}<p>
        {channel === 'sms' ? 'SMS' : 'WhatsApp'} · +91 ••••••{phone.replace(/\D/g, '').slice(-4)}
        <button
          type="button"
          onclick={() => {
            sent = false
            channel = data.whatsapp ? 'whatsapp' : 'sms'
          }}
        >
          Edit number
        </button>
      </p>
      <label>
        Verification code<input
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          required
          pattern={'[0-9]{6}'}
          bind:value={code}
        />
      </label>
      {#if !data.local}<small>Enter the six-digit code within five minutes.</small>{/if}
      {#if import.meta.env.DEV && data.local}<small>Local OTP · 246810</small>{/if}
    {/if}
    {#if data.siteKey}
      <div bind:this={captchaEl}></div>
      {#if !sent && !captcha}<small role="status">
          {securityError || 'Complete the security check to request a code.'}
        </small>{/if}
    {/if}
    {#if data.auth}<button
        class="btn"
        disabled={!mounted || busy || (!sent && !!data.siteKey && !captcha)}
      >
        {sent ? 'Verify' : 'Send code'}
      </button>
      {#if sent}<button
          type="button"
          disabled={busy || left > 0 || (!!data.siteKey && !captcha)}
          onclick={() => send(channel)}
        >
          Resend
          {left || ''}
        </button>{#if channel === 'whatsapp'}<button
            type="button"
            disabled={busy || left > 0 || (!!data.siteKey && !captcha)}
            onclick={() => send('sms')}
          >
            Send by SMS
          </button>{/if}{/if}{/if}
  </form>
{:else if route === 'delivery'}
  <p>{[shop.hours, shop.location].filter(Boolean).join(' · ')}</p>
  <p>Choose your area, add fish and confirm an available time at checkout.</p>
  {#each zones as z}<div class="panel stack">
      <h2>{z.pickup ? 'Shop pickup' : z.name} {z.pin}</h2>
      <p>
        Minimum
        {money(z.minimum)} · {z.pickup ? 'Free pickup' : 'Delivery ' + money(z.fee)}
        {#if !z.pickup}
          · Free from {money(z.free)}{/if}
      </p>
      <p>{z.paused ? 'Paused' : z.slots.length ? 'Next slot · ' + time(z.slots[0]) : 'No time slots'}</p>
      <button
        class="outline"
        disabled={z.paused}
        onclick={() => {
          chooseZone(z.id)
          location.assign(url())
        }}
      >
        Choose
      </button>
    </div>{/each}
  <p class="prose">{shop.faq}</p>
{:else if route === 'about'}<p class="prose">{shop.about}</p>
  {#if shop.licence}<p class="prose">Food licence · {shop.licence}</p>{/if}
  {#if shop.gst}<p class="prose">GST · {shop.gst}</p>{/if}
  <div class="row">
    <a class="btn" href="/shop">Browse fish</a><a href="/delivery">Delivery areas</a>
  </div>
{:else if route === 'policies'}
  <div class="stack">
    <p class="prose">
      {shop.policy || 'Merchant policies are pending. Contact the shop before ordering.'}
    </p>
    <h2 id="privacy">Privacy</h2>
    <p>
      We use your phone number, delivery details and order history to sign you in, fulfil orders and
      resolve requests. Razorpay handles online payment details. Never share an OTP, PIN or card security
      code with the shop. Use account support to request access or deletion.
    </p>
    <h2 id="terms">Terms and conditions</h2>
    <p>
      Review pack weight, raw or cleaned basis, cut, price and time slot before ordering. The checkout
      total includes applicable fees, discounts and taxes. For online orders a stock hold is temporary.
      Check payment and fulfilment separately on your order page.
    </p>
    <h2 id="refunds">Cancellation and refunds</h2>
    <p>
      Use Cancel order before preparation begins. For a quality issue with perishable seafood, contact
      the shop promptly with your order number and product details. Request a refund through order
      support. Cancellation alone does not send funds. Track approved online refunds on the order page.
      Ask the shop about eligibility and processing times before ordering.
    </p>
    <h2 id="shipping">Shipping and delivery</h2>
    <p>
      Check <a href="/delivery">available areas and pickup slots</a>. Delivery depends on the address,
      available stock and the selected window. Review fees and your contact number at checkout. Contact
      the shop promptly for changes or delays.
    </p>
    <a href="/contact">Contact the shop</a>
  </div>
  <div class="row"><a href="/help">Get help</a></div>
{:else if route === 'contact' || route === 'help'}
  {#if route === 'help' && shop.faq}<p class="prose">{shop.faq}</p>{/if}
  <section class="panel stack">
    <h2>{shop.name}</h2>
    {#if shop.location}<p class="prose">{shop.location}</p>{/if}
    {#if shop.hours}<p>Opening hours · {shop.hours}</p>{/if}
    {#if shop.phone}<div class="row">{@render support()}</div>{:else}<p class="muted">
        Phone support is currently unavailable.
      </p>{/if}
    <div class="row"><a href="/delivery">Delivery areas</a><a href="/policies">Shop policies</a></div>
  </section>
{:else if me}
  {#if account}
    <p>{me.name ? me.name + ' · ' : ''}+91 {me.phone}</p>
    <div class="panel stack">
      {#each ['orders', 'addresses', 'favourites', 'profile', 'help'] as s}<a href={url(s)}>
          {names[s]} →
        </a>{/each}
    </div>
    {#each orders.slice(0, 3) as o}<a class="notice between" href={url('orders/' + o.ref)}>
        {o.ref} · {label(o.status)} · {money(o.total)}
      </a>{/each}
    <div class="row">
      <button onclick={() => logout()}>Sign out</button><button onclick={() => logout(true)}>
        Sign out everywhere
      </button>
    </div>
  {:else if route === 'profile'}
    <form
      class="panel stack"
      onsubmit={preventDefault(() =>
        run(async () => {
          signed(await api('profile', { name }))
          success = 'Profile saved'
        }),
      )}
    >
      <label>Name<input required bind:value={name} /></label>
      <p>+91 {me.phone}</p>
      <button class="btn">{submit}</button>
    </form>
    <h2>Privacy requests</h2>
    {@render issue()}
  {:else if checkout || addresses}
    {#if checkout}<div class="choices">
        {#each [false, true] as pick}{#if zones.some((z) => z.pickup === pick && !z.paused)}<button
              class={[{ chosen: pickup === pick }]}
              aria-pressed={pickup === pick}
              onclick={() => {
                pickup = pick
                editing = false
              }}
            >
              {pick ? 'Shop pickup' : 'Delivery'}
            </button>{/if}{/each}
      </div>{/if}
    {#if addresses || !pickup}
      {#each me.addresses as a}<div class="panel">
          <label>
            <input
              type="radio"
              name="address"
              value={a.id}
              bind:group={selected}
              onchange={() => {
                name = a.name
                phone = a.phone
              }}
            />
            {a.label}
            {a.primary ? '✓' : ''} · {a.name}
          </label>
          <p>{formatAddress(a)}</p>
          <div class="row">
            <button onclick={() => startEdit(a)}>Edit</button>
            <button
              onclick={() => {
                if (window.confirm('Delete address?'))
                  run(async () => {
                    const user = await api('delete', { id: a.id })
                    signed(user)
                    if (selected === a.id) {
                      const first = user.addresses[0]
                      selected = first?.id || ''
                      name = first?.name || user.name
                      phone = first?.phone || user.phone
                    }
                  })
              }}
            >
              Delete
            </button>
          </div>
        </div>{/each}
      {#if !editing}<button onclick={() => startEdit()}> + Add address </button>{:else}
        <form class="panel stack" onsubmit={preventDefault(saveAddress)}>
          <p>Optional pin helps the shop find your door. Enter the full address below.</p>
          <button type="button" class="outline" onclick={locate}> Use my current location </button>
          {#if geo}<p role="status">{geo}</p>{/if}
          {#if address.lat !== undefined}<span>
              {address.lat.toFixed(5)}, {address.lng?.toFixed(5)} ±{Math.ceil(address.accuracy || 0)} m
            </span><button type="button" onclick={removePin}>Remove pin</button>{/if}
          <label>
            Label<select bind:value={address.label}>
              <option value="Home">Home</option><option value="Work"> Work </option><option
                value="Other"
              >
                Other
              </option>
            </select>
          </label>
          <label>
            Recipient<input required bind:value={address.name} autocomplete="name" />
          </label><label>{tel}<input required bind:value={address.phone} type="tel" /></label>
          <label>
            House / flat<input required bind:value={address.house} />
          </label><label>Street<input required bind:value={address.street} /></label>
          <label>
            Locality<input required list="areas" bind:value={address.locality} />
          </label><datalist id="areas">
            {#each zones.filter((z) => !z.pickup) as z}<option value={z.name}>{z.pin}</option>{/each}
          </datalist>
          <label>Landmark<input bind:value={address.landmark} /></label><label>
            PIN code<input required inputmode="numeric" pattern={'[0-9]{6}'} bind:value={address.pin} />
          </label>
          <label>City<input required bind:value={address.city} /></label><label>
            State<input required bind:value={address.state} />
          </label><label>
            Delivery notes<input maxlength="180" bind:value={address.notes} />
          </label>
          <label>
            <input type="checkbox" bind:checked={address.primary} />
            Default address
          </label>
          <label>
            <input type="checkbox" required bind:checked={confirmed} />
            I confirm the address and optional pin
          </label>
          <button class="btn" disabled={busy || !confirmed}>{submit}</button><button
            type="button"
            onclick={() => (editing = false)}
          >
            Close
          </button>
        </form>{/if}
    {/if}
    {#if checkout && !editing}
      {#if !Object.keys(cart).length}<p>Your cart is empty.</p>
        <a class="btn" href={url()}>{names.shop}</a>
      {:else if !zone && addr}<p class="warn">{explain('ZONE')}</p>
      {:else if zone}
        <form class="panel stack" onsubmit={preventDefault(place)}>
          {#if !zone.slots.length}<p class="warn">
              No time slots available. Try a different area or pickup.
            </p>{/if}
          {#if !shop.enabled}<p class="warn">{explain('CLOSED')}</p>{/if}
          <label>Contact name<input required bind:value={name} /></label>
          <label>{tel}<input required type="tel" bind:value={phone} /></label>
          <label>
            Time slot<select required bind:value={slot}>
              {#each zone.slots as s}<option value={s}>{time(s)}</option>{/each}
            </select>
          </label>
          <label>Notes<input maxlength="180" bind:value={notes} /></label>
          <label>
            Coupon<select bind:value={coupon}>
              <option value="">No coupon</option>{#each db.coupons as c}<option value={c.code}>
                  {c.code}
                </option>{/each}
            </select>
          </label>
          <label>
            Payment method<select required bind:value={payment}>
              {#each shop.payments as method}<option value={method}>{label(method)}</option>{/each}
            </select>
          </label>
          <div class="row">
            <a href="/policies#terms">Terms</a><a href="/policies#privacy">Privacy</a><a
              href="/policies#refunds"
            >
              Refunds
            </a><a href="/policies#shipping">Delivery</a><a href="/about">About</a><a href="/contact">
              Contact
            </a>
          </div>
          {#if bill}<Invoice {bill} /><label>
              <input required type="checkbox" bind:checked={confirm} />
              I confirm these packs, cuts and current prices
            </label>{/if}
          <button class="btn primaryBar" disabled={busy || !slot || !shop.enabled}>
            {bill
              ? (payment === 'razorpay' ? 'Reserve and pay · ' : 'Place order · ') + money(bill.total)
              : 'Review order'}
          </button>
        </form>{/if}{/if}
  {:else if tracking}
    {#each orders as o}
      {#if slug}
        <section class="panel">
          <h2>{label(o.status)}</h2>
          <p>{time(o.starts)}</p>
          {#each o.events as ev}<div class="between">
              {label(ev.status)}
              {ev.reason || ''}<small>{time(ev.created)}</small>
            </div>{/each}
        </section>
        {#if o.snapshot.payment === 'razorpay'}<OnlinePayment order={o} refresh={loadOrders} />{/if}
        <Invoice bill={o.snapshot} order={o} />
        <div class="row noprint">
          <a href={url('orders/' + o.ref)}>Track order</a><a href={url('receipt/' + o.ref)}>
            {names.receipt}
          </a><button onclick={print}>Print</button>{@render support(o.ref)}
        </div>
      {:else}<a class="panel between" href={url('orders/' + o.ref)}>
          {o.ref} · {time(o.starts)} · {label(o.status)} · {o.payment_state ||
            (o.paid === o.total ? 'Paid' : 'Due at handover')} <b>{money(o.total)}</b>
        </a>{/if}
      <button class="outline" onclick={() => reorder(o)}> Reorder at current prices </button>
      {#if slug}
        {#if ['placed', 'accepted'].includes(o.status)}<button
            onclick={() => {
              const reason = window.prompt('Reason for cancellation')
              if (reason)
                run(async () => {
                  await api('cancel', {
                    ref: o.ref,
                    key: crypto.randomUUID(),
                    reason,
                    status: 'cancelled',
                  })
                  await loadOrders()
                })
            }}
          >
            Cancel order
          </button>{/if}
        <div class="noprint">
          {#if ['delivered', 'collected'].includes(o.status)}
            {#each o.snapshot.items as item}<details class="panel">
                <summary>Review · {item.name}</summary>
                <form
                  class="stack"
                  onsubmit={preventDefault(() =>
                    run(async () => {
                      signed(
                        await api('review', { ref: o.ref, product: item.product, rating, body: review }),
                      )
                      success = 'Review saved'
                      review = ''
                    }),
                  )}
                >
                  <label>
                    Stars<input type="number" min="1" max="5" required bind:value={rating} />
                  </label><label>
                    Review<textarea required bind:value={review}></textarea>
                  </label><button>{submit}</button>
                </form>
              </details>{/each}{/if}
          <p>{shop.policy}</p>
          {@render issue(o)}
        </div>{/if}
    {:else}<p>{loaded ? 'No orders found' : 'Loading…'}</p>{/each}
    {#if offset}<button
        onclick={() => {
          offset -= 200
          run(loadOrders)
        }}
      >
        Previous orders
      </button>{/if}{#if orders.length === 200}<button
        onclick={() => {
          offset += 200
          run(loadOrders)
        }}
      >
        Next orders
      </button>{/if}
  {/if}
{/if}
{#if error}<p role="alert" class="warn">{error} <a href={url('help')}>{names.help}</a></p>{/if}
{#snippet support(ref = '')}{#if shop.phone}<a href={'tel:+91' + shop.phone}>
      Call +91 {shop.phone}
    </a>
    · <a href={'https://wa.me/91' + shop.phone + (ref ? '?text=' + ref : '')}>WhatsApp</a>{/if}{/snippet}
{#snippet issue(o?: Order)}
  <form class="panel stack" onsubmit={preventDefault(() => ticket(o?.ref))}>
    <label>
      Request<select bind:value={kind}>
        <option value="issue">Report issue</option>{#if o}<option value="cancel">
            Request cancellation
          </option><option value="refund">Request refund</option>{:else}<option value="access">
            Access my data
          </option><option value="correct">Correct my data</option><option value="delete">
            Deletion request
          </option>{/if}
      </select>
    </label><label>Details<textarea required bind:value={body}></textarea></label><button class="btn">
      Send to shop
    </button>
  </form>
  {#each me?.tickets.filter((s) => (o ? s.sale === o.id : !s.sale)) || [] as s}<p class="notice">
      {s.body} · {s.resolution || 'Pending'}
    </p>{/each}
{/snippet}
