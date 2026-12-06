// AeroTrack Price Intelligence Chart Engine (Live Multi-Date Google Flights Curve)

class AeroPriceTracker {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.points = [];
    this.data = null;
    this.hoverIndex = -1;
    this.animationProgress = 0;
  }

  init(canvasId) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this.setupCanvasDPI();

    window.addEventListener('resize', () => {
      this.setupCanvasDPI();
      this.render();
    });

    this.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(e));
    this.canvas.addEventListener('mouseleave', () => {
      this.hoverIndex = -1;
      this.render();
    });
  }

  setupCanvasDPI() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cssWidth = rect.width;
    this.cssHeight = rect.height;
  }

  setData(trendData) {
    this.data = trendData;
    const f = Array.isArray(trendData.forecast) ? trendData.forecast : [];
    const h = Array.isArray(trendData.history) ? trendData.history : [];

    const futurePts = f.map((pt) => ({
      dateStr: pt.dateStr,
      dayOfWeek: pt.dayOfWeek,
      price: pt.projectedPrice,
      nonstopPrice: pt.nonstopLowestPrice,
      isDip: pt.isDip,
      isHistory: false
    }));

    const historyPts = h.map((pt) => ({
      dateStr: pt.dateStr,
      dayOfWeek: pt.dayOfWeek,
      price: pt.price,
      isDip: pt.isBestDay,
      isHistory: Boolean(pt.isHistory)
    }));

    // Plot both Google Flights 60-day history (when available) and next 28-day live departure fares
    if (h.length >= 3 && f.length >= 3) {
      this.points = [...historyPts, ...futurePts];
    } else if (f.length >= 3) {
      this.points = futurePts;
    } else {
      this.points = [...historyPts, ...futurePts];
    }

    this.animationProgress = 0;
    this.animateDraw();
    this.updateRecommendationUI(trendData);
  }

  animateDraw() {
    if (this.animationProgress < 1) {
      this.animationProgress = Math.min(1, this.animationProgress + 0.1);
      this.render();
      requestAnimationFrame(() => this.animateDraw());
    } else {
      this.render();
    }
  }

  updateRecommendationUI(data) {
    const rec = data?.recommendation;
    if (!rec) return;

    const badge = document.getElementById('price-source-badge');
    const actionBadge = document.getElementById('price-action-badge');
    const summaryText = document.getElementById('price-rec-summary');
    const detailsText = document.getElementById('price-rec-details');
    const bestDayText = document.getElementById('price-best-day');
    const savingsText = document.getElementById('price-savings');
    const savingsLabel = document.getElementById('price-savings-label');
    const distNote = document.getElementById('price-distance-note');

    if (badge) {
      badge.textContent = data.isLiveCarrierData ? 'LIVE GOOGLE FLIGHTS CURVE' : 'BENCHMARK FALLBACK';
    }
    if (actionBadge) actionBadge.textContent = rec.action;
    if (summaryText) summaryText.textContent = rec.summary;
    if (detailsText) detailsText.textContent = rec.details;
    if (bestDayText) bestDayText.textContent = rec.bestBookingDayOfWeek || '—';
    if (savingsLabel) {
      savingsLabel.textContent = data.isLiveCarrierData ? 'Lowest Live Departure Fare (28d):' : 'Benchmark Fare:';
    }
    if (savingsText) savingsText.textContent = `₹${(data.lowestRecorded || data.currentPrice || 0).toLocaleString('en-IN')}`;
    if (distNote) {
      distNote.textContent = `${data.origin?.code || ''} ➔ ${data.destination?.code || ''} • ${(data.distanceKm || 0).toLocaleString('en-IN')} km`;
    }
  }

  handleMouseMove(e) {
    if (!this.points.length || !this.cssWidth) return;
    const rect = this.canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const padLeft = 70;
    const padRight = 24;
    const graphWidth = this.cssWidth - padLeft - padRight;
    const relativeX = mouseX - padLeft;

    if (relativeX < 0 || relativeX > graphWidth) {
      this.hoverIndex = -1;
      this.render();
      return;
    }

    const step = graphWidth / Math.max(1, this.points.length - 1);
    this.hoverIndex = Math.max(0, Math.min(this.points.length - 1, Math.round(relativeX / step)));
    this.render();
  }

  render() {
    if (!this.ctx || !this.points.length || !this.cssWidth) return;

    const ctx = this.ctx;
    const w = this.cssWidth;
    const h = this.cssHeight;
    ctx.clearRect(0, 0, w, h);

    const pts = this.points;
    const padLeft = 70;
    const padRight = 24;
    const padTop = 32;
    const padBottom = 42;
    const graphW = w - padLeft - padRight;
    const graphH = h - padTop - padBottom;

    const prices = pts.map((p) => p.price);
    const minP = Math.min(...prices) * 0.94;
    const maxP = Math.max(...prices) * 1.06;

    const getY = (price) => padTop + graphH - ((price - minP) / (maxP - minP || 1)) * graphH;
    const getX = (idx) => (pts.length === 1 ? padLeft + graphW / 2 : padLeft + (idx / (pts.length - 1)) * graphW);

    // Grid lines
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';

    for (let i = 0; i <= 4; i++) {
      const priceVal = Math.round(minP + (i / 4) * (maxP - minP));
      const yPos = padTop + graphH - (i / 4) * graphH;
      ctx.beginPath();
      ctx.moveTo(padLeft, yPos);
      ctx.lineTo(w - padRight, yPos);
      ctx.stroke();
      ctx.fillText(`₹${priceVal.toLocaleString('en-IN')}`, padLeft - 8, yPos + 4);
    }

    // X-axis date labels (evenly spaced so combined history + forecast never overlaps)
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    const labelStep = Math.max(1, Math.ceil(pts.length / 8));
    pts.forEach((p, idx) => {
      if (idx % labelStep === 0 || idx === pts.length - 1) {
        ctx.fillText(p.dateStr, getX(idx), h - 14);
      }
    });

    const hasHistory = pts.some((p) => p.isHistory);
    const hasFuture = pts.some((p) => !p.isHistory);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0062e3';
    ctx.fillText(
      this.data?.isLiveCarrierData
        ? (hasHistory && hasFuture ? 'GOOGLE FLIGHTS 60-DAY HISTORY + NEXT 28-DAY LIVE FARES' : 'LIVE GOOGLE FLIGHTS FARES (NEXT 28 DAYS)')
        : 'CORRIDOR FARE BENCHMARK',
      padLeft + 4,
      padTop - 10
    );

    // Subtle divider between observed history and upcoming departure dates
    if (hasHistory && hasFuture) {
      const splitIdx = pts.findIndex((p) => !p.isHistory);
      if (splitIdx > 0) {
        const splitX = getX(splitIdx);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(splitX, padTop);
        ctx.lineTo(splitX, h - padBottom);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Area + Line
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft - 8, 0, (graphW + 16) * this.animationProgress, h);
    ctx.clip();

    const grad = ctx.createLinearGradient(0, padTop, 0, h - padBottom);
    grad.addColorStop(0, 'rgba(0, 98, 227, 0.22)');
    grad.addColorStop(1, 'rgba(0, 98, 227, 0.0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(getX(0), getY(pts[0].price));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(getX(i), getY(pts[i].price));
    ctx.lineTo(getX(pts.length - 1), h - padBottom);
    ctx.lineTo(getX(0), h - padBottom);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#0062e3';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(getX(0), getY(pts[0].price));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(getX(i), getY(pts[i].price));
    ctx.stroke();

    // Data dots (highlight cheapest dip in emerald green, historical in slate)
    pts.forEach((p, idx) => {
      ctx.fillStyle = p.isDip ? '#059669' : (p.isHistory ? '#64748b' : '#0062e3');
      ctx.beginPath();
      ctx.arc(getX(idx), getY(p.price), p.isDip ? 5 : (pts.length > 35 ? 2.8 : 4), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = pts.length > 35 ? 1 : 1.5;
      ctx.stroke();
    });
    ctx.restore();

    if (this.hoverIndex !== -1 && pts[this.hoverIndex]) {
      const p = pts[this.hoverIndex];
      const ptX = getX(this.hoverIndex);
      const ptY = getY(p.price);

      ctx.strokeStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(ptX, padTop);
      ctx.lineTo(ptX, h - padBottom);
      ctx.stroke();

      const boxW = 185;
      const boxH = p.nonstopPrice ? 66 : 50;
      const boxX = Math.min(w - boxW - 8, Math.max(padLeft + 4, ptX - boxW / 2));
      const boxY = Math.max(padTop + 6, ptY - boxH - 12);
      ctx.fillStyle = '#05203c';
      ctx.fillRect(boxX, boxY, boxW, boxH);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '10.5px "JetBrains Mono", monospace';
      ctx.fillText(`${p.dayOfWeek}, ${p.dateStr}${p.isHistory ? ' (Hist)' : ''}`, boxX + 8, boxY + 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px "JetBrains Mono", monospace';
      ctx.fillText(`₹${p.price.toLocaleString('en-IN')}`, boxX + 8, boxY + 38);
      if (p.nonstopPrice) {
        ctx.fillStyle = '#34d399';
        ctx.font = '10.5px "JetBrains Mono", monospace';
        ctx.fillText(`Nonstop: ₹${p.nonstopPrice.toLocaleString('en-IN')}`, boxX + 8, boxY + 55);
      }
    }
  }
}

window.AeroPriceTracker = AeroPriceTracker;
