<script lang="ts">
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
    type Named,
  } from './model'
  import { explain } from './i18n'
  import Personal from './Personal.svelte'
  import Meta from './Meta.svelte'
  interface Props {
    data: PageData
  }

  const { data }: Props = $props()
  const { db, route, slug, te, prefix, params, offline } = untrack(() => data)
  const { products, shop, zones } = db
  const t = (a: string, b: string) => (te ? b : a)
  const name = (a: Named) => t(a.name, a.te)
  const l = (s: string) => label(s, te)
  const url = (s = '') => prefix + (s ? '/' + s : prefix ? '' : '/')
  const names: Record<string, string> = {
    '': t('Home', 'హోమ్'),
    shop: t('Shop', 'చేపలు'),
    orders: t('Orders', 'ఆర్డర్లు'),
    account: t('Account', 'ఖాతా'),
    cart: t('Cart', 'కార్ట్'),
    delivery: t('Delivery areas', 'డెలివరీ ప్రాంతాలు'),
    help: t('Help', 'సహాయం'),
    about: t('About us', 'మా గురించి'),
    contact: t('Contact', 'సంప్రదించండి'),
    policies: t('Policies', 'నియమాలు'),
    login: t('Sign in', 'లాగిన్'),
    checkout: t('Checkout', 'ఆర్డర్ వివరాలు'),
    addresses: t('Saved addresses', 'చిరునామాలు'),
    favourites: t('Favourites', 'ఇష్టమైనవి'),
    profile: t('Profile', 'ప్రొఫైల్'),
    confirmation: t('Order confirmed', 'ఆర్డర్ నిర్ధారించాం'),
    receipt: t('Receipt', 'రసీదు'),
  }
  const cat = route === 'category' ? db.categories.find((c) => c.id === slug) : undefined
  const product = route === 'product' ? products.find((p) => p.slug === slug) : undefined
  const categories = db.categories.filter((c) => products.some((p) => p.categories.includes(c.id)))
  const icons = [Waves, Fish, Shrimp, Utensils, Star]
  const list = ['', 'category', 'shop', 'search', 'favourites'].includes(route)
  const heading = product
    ? name(product)
    : cat
      ? name(cat)
      : route === ''
        ? t('Today’s catch', 'ఈ రోజు చేపలు')
        : route === 'search'
          ? t('Search results', 'వెతికిన ఫలితాలు')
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
  let gallery = $state(0),
    qty = $state(1)
  let selected = $state(
    product?.packs.find((v) => v.id === params.edit) ||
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
  const current = (p: Product) =>
    p.packs.find((v) => available(p, v) && (!cut || cut === v.cut)) ||
    p.packs.find((v) => !cut || cut === v.cut) ||
    p.packs[0]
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
    zones.find((z) => z.id === area) || zones.find((z) => !z.paused && !z.pickup) || zones[0],
  )
  const earliest = $derived(zone?.slots[0])
  const filtered = $derived(
    products
      .filter(
        (p) =>
          (!cat || p.categories.includes(cat.id)) &&
          (route !== 'favourites' || me?.favourites.includes(p.id)) &&
          search(p, q) &&
          p.packs.some(
            (v) =>
              (!avail || available(p, v)) &&
              (!cut || cut === v.cut) &&
              (!price || v.price + v.fee <= price),
          ),
      )
      .sort((a, b) =>
        sort === 'popular'
          ? b.hits - a.hits
          : sort === 'low' || sort === 'high'
            ? (current(a).price - current(b).price) * (sort === 'low' ? 1 : -1)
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
    const path = list && route !== 'favourites' ? url(route + (cat ? '/' + cat.id : '')) : url('search')
    const u = new URL(path, location.origin)
    for (const [k, v] of Object.entries({ q, sort, cut, avail: avail ? 'yes' : '', price: price || '' }))
      if (v) u.searchParams.set(k, String(v))
    return u.pathname + u.search
  }
  function refresh() {
    if (list) history.replaceState(history.state, '', update())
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
          notice = t(
            'Cart combined. Check quantities and current prices.',
            'కార్ట్ కలిపాం. ధరలు, పరిమాణం చూడండి.',
          )
        }
        if (user) signed(user)
        if (params.edit) qty = cart[params.edit] || 1
      } catch (e) {
        error = explain(e, t)
      }
      loaded = true
    })()
    const offline = () => (error = t('Offline. Your cart is kept.', 'ఇంటర్నెట్ లేదు. కార్ట్ భద్రంగా ఉంది.'))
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
      return true
    } catch (e) {
      error = explain(e, t)
      return false
    } finally {
      busy = false
    }
  }
  async function add(v: Pack, n = 1) {
    const next = { ...cart }
    if (params.edit) delete next[params.edit]
    next[v.id] = (next[v.id] || 0) + n
    if (next[v.id] > 20) {
      error = t('Maximum 20 packs', 'గరిష్ఠంగా 20 ప్యాక్‌లు')
      return
    }
    if (await save(next)) {
      if (detail) location.assign(url('cart'))
      else notice = t('Added to cart', 'కార్ట్‌లో చేర్చాం')
    }
  }
  function change(id: string, n: number, later = false) {
    const next = { ...cart }
    if (!n) {
      undo = cart
      delete next[id]
    } else next[id] = n
    return save(next, later ? { ...saved, [id]: cart[id] } : saved)
  }
  async function heart(p: Product) {
    if (!me) {
      location.assign(url('login') + '?next=' + encodeURIComponent(data.path))
      return
    }
    try {
      me = await api('favourite', { id: p.id, on: !me.favourites.includes(p.id) })
    } catch (e) {
      error = explain(e, t)
    }
  }
  const next = () => url('checkout') + (coupon ? '?coupon=' + encodeURIComponent(coupon) : '')
</script>

<Meta {data} {heading} {product} {indexable} />
<div class="storefront" data-sveltekit-reload>
  <a class="skip" href="#main">{t('Skip to menu', 'జాబితాకు వెళ్లండి')}</a>
  <header>
    <div class="wrap mast">
      <a class="brand" href={url()}>
        <img src={shop.logo || '/fish.svg'} alt="" width="58" height="44" /><span>{name(shop)}</span>
      </a>
      <button class="location" onclick={() => locationSheet.showModal()}>
        <MapPin size={21} /><span>
          <small>{t('Deliver to', 'డెలివరీ')}</small><b>{zone?.name || t('Choose area', 'ప్రాంతం')}</b>
        </span><ChevronDown size={16} />
      </button>
      <form
        class="search"
        action={url('search')}
        onsubmit={preventDefault(() => location.assign(update()))}
      >
        <Search size={21} /><input
          bind:this={query}
          aria-label={t('Search fish', 'చేపలు వెతకండి')}
          placeholder={t('Search fish, prawns, cuts…', 'చేపలు, రొయ్యలు వెతకండి…')}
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
          onblur={() => setTimeout(() => (suggest = false), 220)}
        />
        {#if q}<button
            type="button"
            aria-label={t('Clear search', 'తొలగించు')}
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
                {name(p)} · {t(p.te, p.name)}
              </a>{:else}<span>{t('Try another name', 'మరో పేరు ప్రయత్నించండి')}</span>{/each}
          </div>{/if}
      </form>
      {#if shop.languages?.length > 1}<a
          class="lang"
          hreflang={te ? 'en-IN' : 'te-IN'}
          href={(te ? data.path.slice(3) || '/' : '/te' + (home ? '' : data.path)) +
            (Object.keys(params).length ? '?' + new URLSearchParams(params) : '')}
        >
          {t('తెలుగు', 'English')}
        </a>{/if}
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
        {error} <button onclick={() => location.reload()}>{t('Retry', 'మళ్లీ')}</button>
      </p>{/if}
    <div role="status" class={[{ notice: notice }]}>{notice}</div>
    {#if offline}<h1>{t('Menu temporarily unavailable', 'జాబితా అందుబాటులో లేదు')}</h1>
      <button class="btn" onclick={() => location.reload()}>{t('Try again', 'మళ్లీ ప్రయత్నించండి')}</button>
    {:else if privateRoute && !me}
      {#if loaded}<h1>{names.login}</h1>
        <a
          class="btn"
          href={url('login') +
            '?next=' +
            encodeURIComponent(data.path + (coupon ? '?coupon=' + coupon : ''))}
        >
          {t('Sign in to continue', 'కొనసాగడానికి లాగిన్ చేయండి')}
        </a>{:else}<p role="status">{t('Loading…', 'లోడ్ అవుతోంది…')}</p>{/if}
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
                <Clock3 size={17} />{zone.pickup
                  ? t('Next pickup', 'తీసుకునే సమయం')
                  : t('Next delivery', 'డెలివరీ')} <strong>{time(earliest, te)}</strong>
              </p>{:else}<p>
                {t('Ordering paused', 'ఆర్డర్లు నిలిపివేశాం')}
                {t(shop.hours, shop.hoursTe) || ''}
              </p>{/if}
          </div>
        </section>
        {#if shop.announcement}<p class="notice">{t(shop.announcement, shop.announcementTe)}</p>{/if}
      {:else}<h1>{heading}</h1>
        {#if cat}<p>{t(cat.description || '', cat.descriptionTe || '')}</p>{/if}{/if}
      <div class="toolrow">
        <nav class="chips" aria-label={t('Categories', 'రకాలు')}>
          <a class={[{ active: !cat }]} href={url()}><LayoutGrid size={18} />{t('All', 'అన్నీ')}</a>
          {#each categories as c, i}{const SvelteComponent = $derived(icons[i] || Fish)}
            <a class={[{ active: cat?.id === c.id }]} href={url('category/' + c.id)}>
              <SvelteComponent size={20} />{name(c)}
            </a>{/each}
        </nav>
        <button class="filter" onclick={() => filters.showModal()}>
          <SlidersHorizontal size={18} />{t('Filters', 'ఫిల్టర్లు')}{avail || price || cut ? ' •' : ''}
        </button>
        <label class="sorting">
          <ArrowUpDown size={17} /><select
            aria-label={t('Sort', 'క్రమం')}
            bind:value={sort}
            onchange={() => setTimeout(refresh)}
          >
            <option value="">{t('Sort by', 'క్రమం')}</option><option value="popular">
              {t('Popular', 'ప్రసిద్ధం')}
            </option><option value="low">{t('Price ↑', 'ధర ↑')}</option><option value="high">
              {t('Price ↓', 'ధర ↓')}
            </option>
          </select>
        </label>
      </div>
      {#if filtered.length}<div class="gridMenu">
          {#each filtered as p, i}{@render card(p, i === 0)}{/each}
        </div>
      {:else}<div class="panel">
          <h2>{t('No matches yet', 'ఫలితాలు లేవు')}</h2>
          <a href={url()}>{t('Clear filters and browse all', 'అన్ని చేపలు చూడండి')}</a>
        </div>{/if}
    {:else if product && selected}
      <div class="detail">
        <div>
          <img
            class="heroPhoto"
            {@attach fallback}
            src={product.photos[gallery]?.src || '/fish.svg'}
            alt={product.photos[gallery]?.alt || name(product)}
            width="650"
            height="495"
            fetchpriority="high"
          />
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
            {t(product.te, product.name)} · {available(product)
              ? t('In stock', 'అందుబాటులో ఉంది')
              : t('Sold out', 'అయిపోయింది')}
          </span>
          <p>{t(product.description, product.descriptionTe)}</p>
          <h2>{t('Choose pack', 'ప్యాక్ ఎంచుకోండి')}</h2>
          <div class="choices">
            {#each product.packs.filter((v, i, a) => a.findIndex((w) => w.weight === v.weight && w.basis === v.basis) === i) as v}
              <button
                class={[{ chosen: selected?.weight === v.weight && selected?.basis === v.basis }]}
                disabled={!loaded}
                onclick={() =>
                  (selected =
                    product.packs.find(
                      (w) => w.cut === selected?.cut && w.weight === v.weight && w.basis === v.basis,
                    ) || v)}
              >
                {weight(v, te)} · {l(v.basis)}
              </button>{/each}
          </div>
          <h2>{t('Choose cut', 'కట్ ఎంచుకోండి')}</h2>
          <div class="choices">
            {#each product.packs.filter((v) => v.weight === selected?.weight && v.basis === selected?.basis) as v}<button
                class={[{ chosen: selected.id === v.id }]}
                disabled={!loaded || !available(product, v)}
                onclick={() => (selected = v)}
              >
                {l(v.cut)}
                {v.details}
                {v.fee ? ' + ' + money(v.fee) : ''}
              </button>{/each}
          </div>
          <p>
            {money(selected.price)} / {weight(selected, te)} · {l(selected?.basis)}{#if selected.yield_g}
              · {t('Estimated yield', 'అంచనా బరువు')} {selected.yield_g} g{/if}
          </p>
          {#if earliest}<p>{t('Earliest slot', 'తొలి సమయం')} · {time(earliest, te)}</p>{/if}
          {#if product.source}<p>{product.source}</p>{/if}
          <a href={url('policies')}>{names.policies}</a>
          <div class="purchase">
            {@render step(
              qty,
              (n) => (qty = n),
              Math.min(20, Math.floor(product.stock / selected.raw)),
            )}<button
              class="btn grow"
              disabled={!loaded || busy || !available(product, selected)}
              onclick={() => selected && add(selected, qty)}
            >
              {params.edit ? t('Update cart', 'మార్చండి') : t('Add to cart', 'కార్ట్‌లో వేయండి')} · {money(
                (selected.price + selected.fee) * qty,
              )}
            </button>
          </div>
        </section>
      </div>
      {#if product.reviews.length}<h2>{t('Verified buyers', 'కొనుగోలుదారుల సమీక్షలు')}</h2>
        {#each product.reviews as review}<p>★ {review.rating} · {review.body}</p>{/each}{/if}
      <h2 class="sectionTitle">{t('You may also like', 'ఇవి కూడా చూడండి')}</h2>
      <div class="gridMenu">
        {#each products.filter((p) => p !== product && available(p)).slice(0, 4) as p}{@render card(
            p,
            false,
          )}{/each}
      </div>
    {:else if isCart}
      <h1>{heading}</h1>
      {#if undo}<button
          class="notice"
          onclick={() => {
            if (undo) save(undo)
            undo = null
          }}
        >
          {t('Removed · Undo', 'తీసివేశాం · వెనక్కి')}
        </button>{/if}
      {#if count}
        {#each lines as line}
          {const f = $derived(line.entry)}
          <div class="panel cartLine">
            {#if f}<img src={pics(f.p)} alt="" width="96" />
              <div class="grow">
                <h2>{name(f.p)}</h2>
                <p>{weight(f.v, te)} · {l(f.v.basis)} · {l(f.v.cut)} {f.v.details}</p>
                <strong>{money(f.v.price)} + {money(f.v.fee)}</strong>
                <div class="row">
                  <a href={url('product/' + f.p.slug) + '?edit=' + line.id}>
                    {t('Edit cut', 'మార్చండి')}
                  </a><button onclick={() => change(line.id, 0, true)}>
                    {t('Save for later', 'దాచండి')}
                  </button>
                </div>
              </div>
              {@render step(line.n, (n) => change(line.id, n), 20)}{:else}{t(
                'Unavailable item',
                'అందుబాటులో లేదు',
              )}{/if}
            <button class="icon" aria-label={t('Remove', 'తీసివేయండి')} onclick={() => change(line.id, 0)}>
              <Trash2 size={19} />
            </button>
          </div>
        {/each}
        {#if invalid}<p class="warn">{explain('STOCK', t)}</p>{/if}
        <section class="panel stack">
          {#if zone && !zone.pickup && subtotal < zone.free}<span>
              {money(zone.free - subtotal)}
              {t('more for free delivery', 'కలిపితే ఉచిత డెలివరీ')}
            </span><progress max={zone.free} value={subtotal}></progress>{/if}
          <label>
            {t('Coupon', 'కూపన్')}<select bind:value={coupon}>
              <option value="">{t('No coupon', 'వద్దు')}</option>{#each db.coupons as c}<option
                  value={c.code}
                >
                  {c.code} · {t('Minimum', 'కనీసం')}
                  {money(c.minimum)}
                </option>{/each}
            </select>
          </label>
          {@render amount(t('Items', 'వస్తువులు'), subtotal)}{@render amount(
            t('Preparation', 'తయారీ'),
            prep,
          )}{@render amount(t('Discount', 'తగ్గింపు'), -discount)}{@render amount(
            t('Delivery', 'డెలివరీ'),
            shipping,
          )}{@render amount(t('Tax', 'పన్ను'), tax)}
          <strong>
            {@render amount(
              t('Estimated total', 'అంచనా మొత్తం'),
              subtotal + prep - discount + shipping + tax,
            )}
          </strong>
        </section>
        {#if shop.enabled}<a
            class={['btn primaryBar', { disabled: invalid || busy }]}
            href={me ? next() : url('login') + '?next=' + encodeURIComponent(next())}
          >
            {names.checkout}<ArrowRight size={20} />
          </a>{:else}<p>{explain('CLOSED', t)}</p>{/if}
      {:else}<p>{t('Your cart is empty.', 'కార్ట్ ఖాళీగా ఉంది.')}</p>
        <a href={url()} class="btn">{names.shop}</a>{/if}
      {#each rows(saved) as s}{#if s.entry}<div class="panel between">
            {name(s.entry.p)}<button
              onclick={() => {
                const rest = { ...saved }
                delete rest[s.id]
                save({ ...cart, [s.id]: s.n }, rest)
              }}
            >
              {t('Move to cart', 'కార్ట్‌లో వేయండి')}
            </button>
          </div>{/if}{/each}
    {:else}
      <Personal {data} {names} {heading} {url} {t} {me} {signed} {cart} {area} {chooseZone} />
    {/if}
  </main>
  <footer class="wrap">
    <div class="choices">
      {#each ['delivery', 'about', 'contact', 'help', 'policies'] as s}<a href={url(s)}>
          {names[s]}
        </a>{/each}
    </div>
    {#if import.meta.env.DEV && data.local}<small>
        {t('Local preview · Illustrative images and sample menu', 'నమూనా చిత్రాలు, ధరలు మాత్రమే')}
      </small>{/if}
  </footer>
  {#if !detail && !isCart && route !== 'checkout' && route !== 'login'}
    {#if count && list}<a class="stickyCart btn" href={url('cart')}>
        {count} · {money(subtotal + prep)} <span>{t('View cart', 'కార్ట్ చూడండి')} →</span>
      </a>
    {:else}<nav class="bottom">
        {#each ['', 'shop', 'orders', 'account'] as key, i}{const SvelteComponent_1 = $derived(
            [House, Store, ClipboardList, UserRound][i],
          )}
          <a class={[{ current: route === key }]} href={url(key)}>
            <SvelteComponent_1 size={21} />{names[key]}
          </a>{/each}
      </nav>{/if}{/if}
  <dialog bind:this={filters}>
    <form method="dialog" class="stack" onsubmit={refresh}>
      <div class="between">
        <h2>{t('Filters', 'ఫిల్టర్లు')}</h2>
        <button aria-label={t('Close', 'మూసేయి')}><X /></button>
      </div>
      <label><input type="checkbox" bind:checked={avail} /> {t('In stock only', 'అందుబాటులో ఉన్నవి')}</label>
      <label>
        {t('Cut', 'కట్')}<select bind:value={cut}>
          <option value="">
            {t('Any', 'ఏదైనా')}
          </option>{#each ['whole', 'cleaned', 'curry', 'fry', 'boneless'] as k}<option value={k}>
              {l(k)}
            </option>{/each}
        </select>
      </label>
      <label>
        {t('Max pack price', 'గరిష్ఠ ధర (పైసలు)')}<select bind:value={price}>
          <option value={0}>{t('Any', 'ఏదైనా')}</option>{#each [15000, 25000, 50000, 100000] as n}<option
              value={n}
            >
              {money(n)}
            </option>{/each}
        </select>
      </label>
      <button class="btn">{t('Apply', 'వర్తించు')}</button>
    </form>
  </dialog>
  <dialog bind:this={locationSheet}>
    <div class="stack">
      <div class="between">
        <h2>{names.delivery}</h2>
        <button aria-label={t('Close', 'మూసేయి')} onclick={() => locationSheet.close()}><X /></button>
      </div>
      {#each zones as z}<button
          class="between panel"
          disabled={z.paused}
          onclick={() => chooseZone(z.id)}
        >
          {z.name}
          {z.pin} · {money(z.pickup ? 0 : z.fee)}
          {#if zone === z}<Check />{/if}
        </button>{/each}
      <a href={url('addresses')}>{names.addresses}</a>
    </div>
  </dialog>
</div>
{#snippet favourite(p: Product)}<button
    class="heart icon"
    aria-label={names.favourites + ' ' + name(p)}
    aria-pressed={!!me?.favourites.includes(p.id)}
    onclick={() => heart(p)}
  >
    <Heart size={19} fill={me?.favourites.includes(p.id) ? 'currentColor' : 'none'} />
  </button>{/snippet}
{#snippet card(p: Product, priority: boolean)}
  {const v = $derived(current(p))}{const href = $derived(url('product/' + p.slug))}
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
        alt={p.photos[0]?.alt || name(p)}
        {@attach fallback}
      />
    </a>
    {@render favourite(p)}
    <div class="cardBody">
      <div class="between">
        <h2><a {href}>{name(p)}</a></h2>
        <span class={['stock', { out: !available(p) }]}>
          {available(p) ? t('In stock', 'ఉంది') : t('Sold out', 'లేదు')}
        </span>
      </div>
      <p class="alias">{t(p.te, p.name)}</p>
      <div class="price"><strong>{money(v.price + v.fee)}</strong> / {weight(v, te)}</div>
      <small>{l(v.basis)}</small>
      {#if !available(p)}<button disabled class="outline">{t('Sold out', 'అయిపోయింది')}</button>
      {:else if p.packs.length > 1}<a class="outline" {href}>
          {p.packs.some((w) => w.cut !== v.cut)
            ? t('Choose cut', 'కట్ ఎంచుకోండి')
            : t('Choose pack', 'ప్యాక్ ఎంచుకోండి')}<Plus size={18} />
        </a>
      {:else}<button class="outline" onclick={() => add(v)} disabled={busy || !loaded}>
          {t('Add', 'చేర్చండి')}<Plus size={18} />
        </button>{/if}
    </div>
  </article>
{/snippet}
{#snippet amount(s: string, n: number)}<div class="between">
    {s}<span>{n < 0 ? '−' : ''}{money(Math.abs(n))}</span>
  </div>{/snippet}
{#snippet step(n: number, set: (n: number) => void, max: number)}<div class="step">
    <button
      aria-label={t('Fewer', 'తగ్గించు')}
      disabled={!loaded || n <= 1 || busy}
      onclick={() => set(n - 1)}
    >
      <Minus size={16} />
    </button>{n}<button
      aria-label={t('More', 'పెంచు')}
      disabled={!loaded || n >= max || busy}
      onclick={() => set(n + 1)}
    >
      <Plus size={16} />
    </button>
  </div>{/snippet}
