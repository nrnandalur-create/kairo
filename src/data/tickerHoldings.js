// Sources report these weights on the dates shown, not on the deployment date.
// ETF holdings and index constituents are never substituted for one another.
const names = {
  AAPL: 'Apple', MSFT: 'Microsoft', NVDA: 'NVIDIA', AMZN: 'Amazon', GOOGL: 'Alphabet Class A',
  GOOG: 'Alphabet Class C', AVGO: 'Broadcom', META: 'Meta Platforms', LLY: 'Eli Lilly',
  'BRK.B': 'Berkshire Hathaway Class B', MU: 'Micron Technology', AMD: 'Advanced Micro Devices',
  TSLA: 'Tesla', TSM: 'Taiwan Semiconductor', TXN: 'Texas Instruments', ADI: 'Analog Devices',
  ASML: 'ASML', KLAC: 'KLA', QCOM: 'Qualcomm', SPCX: 'SpaceX Class A',
  GS: 'Goldman Sachs', CAT: 'Caterpillar', AMGN: 'Amgen', V: 'Visa Class A', TRV: 'Travelers',
  SHW: 'Sherwin-Williams', UNH: 'UnitedHealth', HD: 'Home Depot',
}
const sp = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'AVGO', 'META', 'GOOG', 'LLY', 'BRK.B']
const nasdaq = ['NVDA', 'AAPL', 'MSFT', 'MU', 'AMD', 'AMZN', 'META', 'GOOGL', 'GOOG', 'TSLA']
const dow = ['GS', 'CAT', 'AMGN', 'MSFT', 'V', 'TRV', 'SHW', 'UNH', 'HD', 'AAPL']
const dia = 'https://www.ssga.com/us/en/individual/etfs/state-street-spdr-dow-jones-industrial-average-etf-trust-dia'
const ssga = 'https://www.ssga.com/us/en/individual/etfs/state-street-spdr-sp-500-etf-trust-spy#holdings'
const snapshot = (asOf, source, url, symbols, weights) => ({
  asOf, source, url,
  rows: symbols.map((symbol, i) => ({ symbol, name: names[symbol], weight: weights[i] })),
})
export const tickerHoldings = {
  SPY: snapshot('2026-12-07', 'State Street · Fund top holdings', ssga, sp,
    [8.17, 5.46, 5.07, 4.01, 2.71, 2.36, 2.30, 2.16, 1.83, 1.72]),
  '^GSPC': snapshot('2026-12-07', 'State Street · Index top holdings', ssga, sp,
    [8.19, 5.47, 5.09, 4.02, 2.71, 2.37, 2.30, 2.17, 1.84, 1.72]),
  QQQ: snapshot('2026-09-30', 'Invesco annual report · SEC EDGAR',
    'https://www.sec.gov/Archives/edgar/data/1067839/000119312526488043/8df522241e0b31c.htm',
    nasdaq, [8.35, 7.37, 5.78, 5.04, 4.18, 4.07, 3.27, 3.06, 2.86, 2.83]),
  QQQM: snapshot('2026-08-31', 'Invesco annual report · SEC EDGAR',
    'https://www.sec.gov/Archives/edgar/data/1378872/000119312526450665/R2.htm',
    ['NVDA', 'AAPL', 'MSFT', 'MU', 'AMZN', 'AMD', 'GOOGL', 'TSLA', 'GOOG', 'AVGO'],
    [8.51, 7.41, 6.00, 4.76, 4.45, 3.38, 3.15, 2.93, 2.92, 2.80]),
  '^NDX': snapshot('2026-09-30', 'Nasdaq index fact sheet',
    'https://indexes.nasdaqomx.com/docs/fs_xndx.pdf',
    nasdaq, [8.36, 7.38, 5.78, 5.04, 4.19, 4.08, 3.27, 3.07, 2.86, 2.83]),
  '^IXIC': snapshot('2026-09-30', 'Nasdaq index fact sheet',
    'https://indexes.nasdaqomx.com/docs/fs_comp.pdf',
    ['NVDA', 'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'GOOG', 'AVGO', 'META', 'TSLA', 'SPCX'],
    [11.68, 10.31, 8.08, 5.70, 4.28, 4.00, 3.54, 3.39, 2.97, 2.62]),
  DIA: snapshot('2026-12-07', 'State Street · Fund top holdings', dia, dow,
    [9.43, 6.63, 5.66, 5.39, 5.10, 4.81, 4.24, 4.22, 4.14, 4.11]),
  '^DJI': snapshot('2026-12-07', 'State Street · Index top holdings', dia, dow,
    [9.45, 6.64, 5.67, 5.41, 5.11, 4.82, 4.25, 4.23, 4.15, 4.12]),
  SMH: snapshot('2026-12-07', 'VanEck · Daily holdings',
    'https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/holdings/',
    ['NVDA', 'TSM', 'AVGO', 'TXN', 'AMD', 'ADI', 'ASML', 'KLAC', 'QCOM', 'MU'],
    [15.94, 9.92, 6.60, 6.42, 5.60, 4.98, 4.73, 4.69, 4.53, 4.49]),
}
