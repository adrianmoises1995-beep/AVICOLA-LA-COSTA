import { store } from './store.js';
import { calculateSalesStatistics, calculateBreakEven } from './calculations.js';
import { escapeHtml, formatMoney, formatBs, formatNumber } from './ui-helpers.js';

const EGG_COLORS = {
  Extra: '#D97706',
  A: '#2563EB',
  B: '#059669',
  C: '#7C3AED'
};

function renderDonutChart(byEggType, totalCartones) {
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  if (totalCartones <= 0) {
    return `
      <div class="stats-donut-empty">
        <svg viewBox="0 0 160 160" class="stats-donut-svg" aria-hidden="true">
          <circle cx="80" cy="80" r="${radius}" fill="none" stroke="#EFEAE0" stroke-width="22" />
          <text x="80" y="84" text-anchor="middle" class="donut-center-sub">Sin ventas</text>
        </svg>
      </div>
    `;
  }

  const segments = byEggType
    .filter((item) => item.cartones > 0)
    .map((item) => {
      const fraction = item.cartones / totalCartones;
      const dash = fraction * circumference;
      const seg = `<circle cx="80" cy="80" r="${radius}" fill="none"
        stroke="${EGG_COLORS[item.tipo] || '#B45309'}"
        stroke-width="22"
        stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 80 80)" />`;
      offset += dash;
      return seg;
    })
    .join('');

  return `
    <svg viewBox="0 0 160 160" class="stats-donut-svg" role="img" aria-label="Distribución de ventas por tipo de huevo">
      <circle cx="80" cy="80" r="${radius}" fill="none" stroke="#EFEAE0" stroke-width="22" />
      ${segments}
      <text x="80" y="76" text-anchor="middle" class="donut-center-val">${formatNumber(totalCartones, 1)}</text>
      <text x="80" y="95" text-anchor="middle" class="donut-center-sub">cartones</text>
    </svg>
  `;
}

export function renderEstadisticasView(container, state, uiState) {
  const { settings } = state;
  if (!uiState.statsPeriod) uiState.statsPeriod = 'all';

  const stats = calculateSalesStatistics(state, uiState.statsPeriod);
  const be = calculateBreakEven(state);
  const bcv = Number(settings?.tasaBCV) || 0;

  const maxPriceCartones = Math.max(...stats.priceDistribution.map((p) => p.cartones), 1);
  const maxClientTotal = Math.max(...stats.byClient.map((c) => c.totalUSD), 1);
  const maxWeekMoney = Math.max(
    ...stats.weeklyComparison.flatMap((w) => [w.ventasDespachadas, w.totalInversion]),
    1
  );

  container.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>📊 Estadísticas Visuales de Ventas y Costos</h2>
          <p class="muted">${escapeHtml(stats.periodLabel)}</p>
        </div>
      </div>

      <div class="segmented-pills four-cols">
        <button type="button" class="seg-btn ${uiState.statsPeriod === 'all' ? 'active' : ''}" data-stats-period="all">
          <strong>Todo</strong>
        </button>
        <button type="button" class="seg-btn ${uiState.statsPeriod === 'mes' ? 'active' : ''}" data-stats-period="mes">
          <strong>Este Mes</strong>
        </button>
        <button type="button" class="seg-btn ${uiState.statsPeriod === '30d' ? 'active' : ''}" data-stats-period="30d">
          <strong>30 Días</strong>
        </button>
        <button type="button" class="seg-btn ${uiState.statsPeriod === 'semana' ? 'active' : ''}" data-stats-period="semana">
          <strong>Esta Sem.</strong>
        </button>
      </div>

      <div class="finance-kpi-grid mt-sm">
        <div class="fin-card fin-green">
          <span class="fin-label">💰 Total Vendido</span>
          <strong class="fin-value">${formatMoney(stats.totalVendidoUSD, settings)}</strong>
          <small>${bcv > 0 ? `${formatBs(stats.totalVendidoUSD, bcv)} · ` : ''}${stats.totalVentasCount} venta(s) · Prom: ${formatMoney(stats.ticketPromedioUSD, settings)}</small>
        </div>

        <div class="fin-card fin-amber">
          <span class="fin-label">📦 Cartones Vendidos</span>
          <strong class="fin-value">${formatNumber(stats.totalCartonesVendidos, 1)} cart.</strong>
          <small>${formatNumber(stats.totalHuevosVendidos, 0)} huevos · Promedio: ${formatMoney(stats.precioPromedioCarton, settings)}/cart.</small>
        </div>

        <div class="fin-card">
          <span class="fin-label">🥇 Huevo Más Vendido</span>
          <strong class="fin-value">${stats.topEggType ? `Tipo ${escapeHtml(stats.topEggType.tipo)}` : 'Sin datos'}</strong>
          <small>${stats.topEggType ? `${formatNumber(stats.topEggType.cartones, 1)} cartones (${stats.topEggType.pctCartones.toFixed(1)}%)` : 'Registra ventas para ver'}</small>
        </div>

        <div class="fin-card">
          <span class="fin-label">🏷️ Precio Más Vendido</span>
          <strong class="fin-value">${stats.topPricePoint ? `${formatMoney(stats.topPricePoint.precioPorCarton, settings)}` : 'Sin datos'}</strong>
          <small>${stats.topPricePoint ? `Tipo ${escapeHtml(stats.topPricePoint.tipoHuevo)} · ${formatNumber(stats.topPricePoint.cartones, 1)} cart. en ${stats.topPricePoint.ventasCount} venta(s)` : 'Registra ventas para ver'}</small>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>🥚 Qué Tipo de Huevo Vendes Más</h3>
          <p class="muted">Distribución por cartones e ingresos entre Extra, A, B y C</p>
        </div>
      </div>

      <div class="stats-donut-layout">
        <div class="stats-donut-box">
          ${renderDonutChart(stats.byEggType, stats.totalCartonesVendidos)}
        </div>
        <div class="stats-legend-list">
          ${stats.byEggType.map((item) => `
            <div class="stats-bar-item">
              <div class="stats-bar-head">
                <span>
                  <span class="stats-color-dot" style="background:${EGG_COLORS[item.tipo]}"></span>
                  <strong>Tipo ${escapeHtml(item.tipo)}</strong>
                  <small class="muted">(${item.ventasCount} vta.)</small>
                </span>
                <strong>${formatNumber(item.cartones, 1)} cart. (${item.pctCartones.toFixed(1)}%)</strong>
              </div>
              <div class="stats-bar-track">
                <div class="stats-bar-fill" style="width:${item.pctCartones.toFixed(1)}%; background:${EGG_COLORS[item.tipo]}"></div>
              </div>
              <div class="small muted">
                Ingreso: <strong>${formatMoney(item.ingresosUSD, settings)}</strong>
                ${item.cartones > 0 ? ` · Promedio vendido: <strong>${formatMoney(item.precioPromedioCarton, settings)}/cart.</strong>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>💲 A Qué Precio Vendiste Más (Por Cartón)</h3>
          <p class="muted">Compara cuántas veces y cuántos cartones vendiste a $5.00, $5.50, $6.00, etc.</p>
        </div>
      </div>

      ${stats.priceDistribution.length === 0 ? `
        <p class="empty-state">Aún no hay ventas registradas en este período.</p>
      ` : `
        <div class="list-stack">
          ${stats.priceDistribution.map((p, idx) => {
            const widthPct = Math.max(4, (p.cartones / maxPriceCartones) * 100);
            const isTop = idx === 0;
            return `
              <div class="stats-bar-card ${isTop ? 'stats-highlight' : ''}">
                <div class="stats-bar-head">
                  <span>
                    <span class="egg-badge egg-${escapeHtml(p.tipoHuevo.toLowerCase())}">Tipo ${escapeHtml(p.tipoHuevo)}</span>
                    <strong>${formatMoney(p.precioPorCarton, settings)} / cartón</strong>
                    ${isTop ? `<span class="badge badge-green">⭐ Más vendido</span>` : ''}
                  </span>
                  <strong>${formatNumber(p.cartones, 1)} cart.</strong>
                </div>
                <div class="stats-bar-track">
                  <div class="stats-bar-fill" style="width:${widthPct.toFixed(1)}%; background:${EGG_COLORS[p.tipoHuevo] || 'var(--primary)'}"></div>
                </div>
                <div class="small muted">
                  ${p.ventasCount} venta(s) (${p.pctCartones.toFixed(1)}% del volumen) · Facturado: <strong>${formatMoney(p.ingresosUSD, settings)}</strong>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>👥 Ventas por Persona / Cliente</h3>
          <p class="muted">Ranking de compradores: cantidad de compras, cartones y monto total</p>
        </div>
        <span class="badge badge-neutral">${stats.byClient.length} cliente(s)</span>
      </div>

      ${stats.byClient.length === 0 ? `
        <p class="empty-state">Sin ventas por cliente en este período.</p>
      ` : `
        <div class="list-stack">
          ${stats.byClient.map((c, idx) => {
            const widthPct = Math.max(4, (c.totalUSD / maxClientTotal) * 100);
            return `
              <div class="stats-bar-card">
                <div class="stats-bar-head">
                  <span>
                    <strong>#${idx + 1} ${escapeHtml(c.nombre)}</strong>
                    <span class="badge badge-neutral">${c.ventasCount} venta(s)</span>
                  </span>
                  <strong>${formatMoney(c.totalUSD, settings)}</strong>
                </div>
                <div class="stats-bar-track">
                  <div class="stats-bar-fill" style="width:${widthPct.toFixed(1)}%; background: var(--primary)"></div>
                </div>
                <div class="small muted">
                  ${formatNumber(c.cartones, 1)} cartones (${c.pctTotal.toFixed(1)}%) ·
                  <span class="text-green">Cobrado: ${formatMoney(c.pagadoUSD, settings)}</span>
                  ${c.pendienteUSD > 0 ? ` · <span class="text-red">Debe: ${formatMoney(c.pendienteUSD, settings)}</span>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>📈 Ventas vs Costos Reales por Semana</h3>
          <p class="muted">Incluye Alimento, Separadores, Mano de Obra (${formatMoney(be.manoObraMensual, settings)}/mes ${be.usaManoObraReal ? 'real Insumos' : 'fijo'}) y Otros</p>
        </div>
      </div>

      <div class="cost-breakdown-grid mb-sm">
        <div class="cost-pill"><span>Alimento (${escapeHtml(uiState.statsPeriod)})</span><strong>${formatMoney(stats.expensesSummary.Alimento, settings)}</strong></div>
        <div class="cost-pill"><span>Separadores</span><strong>${formatMoney(stats.expensesSummary.Separadores, settings)}</strong></div>
        <div class="cost-pill"><span>Mano de Obra</span><strong>${formatMoney(stats.expensesSummary['Mano de obra'], settings)}</strong></div>
        <div class="cost-pill"><span>Otros Gastos</span><strong>${formatMoney(stats.expensesSummary.Otros, settings)}</strong></div>
      </div>

      ${stats.weeklyComparison.length === 0 ? `
        <p class="empty-state">Registra producción, gastos y ventas para ver la tendencia semanal.</p>
      ` : `
        <div class="list-stack">
          ${stats.weeklyComparison.map((w) => {
            const wSales = Math.min(100, (w.ventasDespachadas / maxWeekMoney) * 100);
            const wCost = Math.min(100, (w.totalInversion / maxWeekMoney) * 100);
            return `
              <div class="stats-bar-card">
                <div class="stats-bar-head">
                  <strong>${escapeHtml(w.label)}</strong>
                  <span class="small muted">${formatNumber(w.produccionCartones, 1)} cart. prod.</span>
                </div>
                <div class="small text-green">Ventas: <strong>${formatMoney(w.ventasDespachadas, settings)}</strong> (Cobrado: ${formatMoney(w.ingresosCobrados, settings)})</div>
                <div class="stats-bar-track mb-xs">
                  <div class="stats-bar-fill" style="width:${wSales.toFixed(1)}%; background: var(--green)"></div>
                </div>
                <div class="small text-red">Costos totales: <strong>${formatMoney(w.totalInversion, settings)}</strong> (M.O.: ${formatMoney(w.costoManoObra, settings)})</div>
                <div class="stats-bar-track">
                  <div class="stats-bar-fill" style="width:${wCost.toFixed(1)}%; background: var(--red)"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </section>
  `;

  container.querySelectorAll('[data-stats-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.statsPeriod = btn.dataset.statsPeriod || 'all';
      renderEstadisticasView(container, store.getSnapshot(), uiState);
    });
  });
}
