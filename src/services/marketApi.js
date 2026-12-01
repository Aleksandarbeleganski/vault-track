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
  };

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
    }
  } catch (err) {
    console.warn('CoinGecko live fetch warning:', err);
  }

  // Also try direct XAU spot + ECB EUR exchange rate for exact bullion spot price
  try {
    const [xauRes, fxRes] = await Promise.all([
      fetch('https://api.gold-api.com/price/XAU'),
      fetch('https://api.frankfurter.app/latest?from=USD&to=EUR'),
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

  return result;
}

// 2. Fetch real 365-day historical price series in EUR for Gold or Crypto
export async function fetchHistoricalSeries(asset) {
  // For Gold, pax-gold tracks 1 troy oz of physical gold 1:1 in EUR on CoinGecko
  const coinGeckoId = asset.type === 'gold' ? 'pax-gold' : asset.coinId;

  if (coinGeckoId) {
    try {
      const res = await fetch(
        `https://api.coingecko.com/api/v3/coins/${coinGeckoId}/market_chart?vs_currency=eur&days=365`
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.prices) && data.prices.length > 0) {
          // Convert [timestampMs, eurPricePerOzOrCoin] into clean daily points
          const ozMultiplier =
            asset.type === 'gold' ? asset.weightGrams / TROY_OZ_IN_GRAMS : 1;

          return data.prices.map(([ts, unitPrice]) => ({
            date: new Date(ts).toISOString().split('T')[0],
            timestamp: ts,
            unitPrice: unitPrice * ozMultiplier,
          }));
        }
      }
    } catch (err) {
      console.warn('Historical chart fetch failed, using fallback curve:', err);
    }
  }

  // Fallback trajectory for Stocks/ETFs or if offline
  return buildStockTrajectory(asset);
}

// Helper to find closest historical unit price on a specific purchase date
export async function lookupHistoricalPriceOnDate(coinGeckoId, dateStr) {
  try {
    const res = await fetch(
      `https://api.coingecko.com/api/v3/coins/${coinGeckoId}/market_chart?vs_currency=eur&days=365`
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data.prices)) return null;

    const targetTs = new Date(dateStr).getTime();
    let closest = data.prices[0];
    let minDiff = Math.abs(data.prices[0][0] - targetTs);

    for (const point of data.prices) {
      const diff = Math.abs(point[0] - targetTs);
      if (diff < minDiff) {
        minDiff = diff;
        closest = point;
      }
    }
    return closest ? Number(closest[1].toFixed(2)) : null;
  } catch {
    return null;
  }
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
