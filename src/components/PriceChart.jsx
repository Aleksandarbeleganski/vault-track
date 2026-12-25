import React, { useState, useMemo } from 'react';

export default function PriceChart({
  data,
  quantity = 1,
  breakEvenTotal = 0,
  purchaseDate,
  assetName,
  range,
  onRangeChange,
  isEstimate = false,
}) {
  const [hoverIndex, setHoverIndex] = useState(null);

  const filteredData = useMemo(() => {
    if (!data || data.length === 0) return [];
    const now = Date.now();
    let cutoff = 0;

    if (range === '30D') cutoff = now - 30 * 86400000;
    else if (range === '90D') cutoff = now - 90 * 86400000;
    else if (range === 'SINCE_BUY' && purchaseDate) {
      cutoff = new Date(purchaseDate).getTime() - 86400000;
    }

    const slice = cutoff > 0 ? data.filter((d) => d.timestamp >= cutoff) : data;
    return slice.length >= 2 ? slice : data.slice(-14);
  }, [data, range, purchaseDate]);

  if (data === null) {
    return (
      <div className="chart-empty">
        Price history for {assetName} is unavailable right now. It will retry
        automatically.
      </div>
    );
  }

  if (!filteredData || filteredData.length < 2) {
    return (
      <div className="chart-empty">
        Loading real market chart data for {assetName}...
      </div>
    );
  }

  // Convert unit prices into total holding value in EUR
  const points = filteredData.map((d) => ({
    ...d,
    holdingValue: d.unitPrice * quantity,
  }));

  const values = points.map((p) => p.holdingValue);
  const allValues = breakEvenTotal > 0 ? [...values, breakEvenTotal] : values;
  const minVal = Math.min(...allValues) * 0.985;
  const maxVal = Math.max(...allValues) * 1.015;
  const valSpan = maxVal - minVal || 1;

  const width = 760;
  const height = 250;
  const padLeft = 12;
  const padRight = 12;
  const padTop = 20;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getX = (idx) => padLeft + (idx / (points.length - 1)) * plotW;
  const getY = (val) => padTop + plotH - ((val - minVal) / valSpan) * plotH;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.holdingValue).toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${getX(points.length - 1).toFixed(1)} ${(
    padTop + plotH
  ).toFixed(1)} L ${getX(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const firstVal = points[0].holdingValue;
  const lastVal = points[points.length - 1].holdingValue;
  const isPositive = lastVal >= (breakEvenTotal || firstVal);
  const strokeColor = isPositive ? '#10b981' : '#ef4444';

  const breakEvenY =
    breakEvenTotal >= minVal && breakEvenTotal <= maxVal ? getY(breakEvenTotal) : null;

  const activePoint = hoverIndex !== null ? points[hoverIndex] : points[points.length - 1];
  const activeProfit = breakEvenTotal > 0 ? activePoint.holdingValue - breakEvenTotal : 0;
  const activeProfitPct = breakEvenTotal > 0 ? (activeProfit / breakEvenTotal) * 100 : 0;

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(padLeft, Math.min(width - padRight, relX));
    const idx = Math.round(((clampedX - padLeft) / plotW) * (points.length - 1));
    setHoverIndex(Math.max(0, Math.min(points.length - 1, idx)));
  };

  return (
    <div className="chart-wrapper">
      <div className="chart-topbar">
        <div className="chart-readout">
          <span className="chart-date">{activePoint.date}</span>
          <span className="chart-val">
            {activePoint.holdingValue.toLocaleString('de-DE', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            €
          </span>
          {breakEvenTotal > 0 && (
            <span className={`chart-badge ${activeProfit >= 0 ? 'pos' : 'neg'}`}>
              {activeProfit >= 0 ? '+' : ''}
              {activeProfit.toFixed(2)} € ({activeProfitPct >= 0 ? '+' : ''}
              {activeProfitPct.toFixed(2)}%)
            </span>
          )}
        </div>

        <div className="range-tabs">
          {[
            { id: 'SINCE_BUY', label: 'Since Buy' },
            { id: '30D', label: '30D' },
            { id: '90D', label: '90D' },
            { id: '1Y', label: '1Y' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`range-btn ${range === tab.id ? 'active' : ''}`}
              onClick={() => onRangeChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="chart-svg"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Break-Even Reference Line (includes Gold Retailer Margin / Fees) */}
        {breakEvenY !== null && (
          <g>
            <line
              x1={padLeft}
              y1={breakEvenY}
              x2={width - padRight}
              y2={breakEvenY}
              stroke="#f59e0b"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />
            <text
              x={padLeft + 6}
              y={breakEvenY - 6}
              fill="#fbbf24"
              fontSize="11"
              fontWeight="600"
            >
              Break-Even Cost: {breakEvenTotal.toFixed(2)} €
            </text>
          </g>
        )}

        <path d={areaPath} fill="url(#areaGrad)" />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.5" />

        {/* Hover Crosshair */}
        {hoverIndex !== null && (
          <g>
            <line
              x1={getX(hoverIndex)}
              y1={padTop}
              x2={getX(hoverIndex)}
              y2={padTop + plotH}
              stroke="#64748b"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle
              cx={getX(hoverIndex)}
              cy={getY(points[hoverIndex].holdingValue)}
              r="5"
              fill={strokeColor}
              stroke="#0f172a"
              strokeWidth="2"
            />
          </g>
        )}

        {/* X-Axis Start & End Labels */}
        <text x={padLeft} y={height - 6} fill="#94a3b8" fontSize="11">
          {points[0].date}
        </text>
        <text
          x={width - padRight}
          y={height - 6}
          fill="#94a3b8"
          fontSize="11"
          textAnchor="end"
        >
          {points[points.length - 1].date}
        </text>
      </svg>
      {isEstimate && (
        <p className="chart-note">
          Illustrative curve between your buy price and current price, not real market
          history.
        </p>
      )}
    </div>
  );
}
