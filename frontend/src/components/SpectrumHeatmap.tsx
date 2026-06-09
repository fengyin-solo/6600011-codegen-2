import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useEEGStore } from '../store/eeg';
import { HeatmapData } from '../types';
import axios from 'axios';

const API_BASE = 'http://localhost:8000/api';

const BAND_LABELS: Record<string, string> = {
  delta: 'Delta (0.5-4Hz)',
  theta: 'Theta (4-8Hz)',
  alpha: 'Alpha (8-13Hz)',
  beta: 'Beta (13-30Hz)',
  gamma: 'Gamma (30-100Hz)',
};

const BAND_COLORS: Record<string, string[]> = {
  delta: ['#e3f2fd', '#1565c0'],
  theta: ['#e8f5e9', '#2e7d32'],
  alpha: ['#fff8e1', '#f9a825'],
  beta: ['#fce4ec', '#e53935'],
  gamma: ['#f3e5f5', '#6a1b9a'],
};

const CHANNEL_NAMES: Record<string, string> = {
  Fp1: '左前额', Fp2: '右前额', F3: '左额', F4: '右额',
  C3: '左中央', C4: '右中央', P3: '左顶', P4: '右顶',
  O1: '左枕', O2: '右枕'
};

interface TooltipInfo {
  x: number;
  y: number;
  band: string;
  time: number;
  power: number;
  anomaly: boolean;
}

const colorInterpolate = (color1: string, color2: string, factor: number): string => {
  const hex = (s: string) => parseInt(s, 16);
  const r = Math.round(hex(color1.slice(1, 3)) * (1 - factor) + hex(color2.slice(1, 3)) * factor);
  const g = Math.round(hex(color1.slice(3, 5)) * (1 - factor) + hex(color2.slice(3, 5)) * factor);
  const b = Math.round(hex(color1.slice(5, 7)) * (1 - factor) + hex(color2.slice(5, 7)) * factor);
  return `rgb(${r},${g},${b})`;
};

export const SpectrumHeatmap: React.FC = () => {
  const {
    selectedChannel,
    heatmapData,
    heatmapDuration,
    setHeatmapData,
    setHeatmapDuration,
  } = useEEGStore();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null);
  const [showAnomalyOnly, setShowAnomalyOnly] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });

  const LEFT_MARGIN = 110;
  const BOTTOM_MARGIN = 36;
  const TOP_MARGIN = 8;
  const ROW_HEIGHT = 36;
  const CELL_GAP = 1;

  const fetchHeatmap = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get<{ channel: string } & Omit<HeatmapData, 'channel'>>(
        `${API_BASE}/eeg/heatmap/${selectedChannel}`,
        { params: { duration: heatmapDuration, window: 0.5 } }
      );
      setHeatmapData({
        channel: res.data.channel,
        timeLabels: res.data.timeLabels,
        bandNames: res.data.bandNames,
        heatmap: res.data.heatmap,
        anomalies: res.data.anomalies,
        windowSec: res.data.windowSec,
      });
    } catch {
      setHeatmapData(null);
    } finally {
      setLoading(false);
    }
  }, [selectedChannel, heatmapDuration, setHeatmapData]);

  useEffect(() => {
    fetchHeatmap();
  }, [fetchHeatmap]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setCanvasSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const data = heatmapData;
    if (!canvas || !data || canvasSize.width === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const nBands = data.bandNames.length;
    const nTimes = data.timeLabels.length;
    const drawWidth = canvasSize.width - LEFT_MARGIN;
    const drawHeight = nBands * ROW_HEIGHT;
    const totalHeight = drawHeight + TOP_MARGIN + BOTTOM_MARGIN;

    canvas.width = canvasSize.width * dpr;
    canvas.height = totalHeight * dpr;
    canvas.style.width = `${canvasSize.width}px`;
    canvas.style.height = `${totalHeight}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, canvasSize.width, totalHeight);

    ctx.fillStyle = '#fafbfc';
    ctx.fillRect(0, 0, canvasSize.width, totalHeight);

    const cellWidth = Math.max(1, drawWidth / nTimes - CELL_GAP);

    let globalMin = Infinity;
    let globalMax = -Infinity;
    for (const band of data.bandNames) {
      for (const v of data.heatmap[band]) {
        if (v < globalMin) globalMin = v;
        if (v > globalMax) globalMax = v;
      }
    }
    const range = globalMax - globalMin || 1;

    for (let bi = 0; bi < nBands; bi++) {
      const band = data.bandNames[bi];
      const y = TOP_MARGIN + bi * ROW_HEIGHT;
      const [c1, c2] = BAND_COLORS[band] || ['#e0e0e0', '#333333'];

      ctx.fillStyle = '#555';
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(BAND_LABELS[band] || band, LEFT_MARGIN - 10, y + ROW_HEIGHT / 2);

      for (let ti = 0; ti < nTimes; ti++) {
        const x = LEFT_MARGIN + ti * (cellWidth + CELL_GAP);
        const val = data.heatmap[band][ti];
        const norm = (val - globalMin) / range;
        const isAnomaly = data.anomalies[band]?.[ti];
        const hidden = showAnomalyOnly && !isAnomaly;

        ctx.fillStyle = hidden ? '#e8e8e8' : colorInterpolate(c1, c2, norm);

        ctx.fillRect(x, y + 2, cellWidth, ROW_HEIGHT - 4);

        if (isAnomaly && !hidden) {
          ctx.strokeStyle = '#ff1744';
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 1, y + 3, cellWidth - 2, ROW_HEIGHT - 6);

          ctx.fillStyle = 'rgba(255,23,68,0.12)';
          ctx.fillRect(x, y + 2, cellWidth, ROW_HEIGHT - 4);
        }
      }
    }

    const labelInterval = Math.max(1, Math.floor(nTimes / 10));
    ctx.fillStyle = '#888';
    ctx.font = '10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let ti = 0; ti < nTimes; ti += labelInterval) {
      const x = LEFT_MARGIN + ti * (cellWidth + CELL_GAP) + cellWidth / 2;
      ctx.fillText(`${data.timeLabels[ti]}s`, x, TOP_MARGIN + nBands * ROW_HEIGHT + 8);
    }

    ctx.strokeStyle = '#e0e0e0';
    ctx.lineWidth = 1;
    for (let bi = 0; bi <= nBands; bi++) {
      const y = TOP_MARGIN + bi * ROW_HEIGHT;
      ctx.beginPath();
      ctx.moveTo(LEFT_MARGIN, y);
      ctx.lineTo(canvasSize.width, y);
      ctx.stroke();
    }
  }, [heatmapData, canvasSize, showAnomalyOnly]);

  const handleCanvasMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const data = heatmapData;
    if (!data) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const nBands = data.bandNames.length;
    const nTimes = data.timeLabels.length;
    const drawWidth = canvasSize.width - LEFT_MARGIN;
    const cellWidth = Math.max(1, drawWidth / nTimes - CELL_GAP);

    const bi = Math.floor((y - TOP_MARGIN) / ROW_HEIGHT);
    const ti = Math.floor((x - LEFT_MARGIN) / (cellWidth + CELL_GAP));

    if (bi >= 0 && bi < nBands && ti >= 0 && ti < nTimes) {
      const band = data.bandNames[bi];
      setTooltip({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        band,
        time: data.timeLabels[ti],
        power: data.heatmap[band][ti],
        anomaly: data.anomalies[band]?.[ti] || false,
      });
    } else {
      setTooltip(null);
    }
  }, [heatmapData, canvasSize]);

  const handleCanvasMouseLeave = useCallback(() => {
    setTooltip(null);
  }, []);

  const anomalyCount = heatmapData
    ? heatmapData.bandNames.reduce((acc, b) => acc + (heatmapData.anomalies[b]?.filter(Boolean).length || 0), 0)
    : 0;

  const channelName = CHANNEL_NAMES[selectedChannel] || selectedChannel;

  return (
    <div style={{ padding: '16px', background: '#fff', borderRadius: '12px', margin: '16px', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '20px' }}>🌡</span>
          <span>{selectedChannel}</span>
          <span style={{ fontSize: '13px', color: '#666', fontWeight: 400 }}>{channelName} · 频谱热力图</span>
        </h3>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {anomalyCount > 0 && (
            <span style={{
              fontSize: '12px',
              color: '#d32f2f',
              fontWeight: 600,
              background: '#ffebee',
              padding: '3px 10px',
              borderRadius: '12px',
            }}>
              ⚠ {anomalyCount} 处异常
            </span>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#666', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showAnomalyOnly}
              onChange={(e) => setShowAnomalyOnly(e.target.checked)}
              style={{ cursor: 'pointer' }}
            />
            仅显示异常
          </label>

          <select
            value={heatmapDuration}
            onChange={(e) => setHeatmapDuration(Number(e.target.value))}
            style={{
              padding: '4px 8px',
              border: '1px solid #e0e0e0',
              borderRadius: '6px',
              fontSize: '12px',
              background: '#fff',
              cursor: 'pointer',
            }}
          >
            <option value={5}>5秒</option>
            <option value={10}>10秒</option>
            <option value={20}>20秒</option>
            <option value={30}>30秒</option>
          </select>

          <button
            onClick={fetchHeatmap}
            disabled={loading}
            style={{
              padding: '5px 14px',
              background: loading ? '#e0e0e0' : '#1565c0',
              color: loading ? '#999' : '#fff',
              border: 'none',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 500,
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            {loading ? '加载中...' : '刷新'}
          </button>
        </div>
      </div>

      {!heatmapData && !loading && (
        <div style={{ color: '#999', padding: '40px 0', textAlign: 'center' }}>点击「刷新」加载频谱热力图数据</div>
      )}

      {loading && !heatmapData && (
        <div style={{ color: '#999', padding: '40px 0', textAlign: 'center' }}>正在计算频谱数据...</div>
      )}

      <div ref={containerRef} style={{ position: 'relative', width: '100%', overflow: 'hidden' }}>
        <canvas
          ref={canvasRef}
          onMouseMove={handleCanvasMouseMove}
          onMouseLeave={handleCanvasMouseLeave}
          style={{ display: heatmapData ? 'block' : 'none', cursor: 'crosshair' }}
        />

        {tooltip && heatmapData && (
          <div style={{
            position: 'absolute',
            left: Math.min(tooltip.x + 12, canvasSize.width - 180),
            top: Math.max(tooltip.y - 50, 0),
            background: 'rgba(33,33,33,0.92)',
            color: '#fff',
            padding: '8px 12px',
            borderRadius: '8px',
            fontSize: '12px',
            lineHeight: 1.6,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            zIndex: 10,
            boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
          }}>
            <div style={{ fontWeight: 600, marginBottom: '2px' }}>
              {BAND_LABELS[tooltip.band] || tooltip.band}
            </div>
            <div>时间: {tooltip.time.toFixed(2)}s</div>
            <div>能量: {tooltip.power.toFixed(3)}</div>
            {tooltip.anomaly && (
              <div style={{ color: '#ff5252', fontWeight: 600, marginTop: '2px' }}>⚠ 异常时段</div>
            )}
          </div>
        )}
      </div>

      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '16px',
        marginTop: '12px',
        padding: '8px 12px',
        background: '#f5f7fa',
        borderRadius: '8px',
        fontSize: '11px',
        color: '#666',
        flexWrap: 'wrap',
      }}>
        <span style={{ fontWeight: 500 }}>图例:</span>
        {heatmapData?.bandNames.map((band) => {
          const [c1, c2] = BAND_COLORS[band] || ['#e0e0e0', '#333'];
          return (
            <span key={band} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{
                display: 'inline-block',
                width: '40px',
                height: '12px',
                borderRadius: '3px',
                background: `linear-gradient(to right, ${c1}, ${c2})`,
              }} />
              {band.charAt(0).toUpperCase() + band.slice(1)}
            </span>
          );
        })}
        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span style={{
            display: 'inline-block',
            width: '14px',
            height: '12px',
            borderRadius: '2px',
            border: '2px solid #ff1744',
            background: 'rgba(255,23,68,0.12)',
          }} />
          异常
        </span>
      </div>
    </div>
  );
};
