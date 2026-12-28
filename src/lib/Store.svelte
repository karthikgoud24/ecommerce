<script lang="ts">
  import { goto } from '$app/navigation'
  import ThemeToggle from './ThemeToggle.svelte'
  import { untrack } from 'svelte'
  import { preventDefault } from 'svelte/legacy'

  import { onMount } from 'svelte'
  import {
    MapPin,
    Search,
    ShoppingBag,
    UserRound,
    ChevronDown,
    SlidersHorizontal,
    Heart,
    House,
    Store,
    ClipboardList,
    Clock3,
    Plus,
    Minus,
    ArrowRight,
    LayoutGrid,
    Fish,
    Waves,
    Shrimp,
    Utensils,
    Star,
    ArrowUpDown,
    X,
    Trash2,
    Check,
    ChevronRight,
  } from '@lucide/svelte'
  import type { PageData } from '../routes/[...path]/$types'
  import {
    api,
    label,
    time,
    weight,
    available,
    money,
    search,
    type Me,
    type Product,
    type Pack,
    type Bag,
  } from './model'
  import { explain } from './errors'
  import Personal from './Personal.svelte'
  import Meta from './Meta.svelte'
  interface Props {
    data: PageData
  }

  const { data }: Props = $props()
  const { db, route, slug, params, offline } = untrack(() => data)
  const { products, shop, zones } = db
  const url = (s = '') => '/' + s
  const names: Record<string, string> = {
    '': 'Home',
    shop: 'Shop',
    orders: 'Orders',
    account: 'Account',
    cart: 'Cart',
    delivery: 'Delivery areas',
    help: 'Help',
    about: 'About us',
    contact: 'Contact',
    policies: 'Policies',
    login: 'Sign in',
    checkout: 'Checkout',
    addresses: 'Saved addresses',
    favourites: 'Favourites',
    profile: 'Profile',
    confirmation: 'Order details',
    receipt: 'Receipt',
  }
  const cat = route === 'category' ? db.categories.find((c) => c.id === slug) : undefined
  const product = route === 'product' ? products.find((p) => p.slug === slug) : undefined
  const categories = db.categories.filter((c) => products.some((p) => p.categories.includes(c.id)))
  const icons = [Waves, Fish, Shrimp, Utensils, Star]
  const list = ['', 'category', 'shop', 'search', 'favourites'].includes(route)
  const heading = product
    ? product.name
    : cat
      ? cat.name
      : route === ''
        ? 'Today’s catch'
        : route === 'search'
          ? 'Search results'
          : names[route]
  const privateRoute = [
    'account',
    'orders',
    'checkout',
    'confirmation',
    'addresses',
    'profile',
    'receipt',
    'favourites',
  ].includes(route)
  const isCart = route === 'cart'
  const home = route === ''
  const detail = !!product && route === 'product'
  const indexable = [
    '',
    'shop',
    'category',
    'product',
    'delivery',
    'help',
    'about',
    'policies',
    'contact',
  ].includes(route)
  let me: Me | null = $state(null),
    loaded = $state(false),
    busy = $state(false),
    error = $state(''),
    notice = $state(''),
    cart: Bag = $state({}),
    saved: Bag = $state({}),
    undo: Bag | null = $state(null),
    area = $state(''),
    q = $state(params.q || ''),
    avail = $state(params.avail === 'yes'),
    cut = $state(params.cut || ''),
    price = $state(Number(params.price) || 0),
    sort = $state(params.sort || ''),
    suggest = $state(false)
  let filters: HTMLDialogElement, locationSheet: HTMLDialogElement, query: HTMLInputElement
  let draft = $state({ avail: false, cut: '', price: 0 })
  function openFilters() {
    draft = { avail, cut, price }
    filters.showModal()
  }
  function applyFilters() {
    ;({ avail, cut, price } = draft)
    refresh()
  }
  let gallery = $state(0),
    qty = $state(1)
  const photoCredit = $derived(
    product?.photoCredits?.find((credit) => credit.src === product?.photos[gallery]?.src),
  )
  const samplePrice = (p: Product) => p.tags?.split(',').some((tag) => tag.trim() === 'sample')
  let selected = $state(
    product?.packs.find((v) => v.id === params.edit) ||
      product?.packs.find((v) => v.id === params.pack && available(product, v)) ||
      product?.packs.find((v) => available(product, v)) ||
      product?.packs[0],
  )
  function fallback(node: HTMLImageElement) {
    function replace() {
      node.srcset = ''
      node.src = '/fish.svg'
    }
    if (node.complete && !node.naturalWidth) replace()
    else node.addEventListener('error', replace, { once: true })
    return () => node.removeEventListener('error', replace)
  }
  const pics = (p: Product) => p.photos[0]?.src || '/fish.svg'
  const matches = (v: Pack) => (!cut || cut === v.cut) && (!price || v.price + v.fee <= price)
  const current = (p: Product) =>
    p.packs.find((v) => available(p, v) && matches(v)) || p.packs.find(matches) || p.packs[0]
  const packPrice = (p: Product) => current(p).price + current(p).fee
  const flat = products.flatMap((p) => p.packs.map((v) => ({ p, v })))
  const rows = (bag: Bag) =>
    Object.entries(bag).map(([id, n]) => ({ id, n, entry: flat.find((f) => f.v.id === id) }))
  const lines = $derived(rows(cart))
  const count = $derived(lines.reduce((a, b) => a + b.n, 0))
  const subtotal = $derived(lines.reduce((a, b) => a + b.n * (b.entry?.v.price || 0), 0))
  const prep = $derived(lines.reduce((a, b) => a + b.n * (b.entry?.v.fee || 0), 0))
  const invalid = $derived(
    lines.some(
      ({ entry, n }) =>
        !entry ||
        !available(entry.p, entry.v) ||
        lines
          .filter((x) => x.entry?.p.id === entry.p.id)
          .reduce((s, x) => s + x.n * (x.entry?.v.raw || 0), 0) > entry.p.stock ||
        n > 20,
    ),
  )
  const zone = $derived(
    zones.find((z) => z.id === area && !z.paused) ||
      zones.find((z) => !z.paused && !z.pickup) ||
      zones.find((z) => !z.paused),
  )
  const earliest = $derived(zone?.slots[0])
  const filtered = $derived(
    products
      .filter(
        (p) =>
          (!cat || p.categories.includes(cat.id)) &&
          (route !== 'favourites' || me?.favourites.includes(p.id)) &&
          search(p, q) &&
          p.packs.some((v) => (!avail || available(p, v)) && matches(v)),
      )
      .sort((a, b) =>
        sort === 'popular'
          ? b.hits - a.hits
          : sort === 'low' || sort === 'high'
            ? (packPrice(a) - packPrice(b)) * (sort === 'low' ? 1 : -1)
            : 0,
      ),
  )
  let coupon = $state(params.coupon || '')
  const deal = $derived(db.coupons.find((c) => c.code === coupon))
  const eligible = $derived(
    lines.reduce(
      (s, x) =>
        s +
        (x.entry && (!deal?.products.length || deal.products.includes(x.entry.p.id))
          ? x.n * x.entry.v.price
          : 0),
      0,
    ),
  )
  const discount = $derived(
    deal && subtotal >= deal.minimum && eligible
      ? Math.min(
          deal.cap,
          eligible,
          deal.type === 'flat'
            ? deal.amount
            : deal.type === 'percent'
              ? Math.floor((eligible * deal.amount + 5000) / 10000)
              : 0,
        )
      : 0,
  )
  const shipping = $derived(
    !zone ||
      zone.pickup ||
      subtotal >= zone.free ||
      (deal?.type === 'delivery' && eligible && subtotal >= deal.minimum)
      ? 0
      : zone.fee,
  )
  const tax = $derived(Math.floor(((subtotal + prep - discount) * shop.tax + 5000) / 10000) || 0)
  let timer: ReturnType<typeof setTimeout>
  function update() {
    const path = list ? data.path : url('search')
    const u = new URL(path, location.origin)
    for (const [k, v] of Object.entries({ q, sort, cut, avail: avail ? 'yes' : '', price: price || '' }))
      if (v) u.searchParams.set(k, String(v))
    return u.pathname + u.search
  }
  function refresh() {
    if (list) void goto(update(), { shallow: true, replace: true })
  }
  function chooseZone(id: string) {
    area = id
    localStorage.setItem('area', id)
    locationSheet.close()
  }
  function signed(result: Me) {
    me = result
    cart = result.cart
    saved = result.saved
  }
  onMount(() => {
    void (async () => {
      try {
        area = localStorage.getItem('area') || ''
        const guest = JSON.parse(localStorage.getItem('bag') || 'null')
        if (guest) {
          cart = guest.items
          saved = guest.saved
        }
        let user = await api<Me | null>('me')
        if (user && guest) {
          user = await api('merge', guest)
          localStorage.removeItem('bag')
          notice = 'Cart combined. Check quantities and current prices.'
        }
        if (user) signed(user)
        if (params.edit) qty = cart[params.edit] || 1
      } catch (e) {
        error = explain(e)
      }
      loaded = true
    })()
    const offline = () => (error = 'Offline. Your cart is kept.')
    window.addEventListener('offline', offline)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('offline', offline)
    }
  })
  async function save(items: Bag, later = saved) {
    if (!loaded || busy) return false
    busy = true
    error = ''
    notice = ''
    try {
      if (me) signed(await api('cart', { items, saved: later }))
      else {
        localStorage.setItem('bag', JSON.stringify({ items, saved: later, id: crypto.randomUUID() }))
        cart = items
        saved = later
      }
      undo = null
      return true
    } catch (e) {
      error = explain(e)
      return false
    } finally {
      busy = false
    }
  }
  function limit(p: Product, v: Pack, editing = false) {
    const used = lines.reduce(
      (sum, line) =>
        sum +
        (line.entry?.p.id === p.id && line.id !== (editing ? params.edit : v.id)
          ? line.n * line.entry.v.raw
          : 0),
      0,
    )
    const existing = editing && params.edit !== v.id ? cart[v.id] || 0 : 0
    return Math.max(0, Math.min(20 - existing, Math.floor((p.stock - used) / v.raw)))
  }
  const maxQty = $derived(product && selected ? limit(product, selected, true) : 0)
  $effect(() => {
    if (loaded && qty > Math.max(1, maxQty)) qty = Math.max(1, maxQty)
  })
  async function add(v: Pack, n = 1) {
    const next = { ...cart }
    const p = flat.find((entry) => entry.v.id === v.id)?.p
    const editing = detail && product?.id === p?.id
    if (editing && params.edit && product?.packs.some((pack) => pack.id === params.edit))
      delete next[params.edit]
    if (!p || (editing ? n : n + (next[v.id] || 0)) > limit(p, v, editing)) {
      error = 'No more packs available. Review your cart.'
      document.querySelector('main')?.scrollIntoView()
      return
    }
    next[v.id] = (next[v.id] || 0) + n
    if (next[v.id] > 20) {
      error = 'Maximum 20 packs'
      return
    }
    if (await save(next)) {
      if (editing) location.assign(url('cart'))
      else notice = 'Added to cart'
    }
  }
  async function change(id: string, n: number, later = false) {
    const next = { ...cart }
    const previous = cart
    if (!n) {
      delete next[id]
    } else next[id] = n
    if (later && (saved[id] || 0) + cart[id] > 20) {
      error = 'You can save up to 20 of each pack.'
      return
    }
    if (await save(next, later ? { ...saved, [id]: (saved[id] || 0) + cart[id] } : saved)) {
      if (!n && !later) undo = previous
    }
  }
  async function heart(p: Product) {
    if (!me) {
      location.assign(url('login') + '?next=' + encodeURIComponent(data.path))
      return
    }
    try {
      me = await api('favourite', { id: p.id, on: !me.favourites.includes(p.id) })
    } catch (e) {
      error = explain(e)
    }
  }
  const next = () => url('checkout') + (coupon ? '?coupon=' + encodeURIComponent(coupon) : '')
</script>

<Meta {data} {heading} {product} {indexable} />
<div class="storefront" data-sveltekit-reload>
  <a class="skip" href="#main">Skip to menu</a>
  <header>
    <div class="wrap mast">
      <a class="brand" href={url()}>
        <img src={shop.logo || '/fish.svg'} alt="" width="58" height="44" /><span>{shop.name}</span>
      </a>
      <button class="location" onclick={() => locationSheet.showModal()}>
        <MapPin size={21} /><span>
          <small>{zone?.pickup ? 'Pickup at' : 'Deliver to'}</small><b>{zone?.name || 'Choose area'}</b>
        </span><ChevronDown size={16} />
      </button>
      <form
        class="search"
        onfocusout={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) suggest = false
        }}
        action={url('search')}
        onsubmit={preventDefault(() => location.assign(update()))}
      >
        <Search size={21} /><input
          bind:this={query}
          aria-label="Search fish"
          placeholder="Search fish, prawns, cuts…"
          name="q"
          bind:value={q}
          oninput={() => {
            suggest = true
            clearTimeout(timer)
            timer = setTimeout(refresh, 260)
          }}
          onkeydown={(e) => {
            if (e.key === 'Escape') suggest = false
          }}
        />
        {#if q}<button
            type="button"
            aria-label="Clear search"
            onclick={() => {
              q = ''
              refresh()
              query.focus()
            }}
          >
            <X size={18} />
          </button>{/if}
        {#if suggest && q}<div class="suggestions">
            {#each products.filter((p) => search(p, q)).slice(0, 4) as p}<a
                href={url('product/' + p.slug)}
              >
                {p.name}
              </a>{:else}<span>Try another name</span>{/each}
          </div>{/if}
      </form>
      <ThemeToggle />
      <a class="user desktop" href={url(me ? 'account' : 'login')}>
        <UserRound size={22} />{me ? names.account : names.login}
      </a>
      <a class="basket" aria-label={names.cart + ' ' + count} href={url('cart')}>
        <ShoppingBag size={20} /><span class="desktop">{names.cart}</span><b>{count}</b>
      </a>
    </div>
  </header>
  <main id="main" class={['wrap', { smallPage: !list && !detail }]}>
    {#if !home}<nav class="crumb">
        <a href={url()}>{names['']}</a><ChevronRight size={14} />{#if detail || cat}<a
            href={url('shop')}
          >
            {names.shop}
          </a><ChevronRight size={14} />{/if}{heading}
      </nav>{/if}
    {#if error}<p class="warn" role="alert">
        {error} <button onclick={() => location.reload()}>Retry</button>
      </p>{/if}
    <div role="status" class={[{ notice: notice }]}>{notice}</div>
    {#if offline}<h1>Menu temporarily unavailable</h1>
      <button class="btn" onclick={() => location.reload()}>Try again</button>
    {:else if privateRoute && !me}
      {#if loaded}<h1>{names.login}</h1>
        <a
          class="btn"
          href={url('login') +
            '?next=' +
            encodeURIComponent(data.path + (coupon ? '?coupon=' + coupon : ''))}
        >
          Sign in to continue
        </a>{:else}<p role="status">Loading…</p>{/if}
    {:else if list}
      {#if home}
        <section class="banner">
          <img
            src={shop.hero || '/lake-820.webp'}
            srcset={shop.hero ? undefined : '/lake-820.webp 820w, /lake-1640.webp 1640w'}
            sizes="(max-width:700px) 360px, 780px"
            alt=""
            width="820"
            height="188"
          />
          <div>
            <h1>{heading}</h1>
            {#if shop.enabled && earliest}<p>
                <Clock3 size={17} />{zone?.pickup ? 'Next pickup' : 'Next delivery'}
                <strong>{time(earliest)}</strong>
              </p>{:else}<p>
                Ordering paused
                {shop.hours || ''}
              </p>{/if}
          </div>
        </section>
        {#if shop.announcement}<p class="notice">{shop.announcement}</p>{/if}
      {:else}<h1>{heading}</h1>
        {#if cat}<p>{cat.description || ''}</p>{/if}{/if}
      <div class="toolrow">
        <nav class="chips" aria-label="Categories">
          <a class={[{ active: !cat }]} href={url()}><LayoutGrid size={18} />All</a>
          {#each categories as c, i}{const SvelteComponent = $derived(icons[i] || Fish)}
            <a class={[{ active: cat?.id === c.id }]} href={url('category/' + c.id)}>
              <SvelteComponent size={20} />{c.name}
            </a>{/each}
        </nav>
        <button class="filter" disabled={!loaded} onclick={openFilters}>
          <SlidersHorizontal size={18} />Filters{avail || price || cut ? ' •' : ''}
        </button>
        <label class="sorting">
          <ArrowUpDown size={17} /><select
            aria-label="Sort"
            bind:value={sort}
            onchange={() => setTimeout(refresh)}
          >
            <option value="">Sort by</option><option value="popular"> Popular </option><option
              value="low"
            >
              Price ↑
            </option><option value="high"> Price ↓ </option>
          </select>
        </label>
      </div>
      {#if filtered.length}<div class="gridMenu">
          {#each filtered as p, i}{@render card(p, i < 2)}{/each}
        </div>
      {:else}<div class="panel">
          <h2>No matches yet</h2>
          <a href={url()}>Clear filters and browse all</a>
        </div>{/if}
    {:else if product && selected}
      <div class="detail">
        <div>
          <img
            class="heroPhoto"
            {@attach fallback}
            src={product.photos[gallery]?.src || '/fish.svg'}
            alt={product.photos[gallery]?.alt || product.name}
            width="650"
            height="495"
            fetchpriority="high"
          />
          {#if photoCredit}
            <small class="photoCredit">
              Reference photo by
              <a
                href={'https://commons.wikimedia.org/wiki/File:' +
                  encodeURIComponent(photoCredit.commonsFile)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {photoCredit.author}
              </a>
              · Cropped ·
              <a
                href={'https://creativecommons.org/licenses/' + photoCredit.license + '/4.0/'}
                target="_blank"
                rel="noopener noreferrer"
              >
                CC {photoCredit.license.toUpperCase()} 4.0
              </a>
            </small>
          {/if}
          {#if product.photos.length > 1}<div class="row">
              {#each product.photos as ph, i}<button onclick={() => (gallery = i)}>
                  <img src={ph.src} alt={ph.alt} width="64" />
                </button>{/each}
            </div>{/if}
        </div>
        <section class="stack">
          <div class="between">
            <h1>{heading}</h1>
            {@render favourite(product)}
          </div>
          <span>
            {available(product, selected) ? 'In stock' : 'Sold out'}
          </span>
          <p>{product.description}</p>
          <h2>Choose pack</h2>
          <div class="choices">
            {#each product.packs.filter((v, i, a) => a.findIndex((w) => w.weight === v.weight && w.basis === v.basis) === i) as v}
              <button
                class={[{ chosen: selected?.weight === v.weight && selected?.basis === v.basis }]}
                aria-pressed={selected?.weight === v.weight && selected?.basis === v.basis}
                disabled={!loaded ||
                  !product.packs.some(
                    (w) => w.weight === v.weight && w.basis === v.basis && available(product, w),
                  )}
                onclick={() =>
                  (selected =
                    product.packs.find(
                      (w) =>
                        w.cut === selected?.cut &&
                        w.weight === v.weight &&
                        w.basis === v.basis &&
                        available(product, w),
                    ) ||
                    product.packs.find(
                      (w) => w.weight === v.weight && w.basis === v.basis && available(product, w),
                    ) ||
                    v)}
              >
                {weight(v)} · {label(v.basis)}
              </button>{/each}
          </div>
          <h2>Choose cut</h2>
          <div class="choices">
            {#each product.packs.filter((v) => v.weight === selected?.weight && v.basis === selected?.basis) as v}<button
                class={[{ chosen: selected.id === v.id }]}
                aria-pressed={selected.id === v.id}
                disabled={!loaded || !available(product, v)}
                onclick={() => (selected = v)}
              >
                {label(v.cut)}
                {v.details}
                {v.fee ? ' + ' + money(v.fee) : ''}
              </button>{/each}
          </div>
          <p>
            {#if samplePrice(product)}Sample price ·
            {/if}{money(selected.price + selected.fee)} / {weight(selected)} · {label(
              selected?.basis,
            )}{#if selected.yield_g}
              · Estimated yield {selected.yield_g} g{/if}
          </p>
          {#if earliest}<p>Earliest slot · {time(earliest)}</p>{/if}
          {#if product.source}<p>{product.source}</p>{/if}
          <a href={url('policies')}>{names.policies}</a>
          <div class="purchase">
            {@render step(qty, (n) => (qty = n), maxQty)}<button
              class="btn grow"
              disabled={!loaded || busy || !maxQty || !available(product, selected)}
              onclick={() => selected && add(selected, qty)}
            >
              {#if !available(product, selected)}Sold out{:else if !maxQty}Cart limit reached{:else}
                {params.edit ? 'Update cart' : 'Add to cart'} · {money(
                  (selected.price + selected.fee) * qty,
                )}
              {/if}
            </button>
          </div>
        </section>
      </div>
      {#if product.reviews.length}<h2>Verified buyers</h2>
        {#each product.reviews as review}<p>★ {review.rating} · {review.body}</p>{/each}{/if}
      {#if products.some((p) => p !== product && available(p))}
        <h2 class="sectionTitle">You may also like</h2>
        <div class="gridMenu">
          {#each products.filter((p) => p !== product && available(p)).slice(0, 4) as p}{@render card(
              p,
              false,
            )}{/each}
        </div>
      {/if}
    {:else if isCart}
      <h1>{heading}</h1>
      {#if undo}<button
          class="notice"
          onclick={() => {
            if (undo) save(undo)
            undo = null
          }}
        >
          Removed · Undo
        </button>{/if}
      {#if !loaded}<p role="status">Loading cart…</p>
      {:else if count}
        {#each lines as line}
          {const f = $derived(line.entry)}
          <div class="panel cartLine">
            {#if f}<img src={pics(f.p)} alt="" width="96" />
              <div class="grow">
                <h2>{f.p.name}</h2>
                <p>{weight(f.v)} · {label(f.v.basis)} · {label(f.v.cut)} {f.v.details}</p>
                <strong>{money((f.v.price + f.v.fee) * line.n)}</strong>
                {#if line.n > 1}<small> · {money(f.v.price + f.v.fee)} each</small>{/if}
                <div class="row">
                  <a href={url('product/' + f.p.slug) + '?edit=' + line.id}> Edit cut </a><button
                    onclick={() => change(line.id, 0, true)}
                  >
                    Save for later
                  </button>
                </div>
              </div>
              {@render step(line.n, (n) => change(line.id, n), limit(f.p, f.v))}{:else}Unavailable item{/if}
            <button class="icon" aria-label="Remove" onclick={() => change(line.id, 0)}>
              <Trash2 size={19} />
            </button>
          </div>
        {/each}
        {#if invalid}<p class="warn">{explain('STOCK')}</p>{/if}
        <section class="panel stack">
          {#if zone && !zone.pickup && subtotal < zone.free}<span>
              {money(zone.free - subtotal)}
              more for free delivery
            </span><progress max={zone.free} value={subtotal}></progress>{/if}
          <label>
            Coupon<select bind:value={coupon}>
              <option value="">No coupon</option>{#each db.coupons as c}<option value={c.code}>
                  {c.code} · Minimum
                  {money(c.minimum)}
                </option>{/each}
            </select>
          </label>
          {@render amount('Items', subtotal)}{@render amount('Preparation', prep)}{@render amount(
            'Discount',
            -discount,
          )}{@render amount('Delivery', shipping)}{@render amount('Tax', tax)}
          <strong>
            {@render amount('Estimated total', subtotal + prep - discount + shipping + tax)}
          </strong>
        </section>
        {#if shop.enabled}<a
            class={['btn primaryBar', { disabled: invalid || busy }]}
            aria-disabled={invalid || busy}
            href={invalid || busy
              ? undefined
              : me
                ? next()
                : url('login') + '?next=' + encodeURIComponent(next())}
          >
            {names.checkout}<ArrowRight size={20} />
          </a>{:else}<p>{explain('CLOSED')}</p>{/if}
      {:else}<p>Your cart is empty.</p>
        <a href={url()} class="btn">{names.shop}</a>{/if}
      {#each rows(saved) as s}{#if s.entry}<div class="panel between">
            <span>
              {s.entry.p.name} × {s.n}<br /><small>{weight(s.entry.v)} · {label(s.entry.v.cut)}</small>
            </span><button
              disabled={busy}
              onclick={() => {
                const rest = { ...saved }
                delete rest[s.id]
                const total = (cart[s.id] || 0) + s.n
                if (
                  !s.entry ||
                  !available(s.entry.p, s.entry.v) ||
                  total > limit(s.entry.p, s.entry.v)
                ) {
                  error = 'Not enough stock to move these packs into your cart.'
                  document.querySelector('main')?.scrollIntoView()
                  return
                }
                save({ ...cart, [s.id]: total }, rest)
              }}
            >
              Move to cart
            </button>
          </div>{/if}{/each}
    {:else}
      <Personal {data} {names} {heading} {url} {me} {signed} {cart} {area} {chooseZone} />
    {/if}
  </main>
  <footer class="wrap">
    <div class="choices">
      <a href="/policies#privacy">Privacy</a><a href="/policies#terms">Terms</a><a
        href="/policies#refunds"
      >
        Cancellation and refunds
      </a><a href="/policies#shipping">Shipping</a>
    </div>
    <div class="choices">
      {#each ['delivery', 'about', 'contact', 'help', 'policies'] as s}<a href={url(s)}>
          {names[s]}
        </a>{/each}
    </div>
    {#if import.meta.env.DEV && data.local}<small>
        Local preview · Illustrative images and sample menu
      </small>{/if}
  </footer>
  {#if !detail && !isCart && route !== 'checkout' && route !== 'login'}
    {#if count && list}<a class="stickyCart btn" href={url('cart')}>
        {count} · {money(subtotal + prep)} <span>View cart →</span>
      </a>
    {/if}
    <nav class="bottom" aria-label="Main navigation">
      {#each ['', 'shop', 'orders', 'account'] as key, i}{const SvelteComponent_1 = $derived(
          [House, Store, ClipboardList, UserRound][i],
        )}
        <a class={[{ current: route === key }]} href={url(key)}>
          <SvelteComponent_1 size={21} />{names[key]}
        </a>{/each}
    </nav>{/if}
  <dialog bind:this={filters}>
    <form method="dialog" class="stack" onsubmit={applyFilters}>
      <div class="between">
        <h2>Filters</h2>
        <button type="button" aria-label="Close" onclick={() => filters.close()}><X /></button>
      </div>
      <label><input type="checkbox" bind:checked={draft.avail} /> In stock only</label>
      <label>
        Cut<select bind:value={draft.cut}>
          <option value="">
            Any
          </option>{#each ['whole', 'cleaned', 'curry', 'fry', 'boneless'] as k}<option value={k}>
              {label(k)}
            </option>{/each}
        </select>
      </label>
      <label>
        Max pack price<select bind:value={draft.price}>
          <option value={0}>Any</option>{#each [15000, 25000, 50000, 100000] as n}<option value={n}>
              {money(n)}
            </option>{/each}
        </select>
      </label>
      <button class="btn">Apply</button>
      <button type="button" onclick={() => (draft = { avail: false, cut: '', price: 0 })}>
        Reset filters
      </button>
    </form>
  </dialog>
  <dialog bind:this={locationSheet}>
    <div class="stack">
      <div class="between">
        <h2>{names.delivery}</h2>
        <button aria-label="Close" onclick={() => locationSheet.close()}><X /></button>
      </div>
      {#each zones as z}<button
          class="between panel"
          disabled={z.paused}
          onclick={() => chooseZone(z.id)}
        >
          <span>
            {z.name}
            {z.pin} · {z.paused ? 'Paused' : z.pickup || !z.fee ? 'Free' : money(z.fee)}
          </span>
          {#if zone === z}<Check />{/if}
        </button>{/each}
      <a href={url('addresses')}>{names.addresses}</a>
    </div>
  </dialog>
</div>
{#snippet favourite(p: Product)}<button
    class="heart icon"
    aria-label={names.favourites + ' ' + p.name}
    aria-pressed={!!me?.favourites.includes(p.id)}
    onclick={() => heart(p)}
  >
    <Heart size={19} fill={me?.favourites.includes(p.id) ? 'currentColor' : 'none'} />
  </button>{/snippet}
{#snippet card(p: Product, priority: boolean)}
  {const v = $derived(current(p))}{const href = $derived(
    url('product/' + p.slug) + (cut || price ? '?pack=' + encodeURIComponent(v.id) : ''),
  )}
  <article class="card">
    <a class="photo" {href}>
      <img
        src={pics(p)}
        srcset={pics(p).includes('/demo/')
          ? pics(p).replace('.webp', '-sm.webp') + ' 320w, ' + pics(p) + ' 576w'
          : undefined}
        sizes="(max-width:700px) 41vw, 300px"
        width="576"
        height="440"
        loading={priority ? 'eager' : 'lazy'}
        fetchpriority={priority ? 'high' : 'auto'}
        alt={p.photos[0]?.alt || p.name}
        {@attach fallback}
      />
    </a>
    {@render favourite(p)}
    <div class="cardBody">
      <div class="between">
        <h2><a {href}>{p.name}</a></h2>
        <span class={['stock', { out: !available(p, v) }]}>
          {available(p, v) ? 'In stock' : 'Sold out'}
        </span>
      </div>
      <div class="price"><strong>{money(v.price + v.fee)}</strong> / {weight(v)}</div>
      <small>
        {label(v.basis)}{#if samplePrice(p)}
          · Sample price{/if}
      </small>
      {#if !available(p, v)}<button disabled class="outline">Sold out</button>
      {:else if p.packs.length > 1}<a class="outline" {href}>
          {p.packs.some((w) => w.cut !== v.cut) ? 'Choose cut' : 'Choose pack'}<Plus size={18} />
        </a>
      {:else}<button class="outline" onclick={() => add(v)} disabled={busy || !loaded}>
          Add<Plus size={18} />
        </button>{/if}
    </div>
  </article>
{/snippet}
{#snippet amount(s: string, n: number)}<div class="between">
    {s}<span>{n < 0 ? '−' : ''}{money(Math.abs(n))}</span>
  </div>{/snippet}
{#snippet step(n: number, set: (n: number) => void, max: number)}<div class="step">
    <button aria-label="Fewer" disabled={!loaded || n <= 1 || busy} onclick={() => set(n - 1)}>
      <Minus size={16} />
    </button>{n}<button
      aria-label="More"
      disabled={!loaded || n >= max || busy}
      onclick={() => set(n + 1)}
    >
      <Plus size={16} />
    </button>
  </div>{/snippet}
