"use client";

import { useState } from "react";
import { ChartIcon, DownloadIcon, EyeIcon } from "@/components/Icons";
import type {
  AnalyticsRange,
  TimeSeriesPoint,
  TopContentAnalytics
} from "@/lib/analytics";

type ChartMetricGroup = "traffic" | "engagement";

type ChartTotals = {
  visitors: number;
  views: number;
  downloads: number;
  copies: number;
};

type SeriesResponse = {
  range: AnalyticsRange;
  points: TimeSeriesPoint[];
  totals: ChartTotals;
  topFiles: TopContentAnalytics[];
  topNotes: TopContentAnalytics[];
};

const RANGE_OPTIONS: { id: AnalyticsRange; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "90d", label: "90 Days" },
  { id: "custom", label: "Custom" }
];

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoIsoDate(days: number) {
  return new Date(Date.now() - days * 86400 * 1000).toISOString().slice(0, 10);
}

export function AnalyticsCharts({
  initialPoints,
  initialTotals,
  initialTopFiles,
  initialTopNotes
}: {
  initialPoints: TimeSeriesPoint[];
  initialTotals: ChartTotals;
  initialTopFiles: TopContentAnalytics[];
  initialTopNotes: TopContentAnalytics[];
}) {
  const [range, setRange] = useState<AnalyticsRange>("30d");
  const [metricGroup, setMetricGroup] = useState<ChartMetricGroup>("traffic");
  const [customFrom, setCustomFrom] = useState(() => daysAgoIsoDate(14));
  const [customTo, setCustomTo] = useState(() => todayIsoDate());
  const [points, setPoints] = useState<TimeSeriesPoint[]>(initialPoints);
  const [totals, setTotals] = useState<ChartTotals>(initialTotals);
  const [topFiles, setTopFiles] = useState<TopContentAnalytics[]>(initialTopFiles);
  const [topNotes, setTopNotes] = useState<TopContentAnalytics[]>(initialTopNotes);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  async function loadRange(nextRange: AnalyticsRange, from?: string, to?: string) {
    setRange(nextRange);
    setHoveredIdx(null);
    setError("");
    setLoading(true);
    try {
      const params = new URLSearchParams({ range: nextRange });
      if (nextRange === "custom" && from && to) {
        params.set("from", from);
        params.set("to", to);
      }
      const response = await fetch(`/api/analytics/timeseries?${params.toString()}`, {
        cache: "no-store"
      });
      if (!response.ok) {
        throw new Error("Could not load chart data.");
      }
      const data = (await response.json()) as SeriesResponse;
      setPoints(data.points);
      setTotals(data.totals);
      if (data.topFiles) setTopFiles(data.topFiles);
      if (data.topNotes) setTopNotes(data.topNotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load analytics.");
    } finally {
      setLoading(false);
    }
  }

  const width = 760;
  const height = 240;
  const padLeft = 40;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 34;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const primarySeries = points.map((p) =>
    metricGroup === "traffic" ? p.visitors : p.downloads
  );
  const secondarySeries = points.map((p) =>
    metricGroup === "traffic" ? p.views : p.copies
  );

  const maxValue = Math.max(
    4,
    ...primarySeries,
    ...secondarySeries
  );
  const niceMax = Math.ceil(maxValue / 4) * 4;

  const safePoints = points.length > 0 ? points : [];
  const stepX =
    safePoints.length > 1 ? plotWidth / (safePoints.length - 1) : plotWidth / 2;

  function toY(val: number) {
    return padTop + plotHeight - (val / niceMax) * plotHeight;
  }

  function toX(index: number) {
    return safePoints.length > 1
      ? padLeft + index * stepX
      : padLeft + plotWidth / 2;
  }

  const primaryCoords = safePoints.map((p, idx) => ({
    x: toX(idx),
    y: toY(metricGroup === "traffic" ? p.visitors : p.downloads)
  }));
  const secondaryCoords = safePoints.map((p, idx) => ({
    x: toX(idx),
    y: toY(metricGroup === "traffic" ? p.views : p.copies)
  }));

  const primaryLine = primaryCoords
    .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
  const secondaryLine = secondaryCoords
    .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");

  const primaryArea =
    primaryCoords.length > 1
      ? `${primaryLine} L${primaryCoords[primaryCoords.length - 1].x.toFixed(1)},${(padTop + plotHeight).toFixed(1)} L${primaryCoords[0].x.toFixed(1)},${(padTop + plotHeight).toFixed(1)} Z`
      : "";

  const labelInterval = Math.max(1, Math.ceil(safePoints.length / 7));
  const activePoint =
    hoveredIdx !== null && safePoints[hoveredIdx] ? safePoints[hoveredIdx] : null;
  const activeCoord =
    hoveredIdx !== null && primaryCoords[hoveredIdx] ? primaryCoords[hoveredIdx] : null;

  const maxFileViews = Math.max(
    1,
    ...topFiles.map((f) => Math.max(f.downloads, f.totalViews))
  );
  const maxNoteViews = Math.max(1, ...topNotes.map((n) => n.totalViews));

  return (
    <div className="analytics-charts-stack">
      <section className="chart-card">
        <div className="chart-header">
          <div>
            <p className="kicker">
              <ChartIcon /> Traffic &amp; Engagement
            </p>
            <h3>
              {metricGroup === "traffic"
                ? "Visitors & Content Views"
                : "Downloads & Note Copies"}
            </h3>
          </div>

          <div className="chart-controls">
            <div className="segmented" role="tablist">
              <button
                aria-selected={metricGroup === "traffic"}
                className={`seg-btn ${metricGroup === "traffic" ? "active" : ""}`}
                onClick={() => setMetricGroup("traffic")}
                role="tab"
                type="button"
              >
                Traffic
              </button>
              <button
                aria-selected={metricGroup === "engagement"}
                className={`seg-btn ${metricGroup === "engagement" ? "active" : ""}`}
                onClick={() => setMetricGroup("engagement")}
                role="tab"
                type="button"
              >
                Engagement
              </button>
            </div>

            <div className="range-pills">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  className={`range-pill ${range === opt.id ? "active" : ""}`}
                  key={opt.id}
                  onClick={() => {
                    if (opt.id === "custom") {
                      loadRange("custom", customFrom, customTo);
                    } else {
                      loadRange(opt.id);
                    }
                  }}
                  type="button"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {range === "custom" ? (
          <div className="custom-range-row">
            <label className="field-inline">
              <span>From</span>
              <input
                className="input compact-input"
                onChange={(e) => setCustomFrom(e.target.value)}
                type="date"
                value={customFrom}
              />
            </label>
            <label className="field-inline">
              <span>To</span>
              <input
                className="input compact-input"
                onChange={(e) => setCustomTo(e.target.value)}
                type="date"
                value={customTo}
              />
            </label>
            <button
              className="btn compact"
              disabled={loading}
              onClick={() => loadRange("custom", customFrom, customTo)}
              type="button"
            >
              Apply Range
            </button>
          </div>
        ) : null}

        <div className="chart-totals-strip">
          <div className="chart-total-pill">
            <span className="dot primary" />
            <strong>{totals.visitors.toLocaleString()}</strong> visitors
          </div>
          <div className="chart-total-pill">
            <span className="dot secondary" />
            <strong>{totals.views.toLocaleString()}</strong> page views
          </div>
          <div className="chart-total-pill">
            <strong>{totals.downloads.toLocaleString()}</strong> downloads
          </div>
          <div className="chart-total-pill">
            <strong>{totals.copies.toLocaleString()}</strong> copies
          </div>
          {loading ? <span className="muted small">Updating...</span> : null}
        </div>

        {error ? (
          <div className="toast error" role="alert">
            {error}
          </div>
        ) : null}

        <div
          className="svg-chart-wrap"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {safePoints.length === 0 ? (
            <div className="empty-box" style={{ minHeight: 190 }}>
              <p>No activity recorded in this date window yet.</p>
            </div>
          ) : (
            <svg
              aria-label="Analytics time series chart"
              className="analytics-svg"
              viewBox={`0 0 ${width} ${height}`}
            >
              <defs>
                <linearGradient id="areaPrimary" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const tickVal = Math.round(niceMax * ratio);
                const y = toY(tickVal);
                return (
                  <g key={ratio}>
                    <line
                      className="chart-gridline"
                      x1={padLeft}
                      x2={width - padRight}
                      y1={y}
                      y2={y}
                    />
                    <text
                      className="chart-axis-text"
                      textAnchor="end"
                      x={padLeft - 8}
                      y={y + 4}
                    >
                      {tickVal}
                    </text>
                  </g>
                );
              })}

              {primaryArea ? (
                <path className="chart-area-primary" d={primaryArea} fill="url(#areaPrimary)" />
              ) : null}
              {secondaryLine ? (
                <path className="chart-line-secondary" d={secondaryLine} fill="none" />
              ) : null}
              {primaryLine ? (
                <path className="chart-line-primary" d={primaryLine} fill="none" />
              ) : null}

              {safePoints.map((pt, idx) => {
                const x = toX(idx);
                const colWidth = Math.max(12, stepX);
                const showLabel =
                  idx === 0 ||
                  idx === safePoints.length - 1 ||
                  idx % labelInterval === 0;

                return (
                  <g key={pt.date}>
                    {hoveredIdx === idx ? (
                      <>
                        <line
                          className="chart-hover-guide"
                          x1={x}
                          x2={x}
                          y1={padTop}
                          y2={padTop + plotHeight}
                        />
                        <circle
                          className="chart-dot-primary"
                          cx={primaryCoords[idx].x}
                          cy={primaryCoords[idx].y}
                          r={4.5}
                        />
                        <circle
                          className="chart-dot-secondary"
                          cx={secondaryCoords[idx].x}
                          cy={secondaryCoords[idx].y}
                          r={4}
                        />
                      </>
                    ) : null}

                    {showLabel ? (
                      <text
                        className="chart-axis-text"
                        textAnchor="middle"
                        x={x}
                        y={height - 10}
                      >
                        {pt.label}
                      </text>
                    ) : null}

                    <rect
                      fill="transparent"
                      height={plotHeight}
                      onFocus={() => setHoveredIdx(idx)}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      tabIndex={0}
                      width={colWidth}
                      x={x - colWidth / 2}
                      y={padTop}
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {activePoint && activeCoord ? (
            <div
              className="chart-tooltip"
              style={{
                left: `${Math.min(82, Math.max(8, (activeCoord.x / width) * 100))}%`
              }}
            >
              <strong>{activePoint.label}</strong>
              {metricGroup === "traffic" ? (
                <>
                  <span>{activePoint.visitors} visitors</span>
                  <span>{activePoint.views} views</span>
                </>
              ) : (
                <>
                  <span>{activePoint.downloads} downloads</span>
                  <span>{activePoint.copies} copies</span>
                </>
              )}
            </div>
          ) : null}
        </div>
      </section>

      <div className="analytics-two-col">
        <section className="chart-card">
          <div className="chart-header">
            <div>
              <p className="kicker">Files</p>
              <h3>Top Downloaded &amp; Viewed Files</h3>
            </div>
          </div>
          {topFiles.length === 0 ? (
            <div className="empty-box">No file engagement yet.</div>
          ) : (
            <div className="top-bars-list">
              {topFiles.map((item) => {
                const metric = Math.max(item.downloads, item.totalViews);
                const pct = Math.max(6, Math.round((metric / maxFileViews) * 100));
                return (
                  <div className="top-bar-row" key={item.id}>
                    <div className="top-bar-meta">
                      <span className="top-bar-title">{item.title}</span>
                      <span className="top-bar-nums">
                        <DownloadIcon /> {item.downloads} &middot;{" "}
                        <EyeIcon /> {item.totalViews}
                      </span>
                    </div>
                    <div className="top-bar-track">
                      <div className="top-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="chart-card">
          <div className="chart-header">
            <div>
              <p className="kicker">Notes</p>
              <h3>Most Viewed &amp; Copied Notes</h3>
            </div>
          </div>
          {topNotes.length === 0 ? (
            <div className="empty-box">No note views recorded yet.</div>
          ) : (
            <div className="top-bars-list">
              {topNotes.map((item) => {
                const pct = Math.max(
                  6,
                  Math.round((item.totalViews / maxNoteViews) * 100)
                );
                return (
                  <div className="top-bar-row" key={item.id}>
                    <div className="top-bar-meta">
                      <span className="top-bar-title">{item.title}</span>
                      <span className="top-bar-nums">
                        <EyeIcon /> {item.totalViews} &middot; {item.copies} copies
                      </span>
                    </div>
                    <div className="top-bar-track">
                      <div className="top-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
