// Fetches real-time EUR prices and real 365-day historical charts
// Uses free, keyless, CORS-enabled public APIs with automatic fallbacks

export const CRYPTO_OPTIONS = [
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'ripple', symbol: 'XRP', name: 'XRP' },
  { id: 'cardano', symbol: 'ADA', name: 'Cardano' },
  { id: 'binancecoin', symbol: 'BNB', name: 'BNB' },
  { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin' },
];

export const GOLD_WEIGHT_PRESETS = [
  { label: '1g Gold Bar', grams: 1 },
  { label: '2.5g Gold Bar', grams: 2.5 },
  { label: '5g Gold Bar', grams: 5 },
  { label: '10g Gold Bar', grams: 10 },
  { label: '20g Gold Bar', grams: 20 },
  { label: '50g Gold Bar', grams: 50 },
  { label: '100g Gold Bar', grams: 100 },
  { label: '1 Troy Oz Coin (31.10g)', grams: 31.1034768 },
  { label: '1/2 Troy Oz Coin (15.55g)', grams: 15.5517384 },
  { label: '1/4 Troy Oz Coin (7.78g)', grams: 7.7758692 },
  { label: '1/10 Troy Oz Coin (3.11g)', grams: 3.11034768 },
];


export const TROY_OZ_IN_GRAMS = 31.1034768;

// 1. Fetch live prices in EUR for Gold (per Troy Oz) and all supported Cryptos
export async function fetchLiveMarketPrices() {
  const result = {
    goldSpotEurPerOz: null,
    cryptoEur: {},
    timestamp: new Date().toISOString(),
    complete: false, // true when both gold and crypto prices were fetched
  };
  let cryptoLoaded = false;

  // Fetch all crypto prices + PAXG (1:1 backed by 1 oz physical gold) in one free request
  const ids = [...CRYPTO_OPTIONS.map((c) => c.id), 'pax-gold'].join(',');
  try {
    const cgRes = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=eur&include_24hr_change=true`
    );
    if (cgRes.ok) {
      const cgData = await cgRes.json();
      CRYPTO_OPTIONS.forEach((coin) => {
        if (cgData[coin.id]) {
          result.cryptoEur[coin.id] = {
            price: cgData[coin.id].eur,
            change24h: cgData[coin.id].eur_24h_change || 0,
          };
        }
      });
      if (cgData['pax-gold']?.eur) {
        result.goldSpotEurPerOz = cgData['pax-gold'].eur;
      }
      cryptoLoaded = true;
    }
  } catch (err) {
    console.warn('CoinGecko live fetch warning:', err);
  }

  // Also try direct XAU spot + ECB EUR exchange rate for exact bullion spot price
  try {
    const [xauRes, fxRes] = await Promise.all([
      fetch('https://api.gold-api.com/price/XAU'),
      fetch('https://api.frankfurter.dev/v1/latest?from=USD&to=EUR'),
    ]);
    if (xauRes.ok && fxRes.ok) {
      const xauData = await xauRes.json();
      const fxData = await fxRes.json();
      if (xauData?.price && fxData?.rates?.EUR) {
        result.goldSpotEurPerOz = xauData.price * fxData.rates.EUR;
      }
    }
  } catch (err) {
    console.warn('Direct XAU spot fallback to PAXG used:', err);
  }

  result.complete = cryptoLoaded && result.goldSpotEurPerOz !== null;
  return result;
}

// 2. Daily EUR prices for the last 365 days (the limit of CoinGecko's keyless API).
// Cached per coin, because the keyless API is rate limited. Resolves to null on failure.
const HISTORY_CACHE_MS = 30 * 60 * 1000;
const DAY_MS = 86400000;
const historyCache = new Map();

function fetchDailyPrices(coinGeckoId) {
  const cached = historyCache.get(coinGeckoId);
  if (cached && Date.now() - cached.requestedAt < HISTORY_CACHE_MS) return cached.promise;

  const promise = (async () => {
    try {
      const res = await fetch(
        `https://api.coingecko.com/api/v3/coins/${coinGeckoId}/market_chart?vs_currency=eur&days=365`
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.prices) && data.prices.length > 0) return data.prices;
      }
    } catch (err) {
      console.warn('Historical price fetch failed:', err);
    }
    historyCache.delete(coinGeckoId); // Don't cache failures, so the next call retries
    return null;
  })();

  historyCache.set(coinGeckoId, { requestedAt: Date.now(), promise });
  return promise;
}

// Price series per unit (per troy oz for gold, per coin for crypto).
// Resolves to null when real history is unavailable. Stocks have no price
// source, so they get an illustrative curve.
export async function fetchHistoricalSeries(asset) {
  if (asset.type === 'stock') return buildStockTrajectory(asset);

  // pax-gold tracks 1 troy oz of physical gold 1:1
  const prices = await fetchDailyPrices(asset.type === 'gold' ? 'pax-gold' : asset.coinId);
  if (!prices) return null;

  return prices.map(([ts, unitPrice]) => ({
    date: new Date(ts).toISOString().split('T')[0],
    timestamp: ts,
    unitPrice,
  }));
}

// Closest daily price to a purchase date, or null if there is none within a day of it
export async function lookupHistoricalPriceOnDate(coinGeckoId, dateStr) {
  const targetTs = new Date(dateStr).getTime();
  if (Number.isNaN(targetTs) || targetTs > Date.now()) return null;

  const prices = await fetchDailyPrices(coinGeckoId);
  if (!prices) return null;

  const [ts, price] = prices.reduce((best, point) =>
    Math.abs(point[0] - targetTs) < Math.abs(best[0] - targetTs) ? point : best
  );
  if (Math.abs(ts - targetTs) > DAY_MS) return null;

  // Significant digits rather than decimals, so low-priced coins keep their precision
  return Number(price.toPrecision(8));
}

function buildStockTrajectory(asset) {
  const start = new Date(asset.purchaseDate || Date.now() - 86400000 * 30).getTime();
  const end = Date.now();
  const steps = 30;
  const startPrice = Number(asset.buyUnitPrice) || 100;
  const endPrice = Number(asset.manualCurrentUnitPrice) || startPrice;
  const points = [];

  for (let i = 0; i <= steps; i++) {
    const progress = i / steps;
    const ts = start + (end - start) * progress;
    const wave = Math.sin(progress * Math.PI * 3) * (startPrice * 0.025) * (1 - progress);
    const price = startPrice + (endPrice - startPrice) * progress + wave;
    points.push({
      date: new Date(ts).toISOString().split('T')[0],
      timestamp: ts,
      unitPrice: Math.max(0.01, price),
    });
  }
  return points;
}
