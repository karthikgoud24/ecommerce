export async function seed(db) {
  const edit = (op, p) => db.query('select market.edit($1,$2) id', [op, p])
  await edit('settings', {
    name: 'Karimnagar Fish Shop',
    enabled: true,
    verified: true,
    payments: ['cash', 'upi'],
    daily: 100,
    tax: 0,
    threshold: 2000,
    hours: '7 am – 8 pm',
    about:
      'A local menu for Karimnagar. Compare pack weights and choose how you want your fish prepared.',
    policy:
      'Cancel before preparation starts. For missing, damaged or incorrect items, open an issue from your order. Refunds are arranged directly with the shop.',
    faq: 'How are packs billed? Gross weight is measured before cleaning. Net packs guarantee the listed cleaned weight.',
  })
  for (const [rank, [id, name]] of [
    ['freshwater', 'Freshwater'],
    ['seafood', 'Seafood'],
    ['prawns', 'Prawns'],
    ['cleaned', 'Cleaned cuts'],
    ['specials', 'Today’s specials'],
  ].entries())
    await edit('category', { id, name, rank })
  for (const [priority, name] of [
    'Karimnagar',
    'Mukarrampura',
    'Mankammathota',
    'Shop pickup',
  ].entries())
    await edit('zone', {
      name,
      pin: priority === 3 ? '' : '505001',
      pickup: priority === 3,
      priority,
      fee: 3000,
      minimum: 0,
      free: 50000,
      days: '0123456'.split(''),
      times: ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00'],
      cutoff: '19:30',
      closed: [],
      paused: false,
      capacity: 15,
      lead: 30,
      radius: 0,
    })
  await edit('coupon', {
    code: 'CATCH20',
    amount: 2000,
    type: 'flat',
    cap: 2000,
    minimum: 10000,
    per: 10,
    limit: 50,
    products: [],
    state: 'published',
  })
  const data = [
    [
      'Rohu',
      'Rohu fish,rohuu,river carp',
      'freshwater specials',
      12000,
      'A river carp with fine bones, often used in fish curries.',
    ],
    [
      'Tiger Prawns',
      'tiger shrimp,shrimp',
      'prawns seafood',
      32000,
      'Large striped prawns for a quick pan fry.',
    ],
    [
      'Catla',
      'bocha,boccha,botsa,katla',
      'freshwater',
      14000,
      'Broad river carp with firm, large steaks.',
    ],
    [
      'Seer Fish',
      'vanjaram,surmai,king fish',
      'seafood cleaned specials',
      45000,
      'Thick steaks with a central bone, suited to shallow frying.',
    ],
    ['Silver Pomfret', 'chanduva,paplet', 'seafood', 38000, 'A flat sea fish for steaming or frying.'],
    ['Boneless Cubes', 'fillet,basa', 'cleaned', 22000, 'Skinless white fish cubes for quick curries.'],
  ]
  for (const [rank, [name, aliases, categories, price, description]] of data.entries()) {
    const slug = name.toLowerCase().replaceAll(' ', '-')
    const cuts =
      rank === 5
        ? ['boneless']
        : rank === 3
          ? ['fry']
          : rank === 1
            ? ['whole', 'cleaned']
            : ['whole', 'curry', 'fry', 'cleaned']
    const packs = cuts.flatMap((cut, i) =>
      [500, 1000].map((weight) => ({
        sku: slug + '-' + cut + '-' + weight,
        cut,
        weight,
        price: price * (weight / 500),
        basis: [3, 5].includes(rank) ? 'net' : 'gross',
        raw: [3, 5].includes(rank) ? weight * 2 : weight,
        fee: i ? 1500 : 0,
        yield_g: i ? (weight * 7) / 10 : null,
        details: '',
      })),
    )
    const id = (
      await edit('product', {
        name,
        aliases,
        categories: categories.split(' '),
        rank,
        description,
        state: 'published',
        sold: false,
        featured: false,
        slug,
        packs,
        photos: [{ src: '/demo/' + rank + '.webp', alt: name }],
      })
    ).rows[0].id
    await edit('batch', {
      product: id,
      qty: 30000,
      cost: price * 30,
      supplier: 'Local fixture',
      sell_by: new Date(Date.now() + 8 * 86400000).toISOString(),
    })
  }
}
