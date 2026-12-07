(function (Level) {
  'use strict';

  // Sample catalogue. Replace or extend these entries with real products.
  //
  // category : groups the piece in the collection filters
  // slot     : which mirror layer it occupies — "top", "eyewear" or "hat"
  // kind     : the cut the renderer draws (see js/garments.js)
  // color    : main fabric / frame colour
  // accent   : second colour for patterns, lenses, bands
  // pattern  : "stripe" | "pinstripe" | "plaid" | "cable" | "gingham" | "hoop" | "chambray" (tops only)
  // emblem   : thread colour of a small chest crest (tops only, optional)
  // trim     : colour of the collar, cuffs and hem rib (tops only, optional)
  // tipping  : colour of fine stripes in the collar and hem rib (optional)
  // family   : style id shared by the colours of one piece; colorName names each
  // tag      : a short label for the card, such as "New" (optional)

  const CATEGORIES = [
    { id: 'polos', label: 'Polos & rugby' },
    { id: 'tees', label: 'T-shirts' },
    { id: 'shirts', label: 'Shirts' },
    { id: 'sweaters', label: 'Knitwear' },
    { id: 'jackets', label: 'Outerwear' },
    { id: 'eyewear', label: 'Eyewear' },
    { id: 'hats', label: 'Hats' },
    { id: 'yours', label: 'Your uploads' },
  ];

  // Pieces that share a `family` are one style in several colours: the
  // product panel shows them as swatches. `colorName` labels the swatch.
  const P = (family, base, variants) => variants.map((v) => ({ family, ...base, ...v }));

  const PRODUCTS = [
    // Polos
    ...P('heritage-polo', {
      line: 'Level Heritage', category: 'polos', slot: 'top', kind: 'polo', price: 98, material: 'Cotton piqué',
      blurb: 'A classic-fit knit polo with a ribbed collar and armbands, a two-button placket and a small embroidered crest on the chest.',
    }, [
      { id: 'heritage-polo-navy', name: 'Heritage piqué polo', colorName: 'Navy', color: '#1d2a44', accent: '#16213a', emblem: '#d8b25c', emblemDot: '#e4572e', tag: 'Bestseller' },
      { id: 'heritage-polo-white', name: 'Heritage piqué polo', colorName: 'White', color: '#f3f1ea', accent: '#e2ded3', emblem: '#1d2a44', emblemDot: '#e4572e' },
      { id: 'heritage-polo-green', name: 'Heritage piqué polo', colorName: 'Racing green', color: '#22443a', accent: '#1a362e', emblem: '#efe4c6', emblemDot: '#d8b25c' },
      { id: 'heritage-polo-sky', name: 'Heritage piqué polo', colorName: 'Sky', color: '#a9c6e0', accent: '#93b4d1', emblem: '#1d2a44', emblemDot: '#e4572e', tag: 'New' },
      { id: 'heritage-polo-pink', name: 'Heritage piqué polo', colorName: 'Shell pink', color: '#ecbfc3', accent: '#dfaab0', emblem: '#1d2a44', emblemDot: '#2f6b4f', tag: 'New' },
      { id: 'heritage-polo-butter', name: 'Heritage piqué polo', colorName: 'Butter', color: '#f1dc8e', accent: '#e3cb76', emblem: '#1d2a44', emblemDot: '#b93f1b' },
      { id: 'heritage-polo-claret', name: 'Heritage piqué polo', colorName: 'Claret', color: '#5f1f2c', accent: '#4c1823', emblem: '#e8d3a2', emblemDot: '#e8d3a2' },
      { id: 'heritage-polo-black', name: 'Heritage piqué polo', colorName: 'Black', color: '#1a1b1e', accent: '#121315', emblem: '#c9c2b0', emblemDot: '#e4572e' },
    ]),
    ...P('tipped-polo', {
      line: 'Level Heritage', category: 'polos', slot: 'top', kind: 'polo', price: 104, material: 'Cotton piqué',
      blurb: 'The heritage polo with a tipped collar and armbands: two fine stripes knitted into the rib.',
    }, [
      { id: 'tipped-polo-white', name: 'Tipped piqué polo', colorName: 'White, navy tipping', color: '#f3f1ea', accent: '#e2ded3', tipping: '#1d2a44', emblem: '#1d2a44', emblemDot: '#b93f1b', tag: 'New' },
      { id: 'tipped-polo-navy', name: 'Tipped piqué polo', colorName: 'Navy, cream tipping', color: '#1d2a44', accent: '#16213a', tipping: '#efe4c6', emblem: '#efe4c6' },
    ]),
    { id: 'heritage-polo-stripe', name: 'Heritage stripe polo', colorName: 'Ecru and navy', line: 'Level Heritage', category: 'polos', slot: 'top', kind: 'polo', color: '#f1ece0', accent: '#1d2a44', pattern: 'stripe', trim: '#f1ece0', emblem: '#b93f1b', price: 108, material: 'Cotton piqué', blurb: 'Navy stripes on ecru, knitted into the piqué, with a red crest.' },
    ...P('hoop-rugby', {
      line: 'Level Heritage', category: 'polos', slot: 'top', kind: 'rugby', pattern: 'hoop', price: 128, material: 'Heavyweight cotton jersey',
      blurb: 'A heavyweight rugby shirt with wide knitted hoops, a twill-lined collar and a three-button placket.',
    }, [
      { id: 'rugby-navy-green', name: 'Hooped rugby shirt', colorName: 'Navy and green', color: '#1d2a44', accent: '#2c5a46', trim: '#f2ede1', emblem: '#f2ede1', tag: 'New' },
      { id: 'rugby-claret-navy', name: 'Hooped rugby shirt', colorName: 'Claret and navy', color: '#5f1f2c', accent: '#1d2a44', trim: '#f2ede1', emblem: '#d8b25c' },
      { id: 'rugby-gold-navy', name: 'Hooped rugby shirt', colorName: 'Gold and navy', color: '#d3a73e', accent: '#1d2a44', trim: '#f2ede1', emblem: '#1d2a44' },
    ]),
    { id: 'rugby-cream', name: 'Solid rugby shirt', colorName: 'Cream, red collar', family: 'solid-rugby', line: 'Level Heritage', category: 'polos', slot: 'top', kind: 'rugby', color: '#efe6d2', accent: '#e2d8c2', trim: '#a8322a', emblem: '#a8322a', price: 118, material: 'Heavyweight cotton jersey', blurb: 'A plain cream rugby shirt with a contrasting red collar and cuffs.' },
    { id: 'rugby-forest', name: 'Solid rugby shirt', colorName: 'Forest, cream collar', family: 'solid-rugby', line: 'Level Heritage', category: 'polos', slot: 'top', kind: 'rugby', color: '#2a4636', accent: '#223a2c', trim: '#efe6d2', emblem: '#efe6d2', price: 118, material: 'Heavyweight cotton jersey', blurb: 'Deep forest green with a cream collar and cuffs.' },

    // T-shirts
    ...P('heavy-tee', {
      line: 'Level Core', category: 'tees', slot: 'top', kind: 'tee', price: 32, material: 'Heavyweight combed cotton',
      blurb: 'A dense, dry-handle tee with a close crew neck and a straight hem.',
    }, [
      { id: 'chalk-tee', name: 'Heavyweight tee', colorName: 'Chalk', color: '#ece6d8', accent: '#d8d0bd', tag: 'Bestseller' },
      { id: 'ink-tee', name: 'Heavyweight tee', colorName: 'Ink', color: '#1e2730', accent: '#2c3844' },
      { id: 'heather-tee', name: 'Heavyweight tee', colorName: 'Heather grey', color: '#a9a8a4', accent: '#97968f' },
      { id: 'olive-tee', name: 'Heavyweight tee', colorName: 'Olive', color: '#5f6444', accent: '#4f5438' },
      { id: 'navy-tee', name: 'Heavyweight tee', colorName: 'Navy', color: '#22304d', accent: '#1a2640' },
    ]),
    { id: 'clay-tee', name: 'Boxy tee', colorName: 'Clay', family: 'boxy-tee', line: 'Level Core', category: 'tees', slot: 'top', kind: 'tee', color: '#b6603d', accent: '#9c4f31', price: 36, material: 'Garment-dyed cotton', blurb: 'A wider body and a shorter sleeve in a sun-baked terracotta.' },
    { id: 'sand-boxy-tee', name: 'Boxy tee', colorName: 'Sand', family: 'boxy-tee', line: 'Level Core', category: 'tees', slot: 'top', kind: 'tee', color: '#d6c2a0', accent: '#c4ae8a', price: 36, material: 'Garment-dyed cotton', blurb: 'The boxy tee, garment-dyed in a soft sand.' },
    { id: 'harbour-stripe-long', name: 'Harbour stripe long-sleeve', colorName: 'Ecru and navy', family: 'harbour', line: 'Level Core', category: 'tees', slot: 'top', kind: 'long', color: '#f1ece0', accent: '#22344f', pattern: 'stripe', price: 48, material: 'Midweight cotton jersey', blurb: 'Navy stripes on an ecru ground, a ribbed crew neck, and sleeves that finish at the wrist.' },
    { id: 'harbour-stripe-red', name: 'Harbour stripe long-sleeve', colorName: 'Ecru and red', family: 'harbour', line: 'Level Core', category: 'tees', slot: 'top', kind: 'long', color: '#f1ece0', accent: '#b23a2a', pattern: 'stripe', price: 48, material: 'Midweight cotton jersey', blurb: 'The harbour stripe with brick-red stripes.' },
    { id: 'sage-long', name: 'Long-sleeve tee', colorName: 'Sage', family: 'long-tee', line: 'Level Core', category: 'tees', slot: 'top', kind: 'long', color: '#8a9a7b', accent: '#74846a', price: 42, material: 'Cotton-modal jersey', blurb: 'A soft long-sleeve layer with ribbed cuffs in a quiet grey-green.' },
    { id: 'charcoal-long', name: 'Long-sleeve tee', colorName: 'Charcoal', family: 'long-tee', line: 'Level Core', category: 'tees', slot: 'top', kind: 'long', color: '#3a3c40', accent: '#2e3034', price: 42, material: 'Cotton-modal jersey', blurb: 'The soft long-sleeve layer in deep charcoal.' },

    // Shirts
    ...P('oxford', {
      line: 'Level Shirting', category: 'shirts', slot: 'top', kind: 'shirt', price: 68, material: 'Cotton Oxford cloth',
      blurb: 'A soft collar, a full placket, and a hem cut to wear in or out.',
    }, [
      { id: 'white-oxford', name: 'Oxford shirt', colorName: 'White', color: '#f4f1ea', accent: '#d9d4c8', tag: 'Bestseller' },
      { id: 'blue-oxford', name: 'Oxford shirt', colorName: 'Blue', color: '#b4c9e0', accent: '#9bb5d1' },
      { id: 'pink-oxford', name: 'Oxford shirt', colorName: 'Pink', color: '#efcfcd', accent: '#e2bab8' },
    ]),
    { id: 'university-stripe', name: 'University stripe Oxford', colorName: 'Blue stripe', line: 'Level Shirting', category: 'shirts', slot: 'top', kind: 'shirt', color: '#f2f1ec', accent: '#5a83b8', pattern: 'pinstripe', price: 74, material: 'Cotton Oxford cloth', blurb: 'Bold blue stripes on white Oxford cloth, with a button-down collar.' },
    { id: 'sky-poplin', name: 'Poplin shirt', colorName: 'Sky', line: 'Level Shirting', category: 'shirts', slot: 'top', kind: 'shirt', color: '#a9c3db', accent: '#8fb0cc', price: 64, material: 'Crisp cotton poplin', blurb: 'A light blue shirt with a clean front and a neat point collar.' },
    { id: 'bengal-stripe', name: 'Bengal stripe shirt', colorName: 'Blue on white', line: 'Level Shirting', category: 'shirts', slot: 'top', kind: 'shirt', color: '#f2efe8', accent: '#3d5f8f', pattern: 'pinstripe', price: 72, material: 'Cotton poplin', blurb: 'Fine blue stripes that run true from collar to hem.' },
    ...P('gingham', {
      line: 'Level Shirting', category: 'shirts', slot: 'top', kind: 'shirt', pattern: 'gingham', price: 76, material: 'Yarn-dyed cotton poplin',
      blurb: 'A small, even gingham check, woven rather than printed.',
    }, [
      { id: 'gingham-blue', name: 'Gingham shirt', colorName: 'Blue', color: '#f5f3ee', accent: '#3a64a8', tag: 'New' },
      { id: 'gingham-black', name: 'Gingham shirt', colorName: 'Black', color: '#f5f3ee', accent: '#1b1c20' },
      { id: 'gingham-red', name: 'Gingham shirt', colorName: 'Red', color: '#f5f3ee', accent: '#b33a32' },
    ]),
    ...P('chambray', {
      line: 'Level Workwear', category: 'shirts', slot: 'top', kind: 'shirt', pattern: 'chambray', price: 88, material: 'Indigo cotton chambray',
      blurb: 'Indigo warp, white weft: a soft workshirt that fades the way denim does.',
    }, [
      { id: 'chambray-light', name: 'Chambray workshirt', colorName: 'Light indigo', color: '#7e9bc0', accent: '#f4f4f4' },
      { id: 'denim-shirt', name: 'Chambray workshirt', colorName: 'Rinse indigo', color: '#2f4467', accent: '#c7d1e0', tag: 'New' },
    ]),
    { id: 'ember-flannel', name: 'Plaid flannel', colorName: 'Ember', family: 'flannel', line: 'Level Field', category: 'shirts', slot: 'top', kind: 'shirt', color: '#a5352a', accent: '#1d1a1a', pattern: 'plaid', price: 78, material: 'Brushed cotton flannel', blurb: 'A red and black check, brushed on both sides for warmth.' },
    { id: 'forest-flannel', name: 'Plaid flannel', colorName: 'Forest', family: 'flannel', line: 'Level Field', category: 'shirts', slot: 'top', kind: 'shirt', color: '#3d5a40', accent: '#e3d7b5', pattern: 'plaid', price: 78, material: 'Brushed cotton flannel', blurb: 'Deep green with a cream overcheck and a roomy cut for layering.' },
    { id: 'navy-flannel', name: 'Plaid flannel', colorName: 'Black watch', family: 'flannel', line: 'Level Field', category: 'shirts', slot: 'top', kind: 'shirt', color: '#1f2d45', accent: '#2f5a43', pattern: 'plaid', price: 78, material: 'Brushed cotton flannel', blurb: 'Navy and green tartan in soft brushed flannel.' },

    // Knitwear
    { id: 'oat-cable', name: 'Cable crew', colorName: 'Oat', family: 'cable', line: 'Level Knit', category: 'sweaters', slot: 'top', kind: 'sweater', color: '#ddd0b3', accent: '#c9bb9b', pattern: 'cable', price: 96, material: 'Lambswool blend', blurb: 'A cable-front crew with deep ribbing at the hem and cuffs.' },
    { id: 'forest-cable', name: 'Cable crew', colorName: 'Forest', family: 'cable', line: 'Level Knit', category: 'sweaters', slot: 'top', kind: 'sweater', color: '#2f4a3a', accent: '#263d30', pattern: 'cable', price: 96, material: 'Lambswool blend', blurb: 'The cable crew in a deep forest green.' },
    { id: 'cricket-cable', name: 'Cricket cable crew', colorName: 'Cream, navy and red', line: 'Level Knit', category: 'sweaters', slot: 'top', kind: 'sweater', color: '#f1ebdc', accent: '#e2dac6', pattern: 'cable', trim: '#f1ebdc', tipping: '#1d2a44', price: 118, material: 'Cotton cable knit', blurb: 'A cream cable crew with navy stripes knitted into the hem rib, after the classic cricket jumper.', tag: 'New' },
    ...P('merino', {
      line: 'Level Knit', category: 'sweaters', slot: 'top', kind: 'sweater', price: 88, material: 'Fine merino wool',
      blurb: 'A smooth, fine-gauge crew that sits close without clinging.',
    }, [
      { id: 'navy-merino', name: 'Merino crew', colorName: 'Navy', color: '#1f2d4a', accent: '#17233a' },
      { id: 'camel-merino', name: 'Merino crew', colorName: 'Camel', color: '#b48a5a', accent: '#a07a4d' },
      { id: 'grey-merino', name: 'Merino crew', colorName: 'Mid grey', color: '#8b8c8e', accent: '#7a7b7d' },
    ]),
    { id: 'breton-knit', name: 'Breton stripe knit', colorName: 'Navy and cream', line: 'Level Knit', category: 'sweaters', slot: 'top', kind: 'sweater', color: '#20304a', accent: '#efe9da', pattern: 'stripe', price: 92, material: 'Cotton knit', blurb: 'Cream stripes on navy, knitted rather than printed.' },
    { id: 'grey-sweatshirt', name: 'Loopback sweatshirt', colorName: 'Heather grey', family: 'sweatshirt', line: 'Level Core', category: 'sweaters', slot: 'top', kind: 'sweater', knit: 'fleece', color: '#a3a3a0', accent: '#8f8f8b', price: 72, material: 'Loopback cotton fleece', blurb: 'A classic crew sweatshirt with ribbed cuffs and hem, soft inside.' },
    { id: 'navy-sweatshirt', name: 'Loopback sweatshirt', colorName: 'Navy', family: 'sweatshirt', line: 'Level Core', category: 'sweaters', slot: 'top', kind: 'sweater', knit: 'fleece', color: '#24314d', accent: '#1c2740', price: 72, material: 'Loopback cotton fleece', blurb: 'The loopback sweatshirt in navy.' },
    ...P('quarter-zip', {
      line: 'Level Knit', category: 'sweaters', slot: 'top', kind: 'quarterzip', price: 98, material: 'Ribbed cotton-wool',
      blurb: 'A stand collar and a short zip in a ribbed cotton-wool knit.',
    }, [
      { id: 'rust-quarter-zip', name: 'Quarter-zip', colorName: 'Rust', color: '#a4502e', accent: '#8a4226' },
      { id: 'graphite-quarter-zip', name: 'Quarter-zip', colorName: 'Graphite', color: '#3b3f45', accent: '#2d3035' },
      { id: 'navy-quarter-zip', name: 'Quarter-zip', colorName: 'Navy', color: '#20304d', accent: '#18243b' },
    ]),

    // Outerwear
    { id: 'olive-field', name: 'Field jacket', colorName: 'Olive', family: 'field', line: 'Level Field', category: 'jackets', slot: 'top', kind: 'jacket', color: '#5c6143', accent: '#4a4f36', pockets: true, price: 148, material: 'Waxed cotton canvas', blurb: 'Two chest pockets, a full zip, and room for a knit underneath.' },
    { id: 'navy-field', name: 'Field jacket', colorName: 'Navy', family: 'field', line: 'Level Field', category: 'jackets', slot: 'top', kind: 'jacket', color: '#26324a', accent: '#1d273a', pockets: true, price: 148, material: 'Waxed cotton canvas', blurb: 'The waxed field jacket in a deep navy.' },
    { id: 'tan-chore', name: 'Chore coat', colorName: 'Tan', family: 'chore', line: 'Level Workwear', category: 'jackets', slot: 'top', kind: 'jacket', color: '#b99263', accent: '#a17d52', pockets: true, price: 132, material: 'Cotton duck', blurb: 'A straight workwear cut in a sandy canvas that softens with wear.' },
    { id: 'indigo-chore', name: 'Chore coat', colorName: 'Indigo', family: 'chore', line: 'Level Workwear', category: 'jackets', slot: 'top', kind: 'jacket', color: '#2c3d5e', accent: '#c7d1e0', pattern: 'chambray', pockets: true, price: 138, material: 'Indigo cotton twill', blurb: 'The chore coat in an indigo twill that fades with wear.', tag: 'New' },
    { id: 'slate-bomber', name: 'Bomber', colorName: 'Slate', family: 'bomber', line: 'Level Field', category: 'jackets', slot: 'top', kind: 'jacket', color: '#566270', accent: '#434d59', rib: true, price: 138, material: 'Nylon twill', blurb: 'Ribbed hem and cuffs on a short, clean bomber shape.' },
    { id: 'black-bomber', name: 'Bomber', colorName: 'Black', family: 'bomber', line: 'Level Field', category: 'jackets', slot: 'top', kind: 'jacket', color: '#1d1e21', accent: '#141517', rib: true, price: 138, material: 'Nylon twill', blurb: 'The bomber in black.' },
    { id: 'stone-harrington', name: 'Harrington jacket', colorName: 'Stone', family: 'harrington', line: 'Level Heritage', category: 'jackets', slot: 'top', kind: 'jacket', color: '#cfc2a4', accent: '#b9ab8c', rib: true, price: 158, material: 'Cotton gabardine', blurb: 'A short zip jacket with a ribbed hem and cuffs and a tartan lining.', tag: 'New' },
    { id: 'navy-harrington', name: 'Harrington jacket', colorName: 'Navy', family: 'harrington', line: 'Level Heritage', category: 'jackets', slot: 'top', kind: 'jacket', color: '#1f2b44', accent: '#172138', rib: true, price: 158, material: 'Cotton gabardine', blurb: 'The Harrington in navy gabardine.' },
    { id: 'black-fleece', name: 'Fleece zip', colorName: 'Black', line: 'Level Field', category: 'jackets', slot: 'top', kind: 'jacket', color: '#1c1d20', accent: '#101113', price: 84, material: 'Recycled polyester fleece', blurb: 'A plain full-zip fleece with a stand collar.' },

    // Eyewear
    { id: 'tortoise-square', name: 'Square sunglasses', colorName: 'Tortoise', family: 'square-sun', line: 'Level Optics', category: 'eyewear', slot: 'eyewear', kind: 'square', color: '#5a3520', accent: '#2a3a36', price: 74, material: 'Acetate frame', blurb: 'A classic square frame in warm tortoise with green-grey lenses.' },
    { id: 'black-square', name: 'Square sunglasses', colorName: 'Black', family: 'square-sun', line: 'Level Optics', category: 'eyewear', slot: 'eyewear', kind: 'square', color: '#131417', accent: '#24292b', price: 74, material: 'Acetate frame', blurb: 'The square frame in gloss black with dark lenses.' },
    { id: 'amber-clear', name: 'Square sunglasses', colorName: 'Clear, amber lens', family: 'square-sun', line: 'Level Optics', category: 'eyewear', slot: 'eyewear', kind: 'square', color: '#d9d2c2', accent: '#b0702a', price: 74, material: 'Bio-acetate frame', blurb: 'A translucent frame with a warm amber tint.' },
    { id: 'black-round', name: 'Round sunglasses', colorName: 'Black', family: 'round-sun', line: 'Level Optics', category: 'eyewear', slot: 'eyewear', kind: 'round', color: '#15161a', accent: '#1f2226', price: 68, material: 'Acetate frame', blurb: 'Small round lenses in a slim black frame.' },
    { id: 'silver-round', name: 'Round sunglasses', colorName: 'Silver', family: 'round-sun', line: 'Level Optics', category: 'eyewear', slot: 'eyewear', kind: 'round', color: '#b9bcc0', accent: '#3a4a52', price: 72, material: 'Metal frame', blurb: 'Thin silver wire with blue-grey lenses.' },
    { id: 'gold-aviator', name: 'Aviators', colorName: 'Gold', family: 'aviator', line: 'Level Optics', category: 'eyewear', slot: 'eyewear', kind: 'aviator', color: '#b8943f', accent: '#4a3b2a', price: 82, material: 'Metal frame', blurb: 'A fine gold wire frame with brown teardrop lenses.' },
    { id: 'gunmetal-aviator', name: 'Aviators', colorName: 'Gunmetal', family: 'aviator', line: 'Level Optics', category: 'eyewear', slot: 'eyewear', kind: 'aviator', color: '#4a4d52', accent: '#2a3236', price: 82, material: 'Metal frame', blurb: 'The aviator in dark gunmetal with grey-green lenses.' },

    // Hats
    ...P('beanie', {
      line: 'Level Headwear', category: 'hats', slot: 'hat', kind: 'beanie', price: 28, material: 'Ribbed wool blend',
      blurb: 'A cuffed rib-knit beanie that sits just above the brow.',
    }, [
      { id: 'graphite-beanie', name: 'Rib beanie', colorName: 'Graphite', color: '#3a3d42', accent: '#2c2f33' },
      { id: 'mustard-beanie', name: 'Rib beanie', colorName: 'Mustard', color: '#c9972c', accent: '#ae8122' },
      { id: 'navy-beanie', name: 'Rib beanie', colorName: 'Navy', color: '#1f2d4a', accent: '#17223a' },
      { id: 'red-beanie', name: 'Rib beanie', colorName: 'Fisherman red', color: '#a93a2c', accent: '#8f3024' },
    ]),
    ...P('cap', {
      line: 'Level Headwear', category: 'hats', slot: 'hat', kind: 'cap', price: 34, material: 'Cotton twill',
      blurb: 'A low-profile six-panel cap with a curved brim.',
    }, [
      { id: 'navy-cap', name: 'Six-panel cap', colorName: 'Navy', color: '#1f2d4a', accent: '#17223a' },
      { id: 'cream-cap', name: 'Six-panel cap', colorName: 'Cream', color: '#ece3cf', accent: '#d8ceb8' },
      { id: 'green-cap', name: 'Six-panel cap', colorName: 'Racing green', color: '#22443a', accent: '#1a362e' },
    ]),
    { id: 'stone-bucket', name: 'Bucket hat', colorName: 'Stone', family: 'bucket', line: 'Level Headwear', category: 'hats', slot: 'hat', kind: 'bucket', color: '#cfc6b2', accent: '#b9af9a', price: 38, material: 'Washed cotton canvas', blurb: 'A soft, short-brimmed bucket in a pale stone.' },
    { id: 'olive-bucket', name: 'Bucket hat', colorName: 'Olive', family: 'bucket', line: 'Level Headwear', category: 'hats', slot: 'hat', kind: 'bucket', color: '#646a4a', accent: '#53593c', price: 38, material: 'Washed cotton canvas', blurb: 'The bucket hat in washed olive.' },
  ];

  // Full display name: style plus colour.
  for (const p of PRODUCTS) {
    p.style = p.name;
    if (p.colorName && !p.name.includes(p.colorName)) p.name = `${p.name}, ${p.colorName.toLowerCase()}`;
  }

  const SLOT_LABELS = { top: 'Top', eyewear: 'Eyewear', hat: 'Hat' };

  function byId(id) {
    return PRODUCTS.find((p) => p.id === id) || null;
  }

  /** Every colour of a product's style, itself included. */
  function familyOf(product) {
    if (!product?.family) return product ? [product] : [];
    return PRODUCTS.filter((p) => p.family === product.family);
  }

  Level.catalog = { CATEGORIES, PRODUCTS, SLOT_LABELS, byId, familyOf };
})((window.Level = window.Level || {}));
