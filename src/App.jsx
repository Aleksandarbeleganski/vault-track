import React, { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Plus,
  Trash2,
  RefreshCw,
  Coins,
  Bitcoin,
  LineChart,
  Info,
  Sparkles,
} from 'lucide-react';
import {
  CRYPTO_OPTIONS,
  GOLD_WEIGHT_PRESETS,
  TROY_OZ_IN_GRAMS,
  fetchLiveMarketPrices,
  fetchHistoricalSeries,
  lookupHistoricalPriceOnDate,
} from './services/marketApi';
import PriceChart from './components/PriceChart';

const STORAGE_KEY = 'vault_track_portfolio_v1';

// Pre-loaded with your exact example so you see live tracking immediately!
const STARTER_ASSETS = [
  {
    id: 'demo-gold-1',
    type: 'gold',
    name: '1 oz Gold Coin (Sep 26, 2025)',
    purchaseDate: '2025-09-26',
    weightGrams: 31.1034768,
    totalPaidEur: 3500,
    retailerMarginPct: 4.5, // Retailer spread % over spot
  },
  {
    id: 'demo-btc-1',
    type: 'crypto',
    coinId: 'bitcoin',
    symbol: 'BTC',
    name: 'Bitcoin',
    purchaseDate: '2025-09-26',
    investedEur: 1500,
    buyUnitPrice: 58000,
    feePct: 0.1,
  },
];

function formatEur(val) {
  return (
    Number(val || 0).toLocaleString('de-DE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + ' €'
  );
}

export default function App() {
  const [assets, setAssets] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : STARTER_ASSETS;
    } catch {
      return STARTER_ASSETS;
    }
  });

  const [livePrices, setLivePrices] = useState({
    goldSpotEurPerOz: null,
    cryptoEur: {},
    timestamp: null, // Last time every price was updated
    complete: false,
  });
  const [loadingPrices, setLoadingPrices] = useState(false);

  const [selectedAssetId, setSelectedAssetId] = useState(() => assets[0]?.id || null);
  const [chartData, setChartData] = useState({ assetId: null, series: undefined });
  const [chartRange, setChartRange] = useState('SINCE_BUY');

  // Add Investment Form State
  const [assetType, setAssetType] = useState('gold');
  const [purchaseDate, setPurchaseDate] = useState('2025-09-26');
  const [amountPaid, setAmountPaid] = useState('3500');

  // Gold-specific fields
  const [goldLabel, setGoldLabel] = useState('Gold Coin (1 oz)');
  const [goldWeightGrams, setGoldWeightGrams] = useState(String(TROY_OZ_IN_GRAMS));
  const [retailerMarginPct, setRetailerMarginPct] = useState('4.5');

  // Crypto-specific fields
  const [selectedCoinId, setSelectedCoinId] = useState('bitcoin');
  const [cryptoBuyPrice, setCryptoBuyPrice] = useState('');
  const [cryptoFeePct, setCryptoFeePct] = useState('0.1');
  const [lookingUpPrice, setLookingUpPrice] = useState(false);
  const [failedLookupKey, setFailedLookupKey] = useState(null);

  // Stock/ETF-specific fields
  const [stockTicker, setStockTicker] = useState('VWCE');
  const [stockName, setStockName] = useState('Vanguard FTSE All-World ETF');
  const [stockShares, setStockShares] = useState('10');
  const [stockBuyPrice, setStockBuyPrice] = useState('125');
  const [stockCurrentPrice, setStockCurrentPrice] = useState('134');
  const [stockFeeEur, setStockFeeEur] = useState('2');

  // Save portfolio to localStorage whenever assets change
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(assets));
  }, [assets]);

  // Load live market prices on startup & every 60 seconds
  const refreshPrices = async () => {
    setLoadingPrices(true);
    const data = await fetchLiveMarketPrices();
    // Keep the last known prices for anything that failed to load
    setLivePrices((prev) => ({
      goldSpotEurPerOz: data.goldSpotEurPerOz ?? prev.goldSpotEurPerOz,
      cryptoEur: { ...prev.cryptoEur, ...data.cryptoEur },
      timestamp: data.complete ? data.timestamp : prev.timestamp,
      complete: data.complete,
    }));
    setLoadingPrices(false);
  };

  useEffect(() => {
    refreshPrices();
    const interval = setInterval(refreshPrices, 60000);
    return () => clearInterval(interval);
  }, []);

  // Calculate live metrics for every asset in the portfolio
  const enrichedAssets = useMemo(() => {
    return assets.map((asset) => {
      if (asset.type === 'gold') {
        const ozOwned = asset.weightGrams / TROY_OZ_IN_GRAMS;
        const totalCost = Number(asset.totalPaidEur);
        const marginRate = (Number(asset.retailerMarginPct) || 0) / 100;

        // If you paid 3500€ with a 4.5% retailer margin, underlying spot value at purchase was 3500 / 1.045
        const impliedSpotAtPurchase = totalCost / (1 + marginRate);
        const dealerMarginPaidEur = totalCost - impliedSpotAtPurchase;

        const liveSpotOz =
          livePrices.goldSpotEurPerOz || impliedSpotAtPurchase / (ozOwned || 1);
        const currentValue = ozOwned * liveSpotOz;
        const profitEur = currentValue - totalCost;
        const profitMarginPct = totalCost > 0 ? (profitEur / totalCost) * 100 : 0;
        const breakEvenOzPrice = ozOwned > 0 ? totalCost / ozOwned : 0;

        return {
          ...asset,
          quantity: ozOwned,
          unitLabel: `${ozOwned.toFixed(3)} oz (${asset.weightGrams.toFixed(1)}g)`,
          totalCost,
          dealerMarginPaidEur,
          currentUnitPrice: liveSpotOz,
          currentValue,
          profitEur,
          profitMarginPct,
          breakEvenOzPrice,
        };
      }

      if (asset.type === 'crypto') {
        const invested = Number(asset.investedEur);
        const feeEur = invested * ((Number(asset.feePct) || 0) / 100);
        const totalCost = invested + feeEur;
        const buyPrice = Number(asset.buyUnitPrice) || 1;
        const coinsOwned = invested / buyPrice;

        const liveCoinPrice =
          livePrices.cryptoEur[asset.coinId]?.price || buyPrice;
        const currentValue = coinsOwned * liveCoinPrice;
        const profitEur = currentValue - totalCost;
        const profitMarginPct = totalCost > 0 ? (profitEur / totalCost) * 100 : 0;

        return {
          ...asset,
          quantity: coinsOwned,
          unitLabel: `${coinsOwned.toFixed(5)} ${asset.symbol}`,
          totalCost,
          feeEur,
          currentUnitPrice: liveCoinPrice,
          currentValue,
          profitEur,
          profitMarginPct,
        };
      }

      // Stock / ETF
      const shares = Number(asset.shares) || 0;
      const buyPrice = Number(asset.buyUnitPrice) || 0;
      const feeEur = Number(asset.feeEur) || 0;
      const totalCost = shares * buyPrice + feeEur;
      const currentUnit = Number(asset.manualCurrentUnitPrice) || buyPrice;
      const currentValue = shares * currentUnit;
      const profitEur = currentValue - totalCost;
      const profitMarginPct = totalCost > 0 ? (profitEur / totalCost) * 100 : 0;

      return {
        ...asset,
        quantity: shares,
        unitLabel: `${shares} shares`,
        totalCost,
        feeEur,
        currentUnitPrice: currentUnit,
        currentValue,
        profitEur,
        profitMarginPct,
      };
    });
  }, [assets, livePrices]);

  const activeAsset =
    enrichedAssets.find((a) => a.id === selectedAssetId) || enrichedAssets[0] || null;

  // Fetch historical chart whenever the selected asset changes. Also runs after each
  // price refresh, which retries a failed load (successful loads are cached).
  useEffect(() => {
    if (!activeAsset) return;
    const assetId = activeAsset.id;
    let cancelled = false;
    fetchHistoricalSeries(activeAsset).then((series) => {
      if (cancelled) return;
      setChartData((prev) =>
        series === null && prev.assetId === assetId && prev.series
          ? prev
          : { assetId, series }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeAsset?.id,
    activeAsset?.type,
    activeAsset?.coinId,
    activeAsset?.manualCurrentUnitPrice,
    livePrices,
  ]);

  // undefined = still loading, null = unavailable. Never show another asset's series.
  const activeSeries =
    chartData.assetId === activeAsset?.id ? chartData.series : undefined;

  let valuationNote = 'Live market valuation';
  if (!livePrices.complete) {
    if (livePrices.timestamp) {
      const updatedAt = new Date(livePrices.timestamp).toLocaleTimeString('de-DE', {
        hour: '2-digit',
        minute: '2-digit',
      });
      valuationNote = `Some prices not updated since ${updatedAt}`;
    } else if (loadingPrices) {
      valuationNote = 'Loading live prices...';
    } else {
      valuationNote = 'Some live prices unavailable, using purchase prices';
    }
  }

  // Portfolio-wide totals
  const portfolioSummary = useMemo(() => {
    const totalInvested = enrichedAssets.reduce((sum, a) => sum + a.totalCost, 0);
    const totalCurrent = enrichedAssets.reduce((sum, a) => sum + a.currentValue, 0);
    const totalProfit = totalCurrent - totalInvested;
    const totalMarginPct = totalInvested > 0 ? (totalProfit / totalInvested) * 100 : 0;
    return { totalInvested, totalCurrent, totalProfit, totalMarginPct };
  }, [enrichedAssets]);

  const lookupKey = `${selectedCoinId}|${purchaseDate}`;

  const handleAutoFillCryptoPrice = async () => {
    setFailedLookupKey(null);
    setLookingUpPrice(true);
    const historical = await lookupHistoricalPriceOnDate(selectedCoinId, purchaseDate);
    if (historical) {
      setCryptoBuyPrice(String(historical));
    } else {
      setFailedLookupKey(lookupKey);
    }
    setLookingUpPrice(false);
  };

  const handleAddAsset = (e) => {
    e.preventDefault();
    const id = `asset-${Date.now()}`;
    let newAsset;

    if (assetType === 'gold') {
      newAsset = {
        id,
        type: 'gold',
        name: goldLabel.trim() || 'Physical Gold',
        purchaseDate,
        weightGrams: Number(goldWeightGrams) || TROY_OZ_IN_GRAMS,
        totalPaidEur: Number(amountPaid) || 0,
        retailerMarginPct: Number(retailerMarginPct) || 0,
      };
    } else if (assetType === 'crypto') {
      const coinMeta =
        CRYPTO_OPTIONS.find((c) => c.id === selectedCoinId) || CRYPTO_OPTIONS[0];
      const fallbackPrice =
        Number(cryptoBuyPrice) || livePrices.cryptoEur[selectedCoinId]?.price || 1;
      newAsset = {
        id,
        type: 'crypto',
        coinId: coinMeta.id,
        symbol: coinMeta.symbol,
        name: coinMeta.name,
        purchaseDate,
        investedEur: Number(amountPaid) || 0,
        buyUnitPrice: fallbackPrice,
        feePct: Number(cryptoFeePct) || 0,
      };
    } else {
      newAsset = {
        id,
        type: 'stock',
        symbol: stockTicker.toUpperCase().trim() || 'STOCK',
        name: stockName.trim() || stockTicker.toUpperCase(),
        purchaseDate,
        shares: Number(stockShares) || 1,
        buyUnitPrice: Number(stockBuyPrice) || 0,
        manualCurrentUnitPrice: Number(stockCurrentPrice) || Number(stockBuyPrice) || 0,
        feeEur: Number(stockFeeEur) || 0,
      };
    }

    setAssets((prev) => [newAsset, ...prev]);
    setSelectedAssetId(id);
  };

  const handleDeleteAsset = (id, e) => {
    e.stopPropagation();
    setAssets((prev) => prev.filter((item) => item.id !== id));
  };

  const handleUpdateStockPrice = (id, newPrice) => {
    setAssets((prev) =>
      prev.map((a) =>
        a.id === id ? { ...a, manualCurrentUnitPrice: Number(newPrice) || 0 } : a
      )
    );
  };

  // Live preview of retailer margin fee inside the Gold form
  const previewDealerFee = useMemo(() => {
    const paid = Number(amountPaid) || 0;
    const margin = (Number(retailerMarginPct) || 0) / 100;
    const spotPart = paid / (1 + margin);
    return paid - spotPart;
  }, [amountPaid, retailerMarginPct]);

  return (
    <div className="app-container">
      {/* Header */}
      <header className="header">
        <div>
          <div className="brand">
            <Sparkles size={22} className="brand-icon" />
            <h1>VaultTrack</h1>
          </div>
          <p className="subtitle">
            Real-Time Gold, Crypto & Stock Portfolio Tracker (EUR)
          </p>
        </div>

        <div className="header-actions">
          {livePrices.goldSpotEurPerOz && (
            <div className="live-pill">
              <span className="dot" />
              {livePrices.complete ? 'Live Gold Spot' : 'Gold Spot'}:{' '}
              <strong>{formatEur(livePrices.goldSpotEurPerOz)}/oz</strong>
            </div>
          )}
          <button
            type="button"
            className="refresh-btn"
            onClick={refreshPrices}
            disabled={loadingPrices}
          >
            <RefreshCw size={15} className={loadingPrices ? 'spin' : ''} />
            {loadingPrices ? 'Updating...' : 'Refresh Prices'}
          </button>
        </div>
      </header>

      {/* Portfolio KPI Summary Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Total Portfolio Value</span>
          <strong className="kpi-value">{formatEur(portfolioSummary.totalCurrent)}</strong>
          <span className="kpi-sub">{valuationNote}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Total Capital Invested</span>
          <strong className="kpi-value">{formatEur(portfolioSummary.totalInvested)}</strong>
          <span className="kpi-sub">Includes retailer margins & fees</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Net Profit / Loss</span>
          <strong
            className={`kpi-value ${
              portfolioSummary.totalProfit >= 0 ? 'text-green' : 'text-red'
            }`}
          >
            {portfolioSummary.totalProfit >= 0 ? '+' : ''}
            {formatEur(portfolioSummary.totalProfit)}
          </strong>
          <span className="kpi-sub">After all purchase spreads</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Overall Profit Margin</span>
          <strong
            className={`kpi-value ${
              portfolioSummary.totalMarginPct >= 0 ? 'text-green' : 'text-red'
            }`}
          >
            {portfolioSummary.totalMarginPct >= 0 ? '+' : ''}
            {portfolioSummary.totalMarginPct.toFixed(2)}%
          </strong>
          <span className="kpi-sub">Total return on cost</span>
        </div>
      </section>

      {/* Main Content: Left = Add Form & Asset List, Right = Live Graph & Details */}
      <div className="main-grid">
        {/* Left Column */}
        <div className="left-col">
          {/* Add Investment Form */}
          <div className="card">
            <h2 className="card-title">
              <Plus size={18} /> Log New Investment
            </h2>

            {/* Asset Type Selector Tabs */}
            <div className="type-tabs">
              <button
                type="button"
                className={`type-tab ${assetType === 'gold' ? 'active' : ''}`}
                onClick={() => setAssetType('gold')}
              >
                <Coins size={16} /> Gold
              </button>
              <button
                type="button"
                className={`type-tab ${assetType === 'crypto' ? 'active' : ''}`}
                onClick={() => setAssetType('crypto')}
              >
                <Bitcoin size={16} /> Crypto
              </button>
              <button
                type="button"
                className={`type-tab ${assetType === 'stock' ? 'active' : ''}`}
                onClick={() => setAssetType('stock')}
              >
                <LineChart size={16} /> Stock / ETF
              </button>
            </div>

            <form onSubmit={handleAddAsset} className="form">
              <div className="form-row">
                <label>
                  <span>Purchase Date</span>
                  <input
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    required
                  />
                </label>

                {assetType !== 'stock' && (
                  <label>
                    <span>Total Paid (€)</span>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      placeholder="3500"
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(e.target.value)}
                      required
                    />
                  </label>
                )}
              </div>

              {/* GOLD SPECIFIC FIELDS */}
              {assetType === 'gold' && (
                <>
                  <label>
                    <span>Coin / Bar Name</span>
                    <input
                      type="text"
                      placeholder="e.g. 1 oz Vienna Philharmonic Gold Coin"
                      value={goldLabel}
                      onChange={(e) => setGoldLabel(e.target.value)}
                      required
                    />
                  </label>

                  <label>
                    <span>Gold Weight</span>
                    <select
                      value={goldWeightGrams}
                      onChange={(e) => setGoldWeightGrams(e.target.value)}
                    >
                      {GOLD_WEIGHT_PRESETS.map((preset) => (
                        <option key={preset.label} value={preset.grams}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="margin-highlight-box">
                    <label>
                      <span>
                        How much is the retailer&apos;s margin / spread (%)?
                      </span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="50"
                        placeholder="e.g. 4.5"
                        value={retailerMarginPct}
                        onChange={(e) => setRetailerMarginPct(e.target.value)}
                        required
                      />
                    </label>
                    <p className="margin-hint">
                      <Info size={14} /> Retailer spread is{' '}
                      <strong>{formatEur(previewDealerFee)}</strong>. Gold spot must
                      cover this {retailerMarginPct || 0}% spread before you break even.
                    </p>
                  </div>
                </>
              )}

              {/* CRYPTO SPECIFIC FIELDS */}
              {assetType === 'crypto' && (
                <>
                  <label>
                    <span>Cryptocurrency</span>
                    <select
                      value={selectedCoinId}
                      onChange={(e) => setSelectedCoinId(e.target.value)}
                    >
                      {CRYPTO_OPTIONS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.symbol})
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="form-row">
                    <label>
                      <span>Buy Price per Coin (€)</span>
                      <div className="inline-input-btn">
                        <input
                          type="number"
                          step="any"
                          min="0.000001"
                          placeholder="e.g. 58000"
                          value={cryptoBuyPrice}
                          onChange={(e) => setCryptoBuyPrice(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={handleAutoFillCryptoPrice}
                          disabled={lookingUpPrice}
                          title="Auto-fill price from selected purchase date"
                        >
                          {lookingUpPrice ? '...' : 'Auto-fill'}
                        </button>
                      </div>
                    </label>

                    <label>
                      <span>Exchange Fee (%)</span>
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        value={cryptoFeePct}
                        onChange={(e) => setCryptoFeePct(e.target.value)}
                      />
                    </label>
                  </div>
                  {failedLookupKey === lookupKey && (
                    <p className="field-hint">
                      No price found for this date. Auto-fill covers the last 365 days
                      only. Please enter the price yourself, or try again in a minute.
                    </p>
                  )}
                </>
              )}

              {/* STOCK / ETF SPECIFIC FIELDS */}
              {assetType === 'stock' && (
                <>
                  <div className="form-row">
                    <label>
                      <span>Ticker Symbol</span>
                      <input
                        type="text"
                        placeholder="e.g. VWCE"
                        value={stockTicker}
                        onChange={(e) => setStockTicker(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      <span>Shares Bought</span>
                      <input
                        type="number"
                        step="any"
                        min="0.0001"
                        value={stockShares}
                        onChange={(e) => setStockShares(e.target.value)}
                        required
                      />
                    </label>
                  </div>

                  <label>
                    <span>Company / ETF Name</span>
                    <input
                      type="text"
                      placeholder="e.g. Vanguard FTSE All-World"
                      value={stockName}
                      onChange={(e) => setStockName(e.target.value)}
                    />
                  </label>

                  <div className="form-row">
                    <label>
                      <span>Buy Price / Share (€)</span>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={stockBuyPrice}
                        onChange={(e) => setStockBuyPrice(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      <span>Current Price / Share (€)</span>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={stockCurrentPrice}
                        onChange={(e) => setStockCurrentPrice(e.target.value)}
                        required
                      />
                    </label>
                  </div>

                  <label>
                    <span>Broker Fee (€)</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={stockFeeEur}
                      onChange={(e) => setStockFeeEur(e.target.value)}
                    />
                  </label>
                </>
              )}

              <button type="submit" className="submit-btn">
                + Add to Portfolio
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Chart + Holdings List */}
        <div className="right-col">
          {/* Interactive Real-Data Chart Card */}
          {activeAsset ? (
            <div className="card">
              <div className="chart-header">
                <div>
                  <span className="asset-tag">{activeAsset.type.toUpperCase()}</span>
                  <h2 className="chart-asset-title">{activeAsset.name}</h2>
                  <p className="chart-meta">
                    Bought on <strong>{activeAsset.purchaseDate}</strong> •{' '}
                    {activeAsset.unitLabel} • Cost Basis:{' '}
                    <strong>{formatEur(activeAsset.totalCost)}</strong>
                    {activeAsset.type === 'gold' && (
                      <>
                        {' '}
                        (includes <strong>{activeAsset.retailerMarginPct}%</strong>{' '}
                        retailer margin = {formatEur(activeAsset.dealerMarginPaidEur)})
                      </>
                    )}
                  </p>
                </div>

                <div className="chart-summary-right">
                  <div className="today-val">{formatEur(activeAsset.currentValue)}</div>
                  <div
                    className={`profit-pill ${
                      activeAsset.profitEur >= 0 ? 'pos' : 'neg'
                    }`}
                  >
                    {activeAsset.profitEur >= 0 ? (
                      <TrendingUp size={15} />
                    ) : (
                      <TrendingDown size={15} />
                    )}
                    {activeAsset.profitEur >= 0 ? '+' : ''}
                    {formatEur(activeAsset.profitEur)} (
                    {activeAsset.profitMarginPct >= 0 ? '+' : ''}
                    {activeAsset.profitMarginPct.toFixed(2)}%)
                  </div>
                </div>
              </div>

              <PriceChart
                data={activeSeries}
                quantity={activeAsset.quantity}
                breakEvenTotal={activeAsset.totalCost}
                purchaseDate={activeAsset.purchaseDate}
                assetName={activeAsset.name}
                range={chartRange}
                onRangeChange={setChartRange}
                isEstimate={activeAsset.type === 'stock'}
              />

              {activeAsset.type === 'gold' && (
                <div className="gold-breakdown-bar">
                  <div>
                    <span>Current Live Spot:</span>{' '}
                    <strong>{formatEur(activeAsset.currentUnitPrice)} / oz</strong>
                  </div>
                  <div>
                    <span>Your Break-Even Spot:</span>{' '}
                    <strong>{formatEur(activeAsset.breakEvenOzPrice)} / oz</strong>
                  </div>
                  <div>
                    <span>Retailer Margin Fee:</span>{' '}
                    <strong>
                      {formatEur(activeAsset.dealerMarginPaidEur)} (
                      {activeAsset.retailerMarginPct}%)
                    </strong>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="card">
              <p>Add your first investment on the left to view live charts.</p>
            </div>
          )}

          {/* Holdings Table / Cards */}
          <div className="card">
            <h2 className="card-title">Your Investments ({enrichedAssets.length})</h2>
            <div className="holdings-list">
              {enrichedAssets.map((item) => {
                const isSelected = activeAsset?.id === item.id;
                const isPos = item.profitEur >= 0;

                return (
                  <div
                    key={item.id}
                    className={`holding-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => setSelectedAssetId(item.id)}
                  >
                    <div className="holding-left">
                      <div className="holding-top">
                        <strong>{item.name}</strong>
                        <span className="pill-small">{item.type}</span>
                      </div>
                      <div className="holding-sub">
                        Bought {item.purchaseDate} • Paid {formatEur(item.totalCost)}
                        {item.type === 'gold' &&
                          ` (${item.retailerMarginPct}% dealer margin)`}
                      </div>

                      {item.type === 'stock' && (
                        <div
                          className="stock-inline-update"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span>Live share price (€):</span>
                          <input
                            type="number"
                            step="any"
                            value={item.currentUnitPrice}
                            onChange={(e) =>
                              handleUpdateStockPrice(item.id, e.target.value)
                            }
                          />
                        </div>
                      )}
                    </div>

                    <div className="holding-right">
                      <div className="holding-val">{formatEur(item.currentValue)}</div>
                      <div className={`holding-pnl ${isPos ? 'text-green' : 'text-red'}`}>
                        {isPos ? '+' : ''}
                        {formatEur(item.profitEur)} ({isPos ? '+' : ''}
                        {item.profitMarginPct.toFixed(2)}%)
                      </div>
                    </div>

                    <button
                      type="button"
                      className="delete-btn"
                      onClick={(e) => handleDeleteAsset(item.id, e)}
                      title="Remove investment"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
