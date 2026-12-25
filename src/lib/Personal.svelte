<script lang="ts">
  import { untrack } from 'svelte'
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
  import { explain, type T } from './i18n'
  import Invoice from './Invoice.svelte'
  interface Props {
    data: PageData
    names: Record<string, string>
    heading: string
    url: (s?: string) => string
    t: T
    me: Me | null
    signed: (m: Me) => void
    cart: Bag
    area: string
    chooseZone: (id: string) => void
  }

  const { data, names, heading, url, t, me, signed, cart, area, chooseZone }: Props = $props()
  const { route, slug, te, params, db } = untrack(() => data)
  const { shop, zones } = db
  const account = route === 'account',
    checkout = route === 'checkout',
    addresses = route === 'addresses',
    login = route === 'login',
    tracking = ['orders', 'confirmation', 'receipt'].includes(route)
  const initial = untrack(() => me),
    initialT = untrack(() => t)
  const tel = initialT('Mobile number', 'మొబైల్ నంబర్')
  const submit = initialT('Save', 'భద్రపరచు')
  let name = $state(initial?.name || ''),
    phone = $state(initial?.phone || ''),
    code = $state(''),
    sent = $state(false),
    left = $state(0),
    captcha = '',
    channel = $state(untrack(() => data.whatsapp) ? 'whatsapp' : 'sms'),
    captchaEl = $state<HTMLDivElement>()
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
  let geo = $state(''),
    channelError = $state(false)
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
    /^\/(?:te\/)?(?:product\/[a-z0-9-]+|account|orders(?:\/K\d+)?|checkout(?:\?coupon=[\w-]+)?|addresses|cart|favourites|profile|shop)$/.test(
      params.next,
    )
      ? params.next
      : ''
  let turn: { render: (el: HTMLElement, opts: object) => void; reset: () => void }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    busy = true
    error = ''
    success = ''
    try {
      await fn()
    } catch (e) {
      error = explain(e, t)
      if (e instanceof Error && e.message === 'AUTH')
        location.assign(url('login') + '?next=' + encodeURIComponent(data.path))
      if (login) turn?.reset()
    } finally {
      busy = false
    }
  }
  const print = () => window.print()
  async function send(ch: string) {
    await run(async () => {
      await api('send', { phone, channel: ch, captcha })
      channel = ch
      sent = true
      left = 30
      code = ''
      turn?.reset()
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
      if (!data.local && data.siteKey) {
        const s = document.createElement('script')
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
        s.onload = () => {
          turn = (window as unknown as { turnstile: typeof turn }).turnstile
          turn.render(captchaEl!, {
            sitekey: data.siteKey,
            action: 'login',
            callback: (v: string) => (captcha = v),
          })
        }
        s.onerror = () => (channelError = true)
        document.head.appendChild(s)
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
          void loadOrders().catch(() => (error = t('Refresh failed', 'మళ్లీ లోడ్ చేయండి')))
      }, 20000)
    }
    return () => clearInterval(timer)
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
      geo = t('Location unavailable. Enter address manually.', 'స్థానం అందుబాటులో లేదు. చిరునామా రాయండి.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        if (c.accuracy > 100) {
          geo =
            t('Low accuracy. Try again or enter manually.', 'ఖచ్చితత్వం తక్కువ. చేతితో రాయండి.') +
            ' ±' +
            Math.ceil(c.accuracy) +
            ' m'
          return
        }
        address = { ...address, lat: c.latitude, lng: c.longitude, accuracy: c.accuracy }
        confirmed = false
      },
      (e) =>
        (geo =
          e.code === 1
            ? t('Permission denied. Enter manually.', 'అనుమతి లేదు. చేతితో రాయండి.')
            : t('Location timed out or unavailable. Enter manually.', 'స్థానం దొరకలేదు. చేతితో రాయండి.')),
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
    location.replace(url('confirmation/' + ref))
  }
  async function place() {
    await run(async () => {
      if (!bill) {
        bill = await api<Bill>('quote', input)
        return
      }
      if (!confirm) return
      try {
        complete(await api<string>('place', { ...input, quote: bill.quote }))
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
      success = t('Request received', 'అభ్యర్థన అందింది')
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
      if (skipped)
        success = t('Some packs are unavailable. Review your cart.', 'కొన్ని ప్యాక్‌లు లేవు. కార్ట్ చూడండి.')
      else location.assign(url('cart'))
    })
  }
</script>

<h1>{route === 'confirmation' && !orders.length ? names.orders : heading}{slug ? ' · ' + slug : ''}</h1>
{#if success}<p class="notice" role="status">{success} <a href={url('cart')}>{names.cart}</a></p>{/if}
{#if login}
  <form class="panel stack" onsubmit={preventDefault(() => (sent ? verify() : send(channel)))}>
    {#if !data.auth || channelError}<p>
        {t('Sign-in unavailable. Please contact the shop.', 'లాగిన్ అందుబాటులో లేదు. దుకాణాన్ని సంప్రదించండి.')}
      </p>
      {@render support()}
    {:else if !sent}
      <label>
        +91 · {tel}<input
          disabled={!mounted}
          required
          type="tel"
          autocomplete="tel-national"
          bind:value={phone}
        />
      </label>
      <p>
        {channel === 'whatsapp'
          ? t('We’ll send one six-digit code by WhatsApp.', 'వాట్సాప్ ద్వారా ఆరు అంకెల కోడ్ వస్తుంది.')
          : t('We’ll send one six-digit code by SMS.', 'SMS ద్వారా ఆరు అంకెల కోడ్ వస్తుంది.')}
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
          {t('Edit number', 'నంబర్ మార్చండి')}
        </button>
      </p>
      <label>
        {t('Verification code', 'ధృవీకరణ కోడ్')}<input
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          required
          pattern={'[0-9]{6}'}
          bind:value={code}
        />
      </label>
      {#if import.meta.env.DEV && data.local}<small>Local OTP · 246810</small>{/if}
    {/if}
    <div bind:this={captchaEl}></div>
    {#if data.auth && !channelError}<button class="btn" disabled={!mounted || busy}>
        {sent ? t('Verify', 'ధృవీకరించండి') : t('Send code', 'కోడ్ పంపండి')}
      </button>
      {#if sent}<button type="button" disabled={busy || left > 0} onclick={() => send(channel)}>
          {t('Resend', 'మళ్లీ పంపండి')}
          {left || ''}
        </button>{#if channel === 'whatsapp'}<button
            type="button"
            disabled={busy || left > 0}
            onclick={() => send('sms')}
          >
            {t('Send by SMS', 'SMS పంపండి')}
          </button>{/if}{/if}{/if}
  </form>
{:else if route === 'delivery'}
  <p>{t(shop.hours, shop.hoursTe)} · {shop.location || ''}</p>
  <p>
    {t(
      'Choose your area, add fish and confirm an available time at checkout.',
      'ప్రాంతం ఎంచుకుని చేపలు చేర్చి ఆర్డర్ సమయంలో స్లాట్ నిర్ధారించండి.',
    )}
  </p>
  {#each zones as z}<div class="panel stack">
      <h2>{z.pickup ? t('Shop pickup', 'దుకాణంలో తీసుకోండి') : z.name} {z.pin}</h2>
      <p>
        {t('Minimum', 'కనీసం')}
        {money(z.minimum)} · {money(z.pickup ? 0 : z.fee)}
        {#if !z.pickup}
          · {t('Free from', 'ఉచితం')} {money(z.free)}{/if}
      </p>
      <p>{z.slots.length ? time(z.slots[0], te) : t('No time slots', 'సమయాలు లేవు')}</p>
      <button
        class="outline"
        disabled={z.paused}
        onclick={() => {
          chooseZone(z.id)
          location.assign(url())
        }}
      >
        {t('Choose', 'ఎంచుకోండి')}
      </button>
    </div>{/each}
  <p>{t(shop.faq, shop.faqTe)}</p>
{:else if route === 'about'}<p>{t(shop.about, shop.aboutTe)}</p>
  <p>{shop.licence || ''} {shop.gst || ''}</p>
{:else if route === 'policies'}<p>{t(shop.policy, shop.policyTe)}</p>
{:else if route === 'contact' || route === 'help'}<p>
    {shop.location || ''}
    {t(shop.hours, shop.hoursTe)}
  </p>
  <p>{t(shop.faq, shop.faqTe)}</p>
  {@render support()}
{:else if me}
  {#if account}
    <p>{me.name} · +91 {me.phone}</p>
    <div class="panel stack">
      {#each ['orders', 'addresses', 'favourites', 'profile', 'help'] as s}<a href={url(s)}>
          {names[s]} →
        </a>{/each}
    </div>
    {#each orders.slice(0, 3) as o}<a class="notice between" href={url('orders/' + o.ref)}>
        {o.ref} · {label(o.status, te)} · {money(o.total)}
      </a>{/each}
    <div class="row">
      <button onclick={() => logout()}>{t('Sign out', 'లాగౌట్')}</button><button
        onclick={() => logout(true)}
      >
        {t('Sign out everywhere', 'అన్నిచోట్లా లాగౌట్')}
      </button>
    </div>
  {:else if route === 'profile'}
    <form
      class="panel stack"
      onsubmit={preventDefault(() =>
        run(async () => {
          signed(await api('profile', { name }))
          success = submit
        }),
      )}
    >
      <label>{t('Name', 'పేరు')}<input required bind:value={name} /></label>
      <p>+91 {me.phone}</p>
      <button class="btn">{submit}</button>
    </form>
    <h2>{t('Privacy requests', 'గోప్యత అభ్యర్థనలు')}</h2>
    {@render issue()}
  {:else if checkout || addresses}
    {#if checkout}<div class="choices">
        {#each [false, true] as pick}{#if zones.some((z) => z.pickup === pick && !z.paused)}<button
              class={[{ chosen: pickup === pick }]}
              onclick={() => {
                pickup = pick
                editing = false
              }}
            >
              {pick ? t('Shop pickup', 'దుకాణంలో తీసుకోండి') : t('Delivery', 'డెలివరీ')}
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
            <button onclick={() => startEdit(a)}>{t('Edit', 'మార్చండి')}</button>
            <button
              onclick={() => {
                if (window.confirm(t('Delete address?', 'తొలగించాలా?')))
                  run(async () => signed(await api('delete', { id: a.id })))
              }}
            >
              {t('Delete', 'తొలగించండి')}
            </button>
          </div>
        </div>{/each}
      {#if !editing}<button onclick={() => startEdit()}>
          + {t('Add address', 'చిరునామా చేర్చండి')}
        </button>{:else}
        <form class="panel stack" onsubmit={preventDefault(saveAddress)}>
          <p>
            {t(
              'Optional pin helps the shop find your door. Enter the full address below.',
              'పిన్‌తో ఇల్లు కనుగొనడం సులభం. పూర్తి చిరునామా రాయండి.',
            )}
          </p>
          <button type="button" class="outline" onclick={locate}>
            {t('Use my current location', 'నా స్థానం ఉపయోగించు')}
          </button>
          {#if geo}<p role="status">{geo}</p>{/if}
          {#if address.lat !== undefined}<span>
              {address.lat.toFixed(5)}, {address.lng?.toFixed(5)} ±{Math.ceil(address.accuracy || 0)} m
            </span><button type="button" onclick={removePin}>{t('Remove pin', 'పిన్ తీసివేయి')}</button>{/if}
          <label>
            {t('Label', 'రకం')}<select bind:value={address.label}>
              <option value="Home">{t('Home', 'ఇల్లు')}</option><option value="Work">
                {t('Work', 'పని')}
              </option><option value="Other">{t('Other', 'ఇతర')}</option>
            </select>
          </label>
          <label>
            {t('Recipient', 'పేరు')}<input required bind:value={address.name} autocomplete="name" />
          </label><label>{tel}<input required bind:value={address.phone} type="tel" /></label>
          <label>
            {t('House / flat', 'ఇంటి నంబర్')}<input required bind:value={address.house} />
          </label><label>{t('Street', 'వీధి')}<input required bind:value={address.street} /></label>
          <label>
            {t('Locality', 'ప్రాంతం')}<input required list="areas" bind:value={address.locality} />
          </label><datalist id="areas">
            {#each zones.filter((z) => !z.pickup) as z}<option value={z.name}>{z.pin}</option>{/each}
          </datalist>
          <label>{t('Landmark', 'గుర్తు')}<input bind:value={address.landmark} /></label><label>
            {t('PIN code', 'పిన్ కోడ్')}<input
              required
              inputmode="numeric"
              pattern={'[0-9]{6}'}
              bind:value={address.pin}
            />
          </label>
          <label>{t('City', 'పట్టణం')}<input required bind:value={address.city} /></label><label>
            {t('State', 'రాష్ట్రం')}<input required bind:value={address.state} />
          </label><label>
            {t('Delivery notes', 'సూచనలు')}<input maxlength="180" bind:value={address.notes} />
          </label>
          <label>
            <input type="checkbox" bind:checked={address.primary} />
            {t('Default address', 'ప్రధాన చిరునామా')}
          </label>
          <label>
            <input type="checkbox" required bind:checked={confirmed} />
            {t('I confirm the address and optional pin', 'చిరునామా, పిన్ నిర్ధారించాను')}
          </label>
          <button class="btn" disabled={busy || !confirmed}>{submit}</button><button
            type="button"
            onclick={() => (editing = false)}
          >
            {t('Close', 'మూసేయి')}
          </button>
        </form>{/if}
    {/if}
    {#if checkout && !editing}
      {#if !Object.keys(cart).length}<a href={url()}>{names.shop}</a>
      {:else if !zone && addr}<p class="warn">{explain('ZONE', t)}</p>
      {:else if zone}
        <form class="stack" onsubmit={preventDefault(place)}>
          <label>{t('Contact name', 'పేరు')}<input required bind:value={name} /></label>
          <label>{tel}<input required type="tel" bind:value={phone} /></label>
          <label>
            {t('Time slot', 'సమయం')}<select required bind:value={slot}>
              {#each zone.slots as s}<option value={s}>{time(s, te)}</option>{/each}
            </select>
          </label>
          <label>{t('Notes', 'సూచనలు')}<input maxlength="180" bind:value={notes} /></label>
          <label>
            {t('Coupon', 'కూపన్')}<select bind:value={coupon}>
              <option value="">—</option>{#each db.coupons as c}<option value={c.code}>
                  {c.code}
                </option>{/each}
            </select>
          </label>
          <label>
            {t('Pay at handover', 'అందుకున్నప్పుడు చెల్లించండి')}<select bind:value={payment}>
              {#each shop.payments as method}<option value={method}>{label(method, te)}</option>{/each}
            </select>
          </label>
          {#if bill}<Invoice {bill} {te} /><label>
              <input required type="checkbox" bind:checked={confirm} />
              {t('I confirm these packs, cuts and current prices', 'ప్యాక్‌లు, కట్‌లు, ధరలు నిర్ధారించాను')}
            </label>{/if}
          <button class="btn primaryBar" disabled={busy || !slot || !shop.enabled}>
            {bill
              ? t('Place order', 'ఆర్డర్ చేయండి') + ' · ' + money(bill.total)
              : t('Review order', 'ఆర్డర్ చూడండి')}
          </button>
        </form>{/if}{/if}
  {:else if tracking}
    {#each orders as o}
      {#if slug}
        <section class="panel">
          <h2>{label(o.status, te)}</h2>
          <p>{time(o.starts, te)}</p>
          {#each o.events as ev}<div class="between">
              {label(ev.status, te)}
              {ev.reason || ''}<small>{time(ev.created, te)}</small>
            </div>{/each}
        </section>
        <Invoice bill={o.snapshot} order={o} {te} />
        <div class="row noprint">
          <a href={url('orders/' + o.ref)}>{t('Track order', 'స్థితి చూడండి')}</a><a
            href={url('receipt/' + o.ref)}
          >
            {names.receipt}
          </a><button onclick={print}>{t('Print', 'ముద్రించండి')}</button>{@render support(o.ref)}
        </div>
      {:else}<a class="panel between" href={url('orders/' + o.ref)}>
          {o.ref} · {time(o.starts, te)} · {label(o.status, te)} <b>{money(o.total)}</b>
        </a>{/if}
      <button class="outline" onclick={() => reorder(o)}>
        {t('Reorder at current prices', 'ప్రస్తుత ధరలకు మళ్లీ ఆర్డర్')}
      </button>
      {#if slug}
        {#if ['placed', 'accepted'].includes(o.status)}<button
            onclick={() => {
              const reason = window.prompt(t('Reason for cancellation', 'రద్దు కారణం'))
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
            {t('Cancel order', 'రద్దు చేయండి')}
          </button>{/if}
        <div class="noprint">
          {#if ['delivered', 'collected'].includes(o.status)}
            {#each o.snapshot.items as item}<details class="panel">
                <summary>{t('Review', 'సమీక్ష')} · {t(item.name, item.te)}</summary>
                <form
                  class="stack"
                  onsubmit={preventDefault(() =>
                    run(async () => {
                      signed(
                        await api('review', { ref: o.ref, product: item.product, rating, body: review }),
                      )
                      success = t('Review saved', 'సమీక్ష నమోదైంది')
                      review = ''
                    }),
                  )}
                >
                  <label>
                    {t('Stars', 'రేటింగ్')}<input
                      type="number"
                      min="1"
                      max="5"
                      required
                      bind:value={rating}
                    />
                  </label><label>
                    {t('Review', 'సమీక్ష')}<textarea required bind:value={review}></textarea>
                  </label><button>{submit}</button>
                </form>
              </details>{/each}{/if}
          <p>{t(shop.policy, shop.policyTe)}</p>
          {@render issue(o)}
        </div>{/if}
    {:else}<p>{loaded ? t('No orders found', 'ఆర్డర్లు లేవు') : t('Loading…', 'లోడ్ అవుతోంది…')}</p>{/each}
    {#if offset}<button
        onclick={() => {
          offset -= 200
          run(loadOrders)
        }}
      >
        ←
      </button>{/if}{#if orders.length === 200}<button
        onclick={() => {
          offset += 200
          run(loadOrders)
        }}
      >
        →
      </button>{/if}
  {/if}
{/if}
{#if error}<p role="alert" class="warn">{error} <a href={url('help')}>{names.help}</a></p>{/if}
{#snippet support(ref = '')}{#if shop.phone}<a href={'tel:+91' + shop.phone}>
      {t('Call', 'కాల్')} +91 {shop.phone}
    </a>
    · <a href={'https://wa.me/91' + shop.phone + (ref ? '?text=' + ref : '')}>WhatsApp</a>{/if}{/snippet}
{#snippet issue(o?: Order)}
  <form class="panel stack" onsubmit={preventDefault(() => ticket(o?.ref))}>
    <label>
      {t('Request', 'అభ్యర్థన')}<select bind:value={kind}>
        <option value="issue">{t('Report issue', 'సమస్య')}</option>{#if o}<option value="cancel">
            {t('Request cancellation', 'రద్దు కోరండి')}
          </option><option value="refund">{t('Request refund', 'డబ్బు వాపసు')}</option>{:else}<option
            value="access"
          >
            {t('Access my data', 'నా వివరాలు')}
          </option><option value="correct">{t('Correct my data', 'వివరాలు సవరించు')}</option><option
            value="delete"
          >
            {t('Deletion request', 'వివరాలు తొలగించు')}
          </option>{/if}
      </select>
    </label><label>{t('Details', 'వివరాలు')}<textarea required bind:value={body}></textarea></label><button
      class="btn"
    >
      {t('Send to shop', 'దుకాణానికి పంపండి')}
    </button>
  </form>
  {#each me?.tickets.filter((s) => (o ? s.sale === o.id : !s.sale)) || [] as s}<p class="notice">
      {s.body} · {s.resolution || t('Pending', 'పరిష్కారం కోసం వేచి ఉంది')}
    </p>{/each}
{/snippet}
