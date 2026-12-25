export async function seed(db) {
  const edit = (op, p) => db.query('select market.edit($1,$2) id', [op, p])
  await edit('settings', {
    name: 'Karimnagar Fish Shop',
    te: 'కరీంనగర్ చేపల దుకాణం',
    enabled: true,
    verified: true,
    payments: ['cash', 'upi'],
    languages: ['en', 'te'],
    daily: 100,
    tax: 0,
    threshold: 2000,
    hours: '7 am – 8 pm',
    hoursTe: 'ఉదయం 7 – రాత్రి 8',
    about:
      'A local menu for Karimnagar. Compare pack weights and choose how you want your fish prepared.',
    aboutTe: 'కరీంనగర్ కోసం స్థానిక చేపల జాబితా. బరువు, ధర చూసి మీకు నచ్చిన కట్ ఎంచుకోండి.',
    policy:
      'Cancel before preparation starts. For missing, damaged or incorrect items, open an issue from your order. Refunds are arranged directly with the shop.',
    policyTe:
      'తయారీకి ముందు రద్దు చేయవచ్చు. వస్తువులు తక్కువగా వచ్చినా, పాడైనా మీ ఆర్డర్ నుంచి సమస్యను తెలియజేయండి. డబ్బు వాపసు కోసం దుకాణాన్ని సంప్రదించండి.',
    faq: 'How are packs billed? Gross weight is measured before cleaning. Net packs guarantee the listed cleaned weight.',
    faqTe: 'ధర ఎలా లెక్కిస్తారు? మొత్తం బరువు శుభ్రం చేయక ముందు తూస్తారు. నికర బరువు శుభ్రం చేసిన తర్వాత ఉంటుంది.',
  })
  for (const [rank, [id, name, te]] of [
    ['freshwater', 'Freshwater', 'మంచినీటి చేపలు'],
    ['seafood', 'Seafood', 'సముద్ర చేపలు'],
    ['prawns', 'Prawns', 'రొయ్యలు'],
    ['cleaned', 'Cleaned cuts', 'శుభ్రం చేసినవి'],
    ['specials', 'Today’s specials', 'ఈ రోజు ప్రత్యేకం'],
  ].entries())
    await edit('category', { id, name, te, rank })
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
      'రోహు',
      'Rohu fish,rohuu,rohu chepa,rohu machli,rohu ravva,రావు,rohu rava',
      'freshwater specials',
      12000,
      'A river carp with fine bones, often used for pulusu.',
      'సన్నని ముళ్లు ఉండే చేప. పులుసుకు అనువైనది.',
    ],
    [
      'Tiger Prawns',
      'టైగర్ రొయ్యలు',
      'royyalu,shrimp,jhinga',
      'prawns seafood',
      32000,
      'Large striped prawns for a quick pan fry.',
      'వేపుడుకు సరిపడే పెద్ద రొయ్యలు.',
    ],
    [
      'Catla',
      'బొచ్చ చేప',
      'bocha,boccha,botsa,katla,కట్లా,బొత్స',
      'freshwater',
      14000,
      'Broad river carp with firm, large steaks.',
      'పెద్ద ముక్కలకు అనువైన మంచినీటి చేప.',
    ],
    [
      'Seer Fish',
      'వంజరం',
      'vanjaram,surmai,king fish',
      'seafood cleaned specials',
      45000,
      'Thick steaks with a central bone, suited to shallow frying.',
      'మధ్యలో ముల్లు ఉన్న మందపాటి ముక్కలు.',
    ],
    [
      'Silver Pomfret',
      'తెల్ల చందువ',
      'chanduva,paplet',
      'seafood',
      38000,
      'A flat sea fish for steaming or frying.',
      'ఆవిరిపై వండటానికి లేదా వేపుడుకు అనువైనది.',
    ],
    [
      'Boneless Cubes',
      'ముళ్లు లేని ముక్కలు',
      'fillet,basa',
      'cleaned',
      22000,
      'Skinless white fish cubes for quick curries.',
      'కూర కోసం చర్మం తీసిన చేప ముక్కలు.',
    ],
  ]
  for (const [
    rank,
    [name, te, aliases, categories, price, description, descriptionTe],
  ] of data.entries()) {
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
        te,
        aliases,
        categories: categories.split(' '),
        rank,
        description,
        descriptionTe,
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
