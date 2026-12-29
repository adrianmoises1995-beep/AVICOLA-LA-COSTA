import { store, EGG_TYPES } from './store.js';
import {
  calculateInventory,
  calculateSupplyInventory,
  calculateClientBalances,
  calculateBreakEven,
  calculateRateLinesReport,
  calculateProfitabilitySeries,
  getDebtorAgingSummary,
  formatCajasYCartones,
  formatShortDateES,
  getTodayISO
} from './calculations.js';
import {
  escapeHtml,
  formatMoney,
  formatBs,
  formatBsAmount,
  formatRate,
  formatNumber,
  showToast
} from './ui-helpers.js';

const EGG_COLORS = {
  Extra: '#D97706',
  A: '#2563EB',
  B: '#059669',
  C: '#7C3AED'
};

function renderInteractiveDonut(inv, tasaActiva, settings, selectedType) {
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const totalVal = EGG_TYPES.reduce((s, t) => s + (inv.byType[t]?.valorEstimado || 0), 0);

  if (totalVal <= 0) {
    return `
      <svg viewBox="0 0 164 164" class="dash-donut-svg" aria-label="Inventario sin valor actual">
        <circle cx="82" cy="82" r="${radius}" fill="none" stroke="#E5DEC9" stroke-width="22" />
        <text x="82" y="79" text-anchor="middle" class="donut-center-val">$0</text>
        <text x="82" y="96" text-anchor="middle" class="donut-center-sub">Sin stock</text>
      </svg>
    `;
  }

  let offset = 0;
  const segs = EGG_TYPES.map((t) => {
    const val = inv.byType[t]?.valorEstimado || 0;
    if (val <= 0) return '';
    const frac = val / totalVal;
    const dash = frac * circumference;
    const isSel = selectedType === t;
    const opacity = selectedType && !isSel ? 0.35 : 1;
    const seg = `<circle
      cx="82" cy="82" r="${radius}" fill="none"
      stroke="${EGG_COLORS[t]}"
      stroke-width="${isSel ? 27 : 22}"
      stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}"
      transform="rotate(-90 82 82)"
      style="cursor:pointer;transition:all 0.2s ease;opacity:${opacity}"
      data-dash-egg="${t}"
    />`;
    offset += dash;
    return seg;
  }).join('');

  const focusVal = selectedType ? (inv.byType[selectedType]?.valorEstimado || 0) : totalVal;
  const focusLabel = selectedType ? `Tipo ${selectedType}` : 'Total Huevos';

  return `
    <svg viewBox="0 0 164 164" class="dash-donut-svg" role="img" aria-label="Valor de inventario por tipo de huevo">
      <circle cx="82" cy="82" r="${radius}" fill="none" stroke="#F1ECE1" stroke-width="22" />
      ${segs}
      <text x="82" y="76" text-anchor="middle" class="donut-center-val">${escapeHtml(formatMoney(focusVal, settings))}</text>
      <text x="82" y="95" text-anchor="middle" class="donut-center-sub">${escapeHtml(focusLabel)}</text>
      <text x="82" y="109" text-anchor="middle" class="dash-donut-bs">${escapeHtml(tasaActiva > 0 ? formatBs(focusVal, tasaActiva) : '')}</text>
    </svg>
  `;
}

function renderRateHistoryChart(evolution, settings, selectedIdx) {
  const data = evolution.slice(-12);
  if (data.length === 0) {
    return `<p class="empty-state">Registra cobros o actualiza la tasa BCV para ver la gráfica histórica por tasa.</p>`;
  }

  const w = 640;
  const h = 230;
  const padL = 56;
  const padR = 54;
  const padT = 26;
  const padB = 42;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const maxUsd = Math.max(...data.map((d) => d.cobradoUsd), 10);
  const rates = data.map((d) => d.tasa).filter((r) => r > 0);
  const minRate = rates.length ? Math.min(...rates) * 0.96 : 0;
  const maxRate = rates.length ? Math.max(...rates) * 1.04 : 100;
  const rateSpan = Math.max(maxRate - minRate, 1);

  const stepX = data.length > 1 ? innerW / data.length : innerW;
  const barW = Math.min(34, stepX * 0.56);

  const bars = data.map((d, i) => {
    const cx = padL + i * stepX + stepX / 2;
    const bh = Math.max(d.cobradoUsd > 0 ? 4 : 0, (d.cobradoUsd / maxUsd) * innerH);
    const y = padT + innerH - bh;
    const isSel = selectedIdx === i;
    return `
      <g style="cursor:pointer" data-dash-rate-idx="${i}">
        <rect x="${cx - stepX / 2}" y="${padT}" width="${stepX}" height="${innerH}" fill="transparent" />
        <rect x="${cx - barW / 2}" y="${y}" width="${barW}" height="${bh}" rx="6"
          fill="${isSel ? '#047857' : '#34D399'}" opacity="${selectedIdx !== null && !isSel ? 0.45 : 0.92}" />
        <text x="${cx}" y="${h - 22}" text-anchor="middle" class="svg-axis-label">${escapeHtml(formatShortDateES(d.fecha))}</text>
        <text x="${cx}" y="${h - 9}" text-anchor="middle" class="svg-axis-sub">${d.tasa > 0 ? formatNumber(d.tasa, 0) : ''}</text>
      </g>
    `;
  }).join('');

  const points = data.map((d, i) => {
    const cx = padL + i * stepX + stepX / 2;
    const cy = padT + innerH - (((d.tasa || minRate) - minRate) / rateSpan) * innerH;
    return { cx, cy, d, i };
  });

  const polyline = points.map((p) => `${p.cx.toFixed(1)},${p.cy.toFixed(1)}`).join(' ');
  const dots = points.map((p) => `
    <circle cx="${p.cx}" cy="${p.cy}" r="${selectedIdx === p.i ? 6 : 4}" fill="#B45309" stroke="#fff" stroke-width="2"
      style="cursor:pointer" data-dash-rate-idx="${p.i}" />
  `).join('');

  const gridLines = [0, 0.5, 1].map((f) => {
    const gy = padT + innerH - f * innerH;
    const valUsd = f * maxUsd;
    const valRate = minRate + f * rateSpan;
    return `
      <line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" stroke="#E5DEC9" stroke-dasharray="3 3" />
      <text x="${padL - 8}" y="${gy + 4}" text-anchor="end" class="svg-axis-label">$${Math.round(valUsd)}</text>
      <text x="${w - padR + 8}" y="${gy + 4}" text-anchor="start" class="svg-axis-rate">${Math.round(valRate)}</text>
    `;
  }).join('');

  return `
    <div class="svg-scroll-wrap">
      <svg viewBox="0 0 ${w} ${h}" class="dash-chart-svg" role="img" aria-label="Evolución de cobros USD y tasa BCV">
        ${gridLines}
        ${bars}
        ${points.length > 1 ? `<polyline points="${polyline}" fill="none" stroke="#B45309" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />` : ''}
        ${dots}
        <text x="${padL}" y="13" class="svg-legend-tag" fill="#047857">■ Cobrado USD</text>
        <text x="${padL + 112}" y="13" class="svg-legend-tag" fill="#B45309">● Tasa Bs./USD</text>
      </svg>
    </div>
  `;
}

function renderProfitabilityChart(series, settings, selectedIdx) {
  if (!series || series.length === 0) {
    return `<p class="empty-state">No hay movimientos suficientes para graficar rentabilidad.</p>`;
  }

  const w = 660;
  const h = 240;
  const padL = 56;
  const padR = 20;
  const padT = 26;
  const padB = 42;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const maxAbs = Math.max(
    ...series.flatMap((s) => [s.ingresosUsd, s.costosUsd, Math.abs(s.utilidadUsd)]),
    10
  );
  const stepX = innerW / series.length;
  const barW = Math.min(20, stepX * 0.25);

  const gridLines = [0, 0.5, 1].map((f) => {
    const gy = padT + innerH - f * innerH;
    return `
      <line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" stroke="#E5DEC9" stroke-dasharray="3 3" />
      <text x="${padL - 8}" y="${gy + 4}" text-anchor="end" class="svg-axis-label">$${Math.round(f * maxAbs)}</text>
    `;
  }).join('');

  const groups = series.map((s, i) => {
    const cx = padL + i * stepX + stepX / 2;
    const hIng = Math.max(s.ingresosUsd > 0 ? 3 : 0, (s.ingresosUsd / maxAbs) * innerH);
    const hCos = Math.max(s.costosUsd > 0 ? 3 : 0, (s.costosUsd / maxAbs) * innerH);
    const hUtil = Math.max(Math.abs(s.utilidadUsd) > 0 ? 3 : 0, (Math.abs(s.utilidadUsd) / maxAbs) * innerH);
    const isSel = selectedIdx === i;
    const op = selectedIdx !== null && !isSel ? 0.42 : 0.95;

    return `
      <g style="cursor:pointer" data-dash-profit-idx="${i}">
        <rect x="${cx - stepX / 2}" y="${padT}" width="${stepX}" height="${innerH + 4}" rx="6"
          fill="${isSel ? 'rgba(180,83,9,0.08)' : 'transparent'}" />
        <rect x="${cx - barW * 1.55}" y="${padT + innerH - hIng}" width="${barW}" height="${hIng}" rx="4" fill="#10B981" opacity="${op}" />
        <rect x="${cx - barW * 0.5}" y="${padT + innerH - hCos}" width="${barW}" height="${hCos}" rx="4" fill="#EF4444" opacity="${op}" />
        <rect x="${cx + barW * 0.55}" y="${padT + innerH - hUtil}" width="${barW}" height="${hUtil}" rx="4"
          fill="${s.utilidadUsd >= 0 ? '#2563EB' : '#F59E0B'}" opacity="${op}" />
        <text x="${cx}" y="${h - 20}" text-anchor="middle" class="svg-axis-label">${escapeHtml(s.label)}</text>
        <text x="${cx}" y="${h - 7}" text-anchor="middle" class="svg-axis-sub" fill="${s.utilidadUsd >= 0 ? '#047857' : '#B45309'}">${s.utilidadUsd >= 0 ? '+' : ''}${Math.round(s.utilidadUsd)}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="svg-scroll-wrap">
      <svg viewBox="0 0 ${w} ${h}" class="dash-chart-svg" role="img" aria-label="Rentabilidad: ingresos, costos y utilidad neta">
        ${gridLines}
        ${groups}
        <text x="${padL}" y="13" class="svg-legend-tag" fill="#10B981">■ Cobrado</text>
        <text x="${padL + 84}" y="13" class="svg-legend-tag" fill="#EF4444">■ Costos</text>
        <text x="${padL + 152}" y="13" class="svg-legend-tag" fill="#2563EB">■ Ganancia</text>
        <text x="${padL + 230}" y="13" class="svg-legend-tag" fill="#F59E0B">■ Pérdida</text>
      </svg>
    </div>
  `;
}

function renderBreakEvenChart(be, settings) {
  const fixedDaily = Math.max(0, be.totalCostosFijosYAlimentoDiario || 0);
  const varCost = Math.max(0, be.costoSeparadorPorCarton || 0);
  const price = Math.max(0.01, be.precioPromedioCarton || 5);
  const peCart = Math.max(0, be.peCartonesDia || 0);
  const realCart = Math.max(0, be.promedioRealCartonesDia || 0);

  const maxX = Math.max(peCart * 1.8, realCart * 1.4, 20);
  const maxY = Math.max(maxX * price, fixedDaily + maxX * varCost, 50);

  const w = 640;
  const h = 230;
  const padL = 56;
  const padR = 24;
  const padT = 24;
  const padB = 38;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const sx = (x) => padL + (x / maxX) * innerW;
  const sy = (y) => padT + innerH - (y / maxY) * innerH;

  const revEndY = maxX * price;
  const costEndY = fixedDaily + maxX * varCost;
  const peY = peCart * price;
  const realRevY = realCart * price;

  const gridLines = [0, 0.5, 1].map((f) => {
    const gy = padT + innerH - f * innerH;
    return `
      <line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" stroke="#E5DEC9" stroke-dasharray="3 3" />
      <text x="${padL - 8}" y="${gy + 4}" text-anchor="end" class="svg-axis-label">$${Math.round(f * maxY)}</text>
    `;
  }).join('');

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const val = Math.round(f * maxX);
    return `<text x="${sx(val)}" y="${h - 14}" text-anchor="middle" class="svg-axis-label">${val} c.</text>`;
  }).join('');

  const profitPolygon = peCart < maxX
    ? `<polygon points="${sx(peCart)},${sy(peY)} ${sx(maxX)},${sy(revEndY)} ${sx(maxX)},${sy(costEndY)}" fill="rgba(16,185,129,0.16)" />`
    : '';
  const lossPolygon = peCart > 0
    ? `<polygon points="${sx(0)},${sy(fixedDaily)} ${sx(peCart)},${sy(peY)} ${sx(0)},${sy(0)}" fill="rgba(239,68,68,0.12)" />`
    : '';

  return `
    <div class="svg-scroll-wrap">
      <svg viewBox="0 0 ${w} ${h}" class="dash-chart-svg" role="img" aria-label="Gráfica del punto de equilibrio diario">
        ${gridLines}
        ${lossPolygon}
        ${profitPolygon}
        <line x1="${sx(0)}" y1="${sy(fixedDaily)}" x2="${sx(maxX)}" y2="${sy(costEndY)}" stroke="#DC2626" stroke-width="2.5" />
        <line x1="${sx(0)}" y1="${sy(0)}" x2="${sx(maxX)}" y2="${sy(revEndY)}" stroke="#059669" stroke-width="2.5" />
        ${peCart > 0 && peCart <= maxX ? `
          <line x1="${sx(peCart)}" y1="${sy(peY)}" x2="${sx(peCart)}" y2="${padT + innerH}" stroke="#B45309" stroke-dasharray="4 3" />
          <circle cx="${sx(peCart)}" cy="${sy(peY)}" r="6" fill="#B45309" stroke="#fff" stroke-width="2" />
          <text x="${Math.min(w - 76, Math.max(padL + 60, sx(peCart)))}" y="${Math.max(padT + 14, sy(peY) - 12)}" text-anchor="middle" class="svg-callout">
            Equilibrio: ${formatNumber(peCart, 1)} c/d
          </text>
        ` : ''}
        ${realCart > 0 && realCart <= maxX ? `
          <circle cx="${sx(realCart)}" cy="${sy(realRevY)}" r="6" fill="#2563EB" stroke="#fff" stroke-width="2" />
          <text x="${Math.min(w - 60, Math.max(padL + 50, sx(realCart)))}" y="${Math.min(padT + innerH - 8, sy(realRevY) + 18)}" text-anchor="middle" class="svg-callout-blue">
            Hoy prom: ${formatNumber(realCart, 1)} c/d
          </text>
        ` : ''}
        ${xTicks}
        <text x="${padL}" y="13" class="svg-legend-tag" fill="#059669">● Ingresos/día</text>
        <text x="${padL + 100}" y="13" class="svg-legend-tag" fill="#DC2626">● Costos/día</text>
        <text x="${padL + 188}" y="13" class="svg-legend-tag" fill="#B45309">● Punto Equilibrio</text>
        <text x="${padL + 314}" y="13" class="svg-legend-tag" fill="#2563EB">● Tu promedio real</text>
      </svg>
    </div>
  `;
}

export function renderDashboardView(container, state, dashState, onRerender) {
  const { settings, clients = [], sales = [] } = state;
  const tasaOficial = Math.round((Number(settings?.tasaBCV) || 939.32) * 100) / 100;
  const tasaActiva = dashState.tasaSimulada && Number(dashState.tasaSimulada) > 0
    ? Math.round(Number(dashState.tasaSimulada) * 100) / 100
    : tasaOficial;
  const isSimulated = Math.abs(tasaActiva - tasaOficial) >= 0.01;

  const inv = calculateInventory(state);
  const supplyInv = calculateSupplyInventory(state);
  const { deudores, totalPorCobrar } = calculateClientBalances(clients, sales);
  const be = calculateBreakEven(state);
  const rateReport = calculateRateLinesReport(state, tasaActiva);
  const prof = calculateProfitabilitySeries(state, dashState.rentGranularity || 'mes');

  const invTotalHuevosUsd = inv.valorInventarioEstimado || 0;
  const invSepUsd = supplyInv.separadores.valorStock || 0;
  const invAlimUsd = supplyInv.alimento.valorStock || 0;
  const invPatrimonioTotalUsd = invTotalHuevosUsd + invSepUsd + invAlimUsd;

  const evoSlice = rateReport.rateEvolution.slice(-12);
  const selRate = dashState.selectedRateIdx !== null ? evoSlice[dashState.selectedRateIdx] : null;
  const selProfit = dashState.selectedProfitIdx !== null ? prof.series[dashState.selectedProfitIdx] : prof.current;
  const selEgg = dashState.selectedEggType ? inv.byType[dashState.selectedEggType] : null;

  const maxDeudor = Math.max(...deudores.map((d) => d.saldoPendiente), 1);
  const beStatusOk = be.diferenciaVsEquilibrio >= 0;

  const sliderMin = Math.max(1, Math.round(tasaOficial * 0.5));
  const sliderMax = Math.max(sliderMin + 10, Math.round(tasaOficial * 1.8));

  container.innerHTML = `
    <!-- BARRA INTERACTIVA DE TASA DEL DÍA -->
    <section class="dash-rate-bar">
      <div class="dash-rate-left">
        <div class="dash-rate-title">
          <span class="dash-live-dot"></span>
          <strong>Tasa del Día Activa:</strong>
          <span class="dash-rate-big">${formatRate(tasaActiva)} / USD</span>
          ${isSimulated ? '<span class="badge badge-amber">Simulada</span>' : '<span class="badge badge-green">BCV Oficial / App</span>'}
        </div>
        <div class="small muted">
          ${isSimulated
            ? `Estás simulando una tasa distinta a la guardada (${formatRate(tasaOficial)}). El inventario y lo que te deben se recalculan en vivo.`
            : `Inventario y cuentas por cobrar calculados a la tasa del día. Lo cobrado conserva la tasa real de cada día.`}
        </div>
      </div>

      <div class="dash-rate-controls">
        <input type="range" id="dash-tasa-slider" min="${sliderMin}" max="${sliderMax}" step="1" value="${Math.round(tasaActiva)}" aria-label="Simular tasa del día" />
        <div class="dash-rate-btns">
          <input type="number" id="dash-tasa-input" min="0.01" step="any" value="${tasaActiva}" class="dash-rate-input" aria-label="Tasa BCV en bolívares" />
          ${isSimulated ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-dash-reset-rate">↺ Oficial</button>` : ''}
          <button type="button" class="btn btn-primary btn-sm" id="btn-dash-refresh-bcv">🔄 BCV</button>
        </div>
      </div>
    </section>

    <!-- 4 KPI PRINCIPALES -->
    <section class="dash-kpi-grid">
      <article class="dash-kpi dash-kpi-amber">
        <span class="dash-kpi-label">🥚 Inventario Huevos (Tasa del día)</span>
        <strong class="dash-kpi-usd">${formatMoney(invTotalHuevosUsd, settings)}</strong>
        <div class="dash-kpi-bs">${formatBs(invTotalHuevosUsd, tasaActiva)}</div>
        <p class="dash-kpi-foot">${formatNumber(inv.totalDisponibleCartones, 1)} cartones · ${formatNumber(inv.totalDisponibleHuevos, 0)} huevos listos para vender</p>
      </article>

      <article class="dash-kpi dash-kpi-blue">
        <span class="dash-kpi-label">⏳ Me Deben / Por Cobrar (Tasa del día)</span>
        <strong class="dash-kpi-usd">${formatMoney(totalPorCobrar, settings)}</strong>
        <div class="dash-kpi-bs">${formatBs(totalPorCobrar, tasaActiva)}</div>
        <p class="dash-kpi-foot">${deudores.length} cliente(s) con saldo pendiente · actualizado a ${formatRate(tasaActiva)}</p>
      </article>

      <article class="dash-kpi dash-kpi-green">
        <span class="dash-kpi-label">✅ Cobrado (Histórico real por tasa)</span>
        <strong class="dash-kpi-usd">${formatMoney(rateReport.totals.totalCobradoUsd, settings)}</strong>
        <div class="dash-kpi-bs">${formatBsAmount(rateReport.totals.totalCobradoBs)} reales</div>
        <p class="dash-kpi-foot">
          Hoy equivaldría a ${formatBsAmount(rateReport.totals.totalCobradoEquivHoyBs)}
          <span class="${rateReport.totals.diferenciaVsHoyBs >= 0 ? 'text-green' : 'text-red'}">(${rateReport.totals.diferenciaVsHoyBs >= 0 ? '+' : ''}${formatBsAmount(rateReport.totals.diferenciaVsHoyBs)})</span>
        </p>
      </article>

      <article class="dash-kpi ${beStatusOk ? 'dash-kpi-emerald' : 'dash-kpi-red'}">
        <span class="dash-kpi-label">⚖️ Punto de Equilibrio Diario</span>
        <strong class="dash-kpi-usd">${formatNumber(be.peCartonesDia, 1)} cart./día</strong>
        <div class="dash-kpi-bs">${beStatusOk ? '✅ Por encima del equilibrio' : '⚠️ Por debajo del equilibrio'}</div>
        <p class="dash-kpi-foot">
          Prom. real: <strong>${formatNumber(be.promedioRealCartonesDia, 1)} cart./día</strong> (${be.diferenciaVsEquilibrio >= 0 ? '+' : ''}${formatNumber(be.diferenciaVsEquilibrio, 1)} c/d)
        </p>
      </article>
    </section>

    <!-- FILA 1: INVENTARIO DE HUEVOS + INSUMOS (SEPARADORES Y ALIMENTO) -->
    <section class="dash-two-col">
      <article class="card dash-card">
        <div class="card-head">
          <div>
            <h2>🥚 Inventario en Dólares y Bolívares</h2>
            <p class="muted small">Toca un color o barra para ver el detalle. Valorado a ${formatRate(tasaActiva)}</p>
          </div>
          ${dashState.selectedEggType ? `<button type="button" class="btn btn-secondary btn-xs" id="btn-dash-clear-egg">Ver todo</button>` : ''}
        </div>

        <div class="dash-inv-layout">
          <div class="stats-donut-box">
            ${renderInteractiveDonut(inv, tasaActiva, settings, dashState.selectedEggType)}
          </div>
          <div class="dash-egg-bars">
            ${EGG_TYPES.map((t) => {
              const item = inv.byType[t];
              const pct = invTotalHuevosUsd > 0 ? Math.min(100, (item.valorEstimado / invTotalHuevosUsd) * 100) : 0;
              const isSel = dashState.selectedEggType === t;
              return `
                <div class="dash-bar-row ${isSel ? 'is-selected' : ''}" data-dash-egg="${t}" style="cursor:pointer;">
                  <div class="stats-bar-head">
                    <span><span class="stats-color-dot" style="background:${EGG_COLORS[t]}"></span><strong>Tipo ${t}</strong> <small class="muted">(${formatNumber(item.disponibleCartones, 1)} cart.)</small></span>
                    <span><strong>${formatMoney(item.valorEstimado, settings)}</strong></span>
                  </div>
                  <div class="stats-bar-track">
                    <div class="stats-bar-fill" style="width:${pct.toFixed(1)}%;background:${EGG_COLORS[t]}"></div>
                  </div>
                  <div class="small muted">${escapeHtml(item.textoCajasCartones)} · ${formatBs(item.valorEstimado, tasaActiva)}</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        ${selEgg ? `
          <div class="dash-insight-box mt-sm">
            <strong>Tipo ${selEgg.tipo} seleccionado:</strong> ${formatNumber(selEgg.disponibleCartones, 1)} cartones (${formatNumber(selEgg.disponibleHuevos, 0)} huevos) ·
            Valor: <strong>${formatMoney(selEgg.valorEstimado, settings)}</strong> = <strong>${formatBs(selEgg.valorEstimado, tasaActiva)}</strong>
            · Precio/cartón: ${formatMoney(settings?.precios?.[selEgg.tipo]?.carton || 0, settings)}.
          </div>
        ` : ''}
      </article>

      <article class="card dash-card">
        <div class="card-head">
          <div>
            <h2>📦 Inventario de Separadores y Alimento</h2>
            <p class="muted small">Control tipo almacén: cuánto tienes hoy y cuántos días te alcanza</p>
          </div>
          <span class="badge badge-neutral">Total: ${formatMoney(invPatrimonioTotalUsd, settings)}</span>
        </div>

        <div class="dash-shelf-grid">
          <!-- Separadores -->
          <div class="dash-shelf-card ${supplyInv.separadores.disponible < 0 ? 'shelf-danger' : (supplyInv.separadores.diasRestantes !== null && supplyInv.separadores.diasRestantes < 7 ? 'shelf-warn' : 'shelf-ok')}">
            <div class="shelf-head">
              <span class="shelf-icon">🗂️</span>
              <div>
                <strong>Separadores (Cartones vacíos)</strong>
                <div class="small muted">Se descuenta 1 por cada cartón producido</div>
              </div>
              <span class="badge ${supplyInv.separadores.disponible < 0 ? 'badge-red' : 'badge-green'}">
                ${supplyInv.separadores.disponible < 0 ? 'Faltante' : (supplyInv.separadores.diasRestantes !== null ? `~${formatNumber(supplyInv.separadores.diasRestantes, 1)} días` : 'OK')}
              </span>
            </div>
            <div class="shelf-qty">${formatNumber(supplyInv.separadores.disponible, 1)} <small>unidades</small></div>
            <div class="stats-bar-track">
              <div class="stats-bar-fill" style="width:${(() => {
                const total = Math.max(1, supplyInv.separadores.inicial + supplyInv.separadores.comprados);
                return Math.max(4, Math.min(100, (Math.max(0, supplyInv.separadores.disponible) / total) * 100));
              })().toFixed(1)}%;background:${supplyInv.separadores.disponible < 0 ? '#DC2626' : '#059669'}"></div>
            </div>
            <div class="shelf-meta">
              <span>Entradas: <strong>${formatNumber(supplyInv.separadores.inicial + supplyInv.separadores.comprados, 1)}</strong></span>
              <span>Usados: <strong>${formatNumber(supplyInv.separadores.consumidos, 1)}</strong></span>
              <span>Valor: <strong>${formatMoney(invSepUsd, settings)}</strong> (${formatBs(invSepUsd, tasaActiva)})</span>
            </div>
          </div>

          <!-- Alimento -->
          <div class="dash-shelf-card ${supplyInv.alimento.disponible < 0 ? 'shelf-danger' : (supplyInv.alimento.diasRestantes !== null && supplyInv.alimento.diasRestantes < 7 ? 'shelf-warn' : 'shelf-ok')}">
            <div class="shelf-head">
              <span class="shelf-icon">🌾</span>
              <div>
                <strong>Alimento (Sacos)</strong>
                <div class="small muted">Consumo prom: ${formatNumber(supplyInv.alimento.consumoDiario, 2)} sacos/día</div>
              </div>
              <span class="badge ${supplyInv.alimento.disponible < 0 ? 'badge-red' : 'badge-green'}">
                ${supplyInv.alimento.disponible < 0 ? 'Faltante' : (supplyInv.alimento.diasRestantes !== null ? `~${formatNumber(supplyInv.alimento.diasRestantes, 1)} días` : 'OK')}
              </span>
            </div>
            <div class="shelf-qty">${formatNumber(supplyInv.alimento.disponible, 2)} <small>sacos</small></div>
            <div class="stats-bar-track">
              <div class="stats-bar-fill" style="width:${(() => {
                const total = Math.max(1, supplyInv.alimento.inicial + supplyInv.alimento.comprados);
                return Math.max(4, Math.min(100, (Math.max(0, supplyInv.alimento.disponible) / total) * 100));
              })().toFixed(1)}%;background:${supplyInv.alimento.disponible < 0 ? '#DC2626' : '#D97706'}"></div>
            </div>
            <div class="shelf-meta">
              <span>Entradas: <strong>${formatNumber(supplyInv.alimento.inicial + supplyInv.alimento.comprados, 1)}</strong></span>
              <span>Consumido: <strong>${formatNumber(supplyInv.alimento.consumidos, 2)}</strong></span>
              <span>Valor: <strong>${formatMoney(invAlimUsd, settings)}</strong> (${formatBs(invAlimUsd, tasaActiva)})</span>
            </div>
          </div>
        </div>

        <div class="dash-insight-box mt-sm">
          <strong>Inventario Total Patrimonial (Huevos + Separadores + Alimento):</strong>
          <span class="text-green"><strong>${formatMoney(invPatrimonioTotalUsd, settings)}</strong></span>
          · <strong>${formatBs(invPatrimonioTotalUsd, tasaActiva)}</strong>
        </div>
      </article>
    </section>

    <!-- FILA 2: RENTABILIDAD POR DÍA, SEMANA Y MES -->
    <section class="card dash-card">
      <div class="card-head">
        <div>
          <h2>📊 Rentabilidad por Día, Semana y Mes</h2>
          <p class="muted small">Compara lo que entra (cobrado), lo que sale (gastos) y tu ganancia neta. Toca una columna para ver el detalle.</p>
        </div>
        <div class="segmented-pills three-cols" style="min-width:250px;">
          <button type="button" class="seg-btn ${dashState.rentGranularity === 'dia' ? 'active' : ''}" data-dash-gran="dia"><strong>Día</strong></button>
          <button type="button" class="seg-btn ${dashState.rentGranularity === 'semana' ? 'active' : ''}" data-dash-gran="semana"><strong>Semana</strong></button>
          <button type="button" class="seg-btn ${dashState.rentGranularity === 'mes' ? 'active' : ''}" data-dash-gran="mes"><strong>Mes</strong></button>
        </div>
      </div>

      ${renderProfitabilityChart(prof.series, settings, dashState.selectedProfitIdx)}

      <div class="dash-profit-detail mt-sm">
        <div class="cost-pill">
          <span>Período seleccionado</span>
          <strong>${escapeHtml(selProfit.fullLabel || selProfit.label)}</strong>
        </div>
        <div class="cost-pill">
          <span>Ingresos Cobrados</span>
          <strong class="text-green">${formatMoney(selProfit.ingresosUsd, settings)} <small class="muted">(${formatBsAmount(selProfit.ingresosBs)})</small></strong>
        </div>
        <div class="cost-pill">
          <span>Costos / Gastos</span>
          <strong class="text-red">${formatMoney(selProfit.costosUsd, settings)} <small class="muted">(${formatBsAmount(selProfit.costosBs)})</small></strong>
        </div>
        <div class="cost-pill">
          <span>Utilidad Neta (${selProfit.margenPct}%)</span>
          <strong class="${selProfit.utilidadUsd >= 0 ? 'text-green' : 'text-red'}">
            ${selProfit.utilidadUsd >= 0 ? '+' : ''}${formatMoney(selProfit.utilidadUsd, settings)}
          </strong>
        </div>
      </div>

      <div class="dash-insight-box mt-xs">
        💡 <strong>En palabras simples:</strong> En <strong>${escapeHtml(selProfit.fullLabel || selProfit.label)}</strong>
        cobraste <strong>${formatMoney(selProfit.ingresosUsd, settings)}</strong> y gastaste <strong>${formatMoney(selProfit.costosUsd, settings)}</strong>,
        dejando un resultado neto de <strong class="${selProfit.utilidadUsd >= 0 ? 'text-green' : 'text-red'}">${formatMoney(selProfit.utilidadUsd, settings)}</strong>
        (${selProfit.utilidadUsd >= 0 ? 'ganancia' : 'diferencia negativa / inversión pendiente por recuperar'}).
      </div>
    </section>

    <!-- FILA 3: HISTÓRICO DE COBROS POR CADA TASA DEL DÍA -->
    <section class="card dash-card">
      <div class="card-head">
        <div>
          <h2>💱 Histórico: Cómo he Cobrado a Cada Tasa del Día</h2>
          <p class="muted small">Barras verdes = USD cobrados ese día · Línea marrón = Tasa BCV (Bs./USD). Toca un punto para inspeccionarlo.</p>
        </div>
        <div class="segmented-pills two-cols" style="min-width:200px;">
          <button type="button" class="seg-btn ${dashState.rateTableMode === 'fecha' ? 'active' : ''}" data-dash-rtmode="fecha"><strong>Por Fecha</strong></button>
          <button type="button" class="seg-btn ${dashState.rateTableMode === 'tasa' ? 'active' : ''}" data-dash-rtmode="tasa"><strong>Por Tasa</strong></button>
        </div>
      </div>

      ${renderRateHistoryChart(rateReport.rateEvolution, settings, dashState.selectedRateIdx)}

      ${selRate ? `
        <div class="dash-insight-box mt-xs mb-sm">
          <strong>📅 ${formatShortDateES(selRate.fecha)}</strong> · Tasa: <strong>${formatRate(selRate.tasa)}</strong> ·
          Cobrado: <strong class="text-green">${formatMoney(selRate.cobradoUsd, settings)}</strong> = <strong>${formatBsAmount(selRate.cobradoBs)}</strong> (${selRate.cobrosCount} cobro(s))
        </div>
      ` : ''}

      ${rateReport.lines.length > 0 ? `
        <div class="table-wrap mt-sm">
          <table class="data-table">
            <thead>
              <tr>
                <th>${dashState.rateTableMode === 'tasa' ? 'Tasa (Bs./USD)' : 'Fecha'}</th>
                ${dashState.rateTableMode === 'tasa' ? '<th>Días</th>' : '<th class="text-right">Tasa del Día</th>'}
                <th class="text-right">Cobrado USD</th>
                <th class="text-right">Cobrado Bs. (ese día)</th>
                <th class="text-right">Hoy Equivaldría (Bs.)</th>
                <th class="text-right">Diferencia vs Hoy</th>
              </tr>
            </thead>
            <tbody>
              ${(dashState.rateTableMode === 'tasa' ? rateReport.byRateTier : rateReport.lines).filter((l) => l.cobradoUsd > 0 || l.vendidoUsd > 0).slice(0, 15).map((l) => `
                <tr>
                  <td><strong>${dashState.rateTableMode === 'tasa' ? formatRate(l.tasa) : formatShortDateES(l.fecha)}</strong></td>
                  ${dashState.rateTableMode === 'tasa'
                    ? `<td class="small">${l.fechasCount} día(s)</td>`
                    : `<td class="text-right"><strong>${formatRate(l.tasa)}</strong></td>`
                  }
                  <td class="text-right text-green"><strong>${l.cobradoUsd > 0 ? formatMoney(l.cobradoUsd, settings) : '—'}</strong></td>
                  <td class="text-right small">${l.cobradoBs > 0 ? formatBsAmount(l.cobradoBs) : '—'}</td>
                  <td class="text-right small">${l.cobradoUsd > 0 ? formatBsAmount(l.cobradoEquivHoyBs) : '—'}</td>
                  <td class="text-right small ${l.diferenciaVsHoyBs >= 0 ? 'text-green' : 'text-red'}">${l.cobradoUsd > 0 ? `${l.diferenciaVsHoyBs >= 0 ? '+' : ''}${formatBsAmount(l.diferenciaVsHoyBs)}` : '—'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="empty-state">Aún no hay cobros históricos para comparar por tasa.</p>'}
    </section>

    <!-- FILA 4: PUNTO DE EQUILIBRIO + QUIÉN ME DEBE -->
    <section class="dash-two-col">
      <article class="card dash-card">
        <div class="card-head">
          <div>
            <h2>⚖️ Punto de Equilibrio (Explicado Fácil)</h2>
            <p class="muted small">Dónde los ingresos alcanzan para cubrir TODOS tus gastos diarios</p>
          </div>
          <span class="badge ${beStatusOk ? 'badge-green' : 'badge-red'}">${beStatusOk ? '✅ Ganando' : '⚠️ Bajo meta'}</span>
        </div>

        ${renderBreakEvenChart(be, settings)}

        <div class="cost-breakdown-grid mt-sm">
          <div class="cost-pill">
            <span>Costo real de 1 cartón</span>
            <strong>${formatMoney(be.costoTotalContablePorCarton, settings)}</strong>
            <small class="muted">${formatBs(be.costoTotalContablePorCarton, tasaActiva)}</small>
          </div>
          <div class="cost-pill">
            <span>Meta diaria para no perder</span>
            <strong>${formatNumber(be.peCartonesDia, 1)} cart./día</strong>
            <small class="muted">${formatNumber(be.peCajasDia, 2)} cajas/día</small>
          </div>
          <div class="cost-pill">
            <span>Tu producción promedio</span>
            <strong class="${beStatusOk ? 'text-green' : 'text-red'}">${formatNumber(be.promedioRealCartonesDia, 1)} cart./día</strong>
            <small class="muted">${be.diasAnalizados} día(s) medidos</small>
          </div>
          <div class="cost-pill">
            <span>Precio sugerido (+20% / +30%)</span>
            <strong class="text-green">${formatMoney(be.precioSugeridoMargen20, settings)} – ${formatMoney(be.precioSugeridoMargen30, settings)}</strong>
            <small class="muted">${formatBs(be.precioSugeridoMargen20, tasaActiva)}</small>
          </div>
        </div>
      </article>

      <article class="card dash-card">
        <div class="card-head">
          <div>
            <h2>🧾 Quién Me Debe Hoy (Tasa ${formatRate(tasaActiva)})</h2>
            <p class="muted small">Deuda activa valorada a la tasa del día</p>
          </div>
          <span class="badge badge-amber">${formatMoney(totalPorCobrar, settings)}</span>
        </div>

        ${deudores.length === 0 ? `
          <div class="empty-state">🎉 ¡Excelente! Nadie te debe dinero en este momento.</div>
        ` : `
          <div class="list-stack">
            ${deudores.map((d) => {
              const pct = Math.max(5, (d.saldoPendiente / maxDeudor) * 100);
              const ag = getDebtorAgingSummary(d, getTodayISO());
              return `
                <div class="stats-bar-card">
                  <div class="stats-bar-head">
                    <div class="list-title"><strong>${escapeHtml(d.nombre)}</strong> <small class="muted">(${d.pendientesCount} fact.)</small> <span class="badge ${ag.badgeClass}">${escapeHtml(ag.label)}</span></div>
                    <div class="debtor-amount-row">
                      <strong class="text-red">${formatMoney(d.saldoPendiente, settings)}</strong>
                      <span class="small muted">(${formatBs(d.saldoPendiente, tasaActiva)})</span>
                    </div>
                  </div>
                  <div class="stats-bar-track">
                    <div class="stats-bar-fill" style="width:${pct.toFixed(1)}%;background:${ag.dias > 30 ? '#DC2626' : '#D97706'}"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </article>
    </section>

    <div class="dash-footer-note">
      Actualizado al ${escapeHtml(getTodayISO())} · Los cálculos de inventario y cuentas por cobrar usan la tasa seleccionada arriba (${formatRate(tasaActiva)}). Los cobros históricos muestran el monto real en bolívares de cada fecha.
    </div>
  `;

  // Bind interactive controls
  const slider = container.querySelector('#dash-tasa-slider');
  const tasaInput = container.querySelector('#dash-tasa-input');

  slider?.addEventListener('input', (e) => {
    dashState.tasaSimulada = Number(e.target.value) || tasaOficial;
    if (tasaInput) tasaInput.value = dashState.tasaSimulada;
    onRerender();
  });

  tasaInput?.addEventListener('change', (e) => {
    const val = Number(String(e.target.value).replace(',', '.'));
    if (Number.isFinite(val) && val > 0) {
      dashState.tasaSimulada = val;
      onRerender();
    }
  });

  container.querySelector('#btn-dash-reset-rate')?.addEventListener('click', () => {
    dashState.tasaSimulada = null;
    onRerender();
  });

  container.querySelector('#btn-dash-refresh-bcv')?.addEventListener('click', async () => {
    const res = await store.refreshBcvRate({ force: true, silent: false });
    if (res.ok) {
      dashState.tasaSimulada = null;
      showToast(`Tasa BCV actualizada: ${formatRate(res.rate)}`);
      onRerender();
    } else {
      showToast(res.error || 'No se pudo consultar la tasa BCV', 'warning');
    }
  });

  container.querySelectorAll('[data-dash-egg]').forEach((el) => {
    el.addEventListener('click', () => {
      const t = el.dataset.dashEgg;
      dashState.selectedEggType = dashState.selectedEggType === t ? null : t;
      onRerender();
    });
  });

  container.querySelector('#btn-dash-clear-egg')?.addEventListener('click', () => {
    dashState.selectedEggType = null;
    onRerender();
  });

  container.querySelectorAll('[data-dash-gran]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dashState.rentGranularity = btn.dataset.dashGran;
      dashState.selectedProfitIdx = null;
      onRerender();
    });
  });

  container.querySelectorAll('[data-dash-profit-idx]').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.dashProfitIdx);
      dashState.selectedProfitIdx = dashState.selectedProfitIdx === idx ? null : idx;
      onRerender();
    });
  });

  container.querySelectorAll('[data-dash-rate-idx]').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.dashRateIdx);
      dashState.selectedRateIdx = dashState.selectedRateIdx === idx ? null : idx;
      onRerender();
    });
  });

  container.querySelectorAll('[data-dash-rtmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dashState.rateTableMode = btn.dataset.dashRtmode;
      onRerender();
    });
  });
}
