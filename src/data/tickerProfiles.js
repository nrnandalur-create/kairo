// Plain-English editorial summaries. Holdings are separate, dated source snapshots.
const spy = 'https://www.ssga.com/us/en/individual/etfs/state-street-spdr-sp-500-etf-trust-spy'
const dia = 'https://www.ssga.com/us/en/individual/etfs/state-street-spdr-dow-jones-industrial-average-etf-trust-dia'
const ndx = 'https://indexes.nasdaqomx.com/Index/Overview/NDX'
const qqq = 'https://www.invesco.com/us/en/financial-products/etfs/invesco-qqq-trust-series-1.html'
const qqqm = 'https://www.invesco.com/us/en/financial-products/etfs/invesco-nasdaq-100-etf.html'
const smh = 'https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/holdings/'
const stock = (name, theme, blurb, summary) => ({ name, type: 'Stock', theme, blurb, summary })
const basket = (type, name, theme, blurb, summary, sourceUrl, extra = {}) =>
  ({ type, name, theme, blurb, summary, sourceUrl, ...extra })
const etf = (...args) => basket('ETF', ...args)
const index = (...args) => basket('Index', ...args)

export const tickerProfiles = {
  NVDA: stock('NVIDIA', 'Semiconductors', 'Designs chips for AI data centers and gaming.', 'NVIDIA designs graphics processors and sells computing systems, networking equipment, and software for AI, gaming, and other demanding workloads.'),
  AMD: stock('Advanced Micro Devices', 'Semiconductors', 'Designs processors for PCs and servers, plus AI chips.', 'AMD sells processors and graphics chips for computers and data centers, including accelerators for AI and custom chips used in game consoles.'),
  MRVL: stock('Marvell Technology', 'Semiconductors', 'Designs custom chips and networking hardware for data centers.', 'Marvell sells custom silicon and chips that move and process data, including optical connectivity and networking products used by cloud providers.'),
  AAPL: stock('Apple', 'Consumer technology', 'Sells iPhones, Macs, and digital services.', 'Apple sells devices such as the iPhone, Mac, and iPad, and earns revenue from services such as the App Store, subscriptions, and payments.'),
  MSFT: stock('Microsoft', 'Software and cloud', 'Sells business software and Azure cloud services.', 'Microsoft earns revenue from software and subscriptions including Microsoft 365, Azure cloud services, and products such as Windows, LinkedIn, and Xbox.'),
  AMZN: stock('Amazon', 'E-commerce and cloud', 'Runs an online marketplace and AWS cloud services.', 'Amazon earns revenue from its stores, fees charged to marketplace sellers, advertising, subscriptions, and cloud services through Amazon Web Services.'),
  GOOGL: stock('Alphabet Class A', 'Internet and cloud', 'Owns Google Search, YouTube, and Google Cloud.', 'Alphabet earns revenue mainly from advertising on Google services, and also sells cloud computing, subscriptions, and devices.'),
  META: stock('Meta Platforms', 'Social media and advertising', 'Operates Facebook, Instagram, and WhatsApp.', 'Meta earns most of its revenue from advertising across its apps. It also develops virtual and augmented reality products.'),
  AVGO: stock('Broadcom', 'Semiconductors and software', 'Sells networking chips and enterprise software.', 'Broadcom sells chips used in networking, data centers, broadband, and other connected devices. It also sells infrastructure software, including VMware products.'),
  TSLA: stock('Tesla', 'Electric vehicles and energy', 'Sells electric vehicles and battery storage systems.', 'Tesla earns revenue from vehicle sales and leasing, related services, and energy products such as large battery storage systems.'),
  SPY: etf('SPDR S&P 500 ETF Trust', 'Large U.S. companies', 'Tracks the S&P 500.', 'SPY holds shares of large U.S. companies across sectors. Larger companies generally carry more weight.', spy, { benchmark: '^GSPC' }),
  VOO: etf('Vanguard S&P 500 ETF', 'Large U.S. companies', 'Tracks the S&P 500.', 'VOO holds a basket of large U.S. companies that seeks to track the S&P 500. Larger companies generally carry more weight.', 'https://investor.vanguard.com/investment-products/etfs/profile/voo', { benchmark: '^GSPC' }),
  IVV: etf('iShares Core S&P 500 ETF', 'Large U.S. companies', 'Tracks the S&P 500.', 'IVV seeks to track large U.S. companies in the S&P 500 across major market sectors.', 'https://www.ishares.com/us/products/239726/ishares-core-sp-500-etf', { benchmark: '^GSPC' }),
  VTI: etf('Vanguard Total Stock Market ETF', 'Broad U.S. stock market', 'Tracks U.S. stocks from large to small companies.', 'VTI tracks the CRSP US Total Market Index, covering U.S. public companies across size groups. The largest companies still have the greatest influence.', 'https://investor.vanguard.com/investment-products/etfs/profile/vti'),
  QQQ: etf('Invesco QQQ', 'Large Nasdaq companies', 'Tracks the tech-heavy Nasdaq-100.', 'QQQ tracks the Nasdaq-100. It excludes financial companies and gives substantial exposure to large technology companies, but it is not a pure technology fund.', qqq, { benchmark: '^NDX' }),
  QQQM: etf('Invesco Nasdaq 100 ETF', 'Large Nasdaq companies', 'Tracks the tech-heavy Nasdaq-100.', 'QQQM tracks the Nasdaq-100. It holds large non-financial Nasdaq companies and is heavily exposed to technology.', qqqm, { benchmark: '^NDX' }),
  SMH: etf('VanEck Semiconductor ETF', 'Semiconductors', 'Holds chipmakers and chip-equipment companies.', 'SMH tracks an index of U.S.-listed semiconductor and equipment companies. The larger names can have an outsized impact on the fund.', smh),
  SOXX: etf('iShares Semiconductor ETF', 'Semiconductors', 'Holds U.S.-listed semiconductor companies.', 'SOXX tracks a basket of U.S.-listed semiconductor businesses, including companies that design, manufacture, or supply equipment for chips.', 'https://www.ishares.com/us/products/239705/ishares-phlx-semiconductor-etf'),
  IWM: etf('iShares Russell 2000 ETF', 'Small U.S. companies', 'Tracks the Russell 2000 small-cap index.', 'IWM offers exposure to smaller U.S. public companies by tracking the Russell 2000.', 'https://www.ishares.com/us/products/239710/ishares-russell-2000-etf'),
  DIA: etf('SPDR Dow Jones Industrial Average ETF Trust', 'Large U.S. blue-chip companies', 'Tracks the Dow Jones Industrial Average.', 'DIA tracks 30 large U.S. companies in a price-weighted index. Stocks with higher share prices have more influence, even if the underlying company is smaller.', dia, { benchmark: '^DJI' }),
  '^DJI': index('Dow Jones Industrial Average', 'Large U.S. blue-chip companies', 'Price-weighted benchmark for 30 large U.S. companies.', 'The Dow tracks 30 selected U.S. companies. Higher-priced shares get more weight, unlike the S&P 500, where larger companies generally get more weight.', 'https://www.spglobal.com/spdji/en/indices/equity/dow-jones-industrial-average/', { aliases: ['DJIA', 'DJI', 'Dow', 'Dow Jones'], funds: ['DIA'] }),
  '^IXIC': index('Nasdaq Composite', 'Broad Nasdaq stock market', 'Tracks eligible stocks listed on the Nasdaq exchange.', 'The Nasdaq Composite covers eligible stocks listed on Nasdaq, not just the largest non-financial companies in the Nasdaq-100. Larger companies carry more weight, so technology companies can still drive much of its movement.', 'https://indexes.nasdaqomx.com/Index/Overview/COMP', { aliases: ['IXIC', 'Nasdaq Composite Index'] }),
  '^GSPC': index('S&P 500', 'Large U.S. companies', 'Benchmark for 500 leading U.S. companies.', 'The S&P 500 measures large U.S. companies across major sectors. A company’s weight is based on the market value of its publicly tradable shares, so larger companies tend to drive more of the index return.', 'https://www.spglobal.com/spdji/en/indices/equity/sp-500/', { aliases: ['SPX', 'SP500', 'S&P500', 'S&P 500 Index'], funds: ['SPY', 'VOO', 'IVV'] }),
  '^NDX': index('Nasdaq-100', 'Large Nasdaq companies', 'Benchmark for 100 large non-financial Nasdaq companies.', 'The Nasdaq-100 tracks 100 of the largest non-financial Nasdaq-listed companies. It uses modified market-cap weighting and has substantial technology exposure. It is not the Nasdaq Composite.', ndx, { aliases: ['NDX', 'NASDAQ 100', 'NASDAQ100', 'NASDAQ-100 Index'], funds: ['QQQ', 'QQQM'] }),
}

tickerProfiles.GOOG = { ...tickerProfiles.GOOGL, name: 'Alphabet Class C' }

export function getTickerProfile(symbol) {
  return Object.hasOwn(tickerProfiles, symbol) ? tickerProfiles[symbol] : null
}

const normalize = value => value.trim().toLowerCase().replace(/[\s-]+/g, '')
export function indexSymbol(raw) {
  if (typeof raw !== 'string') return null
  const q = normalize(raw)
  for (const [symbol, profile] of Object.entries(tickerProfiles)) {
    if (profile.type === 'Index' && [symbol, profile.name, ...profile.aliases].some(s => normalize(s) === q)) return symbol
  }
  return null
}

export function profileSearch(raw) {
  const q = normalize(raw)
  if (!q) return []
  const benchmark = indexSymbol(raw)
  return Object.entries(tickerProfiles)
    .filter(([symbol, p]) => (benchmark && p.benchmark === benchmark) ||
      [symbol, p.name, ...(p.aliases ?? [])].some(v => normalize(v).includes(q)))
    .map(([symbol, p]) => ({ symbol, name: p.name, type: p.type, blurb: p.blurb }))
}

export function exactSearchMatch(raw, symbol, name) {
  return indexSymbol(raw) === symbol || normalize(raw) === normalize(symbol) || (name && normalize(raw) === normalize(name))
}
