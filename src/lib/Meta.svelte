<script lang="ts">
  import { untrack } from 'svelte'
  import type { PageData } from '../routes/[...path]/$types'
  import { available, type Product } from './model'
  interface Props {
    data: PageData
    heading: string
    product: Product | undefined
    indexable: boolean
  }

  const props: Props = $props()
  const { data, heading, product, indexable } = untrack(() => props)
  const { te, db, route, path, origin } = data
  const shop = db.shop
  const name = te ? shop.te : shop.name
  const clean = te ? path.slice(3) || '/' : path
  const canonical = origin + path
  const title =
    (route === ''
      ? te
        ? 'కరీంనగర్‌లో చేపలు'
        : shop.enabled && db.zones.some((z) => !z.pickup && z.slots.length)
          ? 'Fish Delivery in Karimnagar'
          : 'Fish in Karimnagar'
      : heading) +
    ' | ' +
    name
  const description =
    (product
      ? te
        ? product.descriptionTe
        : product.seo || product.description
      : te
        ? shop.aboutTe
        : shop.seo || shop.about) || title
  const img = product?.photos[0]?.src || shop.hero || shop.logo || '/fish.svg'
  const src = img.startsWith('/') ? origin + img : img
  const v = product?.packs.find((v) => available(product!, v)) || product?.packs[0]
  const schema: object[] = []
  if (indexable && route)
    schema.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name, item: origin + (te ? '/te' : '/') },
        { '@type': 'ListItem', position: 2, name: heading, item: canonical },
      ],
    })
  if (!route && shop.location && shop.phone && shop.enabled)
    schema.push({
      '@context': 'https://schema.org',
      '@type': 'GroceryStore',
      name,
      url: canonical,
      image: src,
      telephone: '+91' + shop.phone,
      address: {
        '@type': 'PostalAddress',
        streetAddress: shop.location,
        addressLocality: 'Karimnagar',
        addressRegion: 'Telangana',
        addressCountry: 'IN',
      },
    })
  if (product && v && product.photos.length)
    schema.push({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: heading,
      description,
      image: src,
      sku: v.sku,
      offers: {
        '@type': 'Offer',
        url: canonical,
        priceCurrency: 'INR',
        price:
          String(Math.floor((v.price + v.fee) / 100)) +
          '.' +
          String((v.price + v.fee) % 100).padStart(2, '0'),
        availability:
          'https://schema.org/' + (available(product) && shop.enabled ? 'InStock' : 'OutOfStock'),
      },
    })
</script>

<svelte:head>
  <title>{title}</title><meta name="description" content={description} /><meta
    property="og:title"
    content={title}
  /><meta property="og:description" content={description} /><meta
    property="og:image"
    content={src}
  /><meta property="og:url" content={canonical} /><meta property="og:type" content="website" />
  {#if indexable}<link rel="canonical" href={canonical} /><link
      rel="alternate"
      hreflang="en-IN"
      href={origin + clean}
    /><link rel="alternate" hreflang="te-IN" href={origin + '/te' + (clean === '/' ? '' : clean)} /><link
      rel="alternate"
      hreflang="x-default"
      href={origin + clean}
    />{/if}
  {#if !indexable || !data.live || Object.keys(data.params).length}<meta
      name="robots"
      content="noindex"
    />{/if}
  {@html '<script type="application/ld+json">' +
    JSON.stringify(schema).replaceAll('<', '\\u003c') +
    '</scr' +
    'ipt>'}
</svelte:head>
