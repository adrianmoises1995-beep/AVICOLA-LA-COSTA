import { store, EGG_TYPES, PAYMENT_METHODS } from './store.js';
import {
  calculateInventory,
  calculateSupplyInventory,
  calculateBreakEven,
  getDailyProductionSummaries,
  calculateWeeklyTraceability,
  getEquivalencias,
  getTotalAves,
  getGalponStats,
  getTotalMortality,
  getProductionPeriodInfo,
  getWeekBounds,
  getExpenseRateInfo,
  getSaleItems,
  getFlockAgeInfo,
  getSanidadAlerts,
  splitCajasYCartones,
  toCartones,
  formatCajasYCartones,
  formatShortDateES,
  getTodayISO
} from './calculations.js';

const PROD_PERIOD_STORAGE_KEY = 'avicola_costa_prod_periodo_v1';

function createEmptyProdInputs() {
  return {
    Extra: { cajas: 0, cartones: 0 },
    A: { cajas: 0, cartones: 0 },
    B: { cajas: 0, cartones: 0 },
    C: { cajas: 0, cartones: 0 }
  };
}

function resetProdFormState(uiState) {
  uiState.editingProdId = null;
  uiState.prodInputs = createEmptyProdInputs();
  uiState.prodMuertas = 0;
  uiState.prodNotas = '';
}
import {
  openCreateGalponModal,
  openEditGalponModal,
  unifyGalpones,
  openMortalityModal,
  openSanidadModal
} from './galpon-modals.js';
import { escapeHtml, formatMoney, formatBs, formatBsAmount, formatRate, formatNumber, showToast, openModal, closeModal } from './ui-helpers.js';

export function renderProduccionView(container, state, uiState) {
  const { settings, productions, mortalities = [], losses = [] } = state;
  const inv = calculateInventory(state);
  const eq = getEquivalencias(settings);
  const galponesRaw = settings.galpones || [];
  const galpones = galponesRaw.map((g) => getGalponStats(g, mortalities));
  const totalAves = getTotalAves(settings, mortalities);
  const totalMuertas = getTotalMortality(mortalities);
  const dailySummaries = getDailyProductionSummaries(productions, settings, mortalities);
  const todayISO = getTodayISO();

  if (!uiState.prodFecha) uiState.prodFecha = todayISO;
  if (!uiState.prodPeriodo) {
    uiState.prodPeriodo = localStorage.getItem(PROD_PERIOD_STORAGE_KEY) === 'semanal' ? 'semanal' : 'diaria';
  }
  if (!uiState.prodGalponId || !galpones.some((g) => g.id === uiState.prodGalponId)) {
    uiState.prodGalponId = galpones[0]?.id || 'galpon-1';
  }
  if (uiState.prodMuertas === undefined) uiState.prodMuertas = 0;
  if (!uiState.prodInputs) {
    uiState.prodInputs = createEmptyProdInputs();
  }
  const editingProd = uiState.editingProdId
    ? productions.find((x) => x.id === uiState.editingProdId) || null
    : null;
  if (uiState.editingProdId && !editingProd) {
    uiState.editingProdId = null;
  }

  const activeGalpon = galpones.find((g) => g.id === uiState.prodGalponId) || galpones[0];
  const isWeeklyMode = uiState.prodPeriodo === 'semanal';
  const periodDays = isWeeklyMode ? 7 : 1;
  const weekInfo = getWeekBounds(uiState.prodFecha);
  const supplyInv = calculateSupplyInventory(state);
  const editingPrevCartones = editingProd
    ? EGG_TYPES.reduce((s, t) => s + (Number(editingProd?.totalCartonesPorTipo?.[t]) || 0), 0)
    : 0;
  const baseDisponiblesSep = Math.round((supplyInv.separadores.disponible + editingPrevCartones) * 100) / 100;

  const computePreview = () => {
    let totalCart = 0;
    for (const t of EGG_TYPES) {
      totalCart += toCartones(uiState.prodInputs[t].cajas, uiState.prodInputs[t].cartones, settings);
    }
    const totalHuevos = Math.round(totalCart * eq.huevosPorCarton);
    const muertasHoy = Math.max(0, Math.round(Number(uiState.prodMuertas) || 0));
    const aves = Math.max(0, (Number(activeGalpon?.avesActivas) || 0) - muertasHoy);
    const postura = aves > 0 ? (totalHuevos / (aves * periodDays)) * 100 : 0;
    const cartonesPorDia = totalCart / periodDays;
    const sepRestantes = Math.round((baseDisponiblesSep - totalCart) * 100) / 100;
    return { totalCart, totalHuevos, postura, aves, muertasHoy, periodDays, cartonesPorDia, sepRestantes };
  };

  const preview = computePreview();

  const recentEntries = [...productions]
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 15);

  const recentMortalities = [...mortalities]
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 15);

  const recentLosses = [...losses]
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 12);

  const todaySummary = dailySummaries.find((d) => d.fecha === todayISO);
  const heroPostura = todaySummary && Number(todaySummary.posturaPct) > 0
    ? `${todaySummary.posturaPct.toFixed(1)}%`
    : '—';
  const heroTasa = Number(settings.tasaBCV) > 0 ? formatRate(settings.tasaBCV) : '—';

  container.innerHTML = `
    <section class="prod-hero-banner" aria-label="Resumen rápido de la granja">
      <img src="./assets/farm-hero.jpg" alt="${escapeHtml(settings.nombreGranja || 'Granja Avícola La Costa')}" class="hero-banner-img" />
      <div class="hero-banner-scrim" aria-hidden="true"></div>
      <div class="prod-hero-content">
        <div class="prod-hero-head">
          <span class="hero-kicker">Resumen del día</span>
          <strong>${escapeHtml(settings.nombreGranja || 'Granja Avícola La Costa')}</strong>
        </div>
        <div class="prod-hero-stats">
          <div class="prod-hero-stat">
            <span>Aves</span>
            <strong>${formatNumber(totalAves, 0)}</strong>
          </div>
          <div class="prod-hero-stat">
            <span>Postura hoy</span>
            <strong>${heroPostura}</strong>
          </div>
          <div class="prod-hero-stat">
            <span>Stock</span>
            <strong>${formatNumber(inv.totalDisponibleCartones, 1)} cart.</strong>
          </div>
          <div class="prod-hero-stat">
            <span>Tasa BCV</span>
            <strong>${escapeHtml(heroTasa)}</strong>
          </div>
        </div>
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <h2>🥚 Inventario Disponible en Stock</h2>
          <p class="muted">Se suma automáticamente al registrar producción y se descuenta al vender</p>
        </div>
        <div class="inline-mini-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-add-loss">🥚 Merma / Casa</button>
          <span class="pill-badge">${formatNumber(inv.totalDisponibleCartones, 1)} cart. totales</span>
        </div>
      </div>

      <div class="stock-grid">
        ${EGG_TYPES.map((t) => {
          const item = inv.byType[t];
          const statusCls = item.disponibleCartones <= 0 ? 'stock-low' : 'stock-ok';
          return `
            <div class="stock-card ${statusCls}" data-stock-detail="${t}" style="cursor:pointer;" title="Toca para ver el cálculo exacto de Tipo ${t}">
              <div class="stock-card-top">
                <span class="egg-badge egg-${t.toLowerCase()}">Tipo ${t}</span>
                <span class="stock-eggs">${formatNumber(item.disponibleHuevos, 0)} huevos</span>
              </div>
              <div class="stock-main">${escapeHtml(item.textoCajasCartones)}</div>
              <div class="stock-sub">
                ${formatNumber(item.disponibleCartones, 1)} cart. · <strong>${formatMoney(item.valorEstimado, settings)}</strong>
                ${settings.tasaBCV ? `<br><small>${formatBs(item.valorEstimado, settings.tasaBCV)}</small>` : ''}
                ${item.mermaCartones > 0 ? `<br><small class="muted">Merma/Casa: −${formatNumber(item.mermaCartones, 1)} cart.</small>` : ''}
                <br><small class="muted">🔍 Ver desglose</small>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="stock-guard ${supplyInv.separadores.disponible < 0 ? 'guard-warn' : 'guard-ok'} mt-sm">
        <div>
          ${supplyInv.separadores.disponible < 0
            ? `📦 <strong>Separadores vacíos: ${formatNumber(supplyInv.separadores.disponible, 1)} (Faltan ${formatNumber(supplyInv.separadores.faltante, 1)})</strong> · Entradas: ${formatNumber(supplyInv.separadores.inicial + supplyInv.separadores.comprados, 1)} − Consumidos por huevos: ${formatNumber(supplyInv.separadores.consumidos, 1)}`
            : `📦 <strong>Separadores disponibles para usar: ${formatNumber(supplyInv.separadores.disponible, 1)}</strong> · Entradas: ${formatNumber(supplyInv.separadores.inicial + supplyInv.separadores.comprados, 1)} − Consumidos por huevos: ${formatNumber(supplyInv.separadores.consumidos, 1)}`
          }
        </div>
      </div>
    </section>

    <section class="card form-card" id="prod-form-card">
      <div class="card-head">
        <div>
          <h2>${editingProd ? '✏️ Modificar Producción Guardada' : `📝 Registrar Producción ${isWeeklyMode ? 'Semanal (7 días)' : 'Diaria'}`}</h2>
          <p class="muted">1 cartón = ${eq.huevosPorCarton} huevos · 1 caja = ${eq.cartonesPorCaja} cartones (${eq.huevosPorCaja} huevos)</p>
        </div>
        ${todaySummary ? `<span class="badge-green">${todaySummary.tipoPeriodo === 'semanal' ? 'Sem.' : 'Hoy'}: ${todaySummary.totalHuevos} huevos (${todaySummary.posturaGeneral.toFixed(1)}%)</span>` : ''}
      </div>

      ${editingProd ? `
        <div class="edit-banner">
          <span>✏️ Editando registro del <strong>${formatShortDateES(editingProd.fecha)}</strong> (${escapeHtml(editingProd.galponNombre || editingProd.galponId)}). Modifica las cantidades de Extra, A, B o C y guarda.</span>
          <button type="button" class="btn btn-secondary btn-xs" id="btn-cancel-edit-prod">✕ Cancelar</button>
        </div>
      ` : ''}

      <form id="form-produccion">
        <div class="field mb-sm">
          <span>Indicador de período de producción</span>
          <div class="segmented-pills" id="prod-periodo-pills">
            <button type="button" class="seg-btn ${!isWeeklyMode ? 'active' : ''}" data-prod-periodo="diaria">
              <strong>📅 Producción Diaria</strong>
              <small>Recolección de 1 día</small>
            </button>
            <button type="button" class="seg-btn ${isWeeklyMode ? 'active' : ''}" data-prod-periodo="semanal">
              <strong>🗓️ Producción Semanal</strong>
              <small>Acumulado de 7 días</small>
            </button>
          </div>
        </div>

        <div class="form-row-2">
          <label class="field">
            <span>${isWeeklyMode ? 'Fecha dentro de la semana' : 'Fecha de recolección'}</span>
            <input type="date" id="prod-fecha" value="${escapeHtml(uiState.prodFecha)}" required />
            ${isWeeklyMode ? `<small class="muted" id="prod-semana-hint">Semana: <strong>${escapeHtml(weekInfo.label)}</strong></small>` : ''}
          </label>
          <div class="field">
            <div class="field-head-inline">
              <span>Galpón (${totalAves} aves activas)</span>
              <div class="inline-mini-actions">
                <button type="button" class="btn btn-secondary btn-xs" id="btn-campo-create-galpon">+ Galpón</button>
                <button type="button" class="btn btn-secondary btn-xs" id="btn-campo-edit-galpon">✏️ Editar</button>
                ${galpones.length > 1 ? `<button type="button" class="btn btn-secondary btn-xs" id="btn-campo-unify">🔗 Unificar</button>` : ''}
              </div>
            </div>
            <div class="segmented-pills" id="prod-galpon-pills">
              ${galpones.map((g) => `
                <button
                  type="button"
                  class="seg-btn ${g.id === uiState.prodGalponId ? 'active' : ''}"
                  data-galpon-id="${escapeHtml(g.id)}"
                >
                  <strong>${escapeHtml(g.nombre)}</strong>
                  <small>${g.avesActivas} activas${g.muertas > 0 ? ` · -${g.muertas} bajas` : ''}</small>
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="egg-input-grid">
          ${EGG_TYPES.map((t) => {
            const val = uiState.prodInputs[t];
            return `
              <div class="egg-input-card">
                <div class="egg-input-header">
                  <span class="egg-badge egg-${t.toLowerCase()}">Tipo ${t}</span>
                  <span class="muted small" data-type-subtotal="${t}">
                    ${formatNumber(toCartones(val.cajas, val.cartones, settings), 1)} cart.
                  </span>
                </div>
                <div class="stepper-pair">
                  <div class="stepper-box">
                    <label>Cajas</label>
                    <div class="stepper">
                      <button type="button" class="step-btn" data-step="-1" data-tipo="${t}" data-unit="cajas">−</button>
                      <input type="number" min="0" step="1" inputmode="numeric" data-input-tipo="${t}" data-input-unit="cajas" value="${val.cajas}" />
                      <button type="button" class="step-btn" data-step="1" data-tipo="${t}" data-unit="cajas">+</button>
                    </div>
                  </div>
                  <div class="stepper-box">
                    <label>Cartones</label>
                    <div class="stepper">
                      <button type="button" class="step-btn" data-step="-1" data-tipo="${t}" data-unit="cartones">−</button>
                      <input type="number" min="0" step="0.5" inputmode="decimal" data-input-tipo="${t}" data-input-unit="cartones" value="${val.cartones}" />
                      <button type="button" class="step-btn" data-step="1" data-tipo="${t}" data-unit="cartones">+</button>
                    </div>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="form-row-2">
          <div class="field">
            <span>💀 Aves muertas hoy en este galpón (opcional)</span>
            <div class="stepper">
              <button type="button" class="step-btn" id="mort-inline-minus">−</button>
              <input type="number" id="prod-muertas" min="0" step="1" inputmode="numeric" value="${uiState.prodMuertas}" />
              <button type="button" class="step-btn" id="mort-inline-plus">+</button>
            </div>
          </div>
          <label class="field">
            <span>Notas / Novedades (opcional: huevos rotos, postura, clima)</span>
            <input type="text" id="prod-notas" placeholder="Ej: Recolección de la tarde, 2 huevos cascados" value="${escapeHtml(uiState.prodNotas || '')}" />
          </label>
        </div>

        <div class="live-summary-bar" id="prod-live-bar">
          <div>
            <span class="muted small">${isWeeklyMode ? 'Total de esta semana (7 días)' : 'Total de este registro'}</span>
            <strong id="prod-prev-huevos">${formatNumber(preview.totalHuevos, 0)} huevos (${formatNumber(preview.totalCart, 1)} cart.)${isWeeklyMode ? ` · ~${formatNumber(preview.cartonesPorDia, 1)} cart./día` : ''}</strong>
          </div>
          <div class="text-right">
            <span class="muted small" id="prod-prev-aves-label">${isWeeklyMode ? `% Postura semanal (${preview.aves} aves × 7d)` : `% Postura (${preview.aves} aves activas)`}</span>
            <strong id="prod-prev-postura" class="text-amber">${preview.postura.toFixed(1)}%</strong>
          </div>
        </div>

        <div class="stock-guard ${preview.sepRestantes < 0 ? 'guard-warn' : 'guard-ok'}" id="prod-sep-guard">
          <div>
            ${preview.sepRestantes < 0
              ? `⚠️ <strong>Faltan ${formatNumber(Math.abs(preview.sepRestantes), 1)} separadores</strong> (quedarás en negativo: <strong>${formatNumber(preview.sepRestantes, 1)}</strong>). Repón o registra la compra en Insumos.`
              : `📦 Separadores disponibles: <strong>${formatNumber(baseDisponiblesSep, 1)}</strong> → quedarán <strong>${formatNumber(preview.sepRestantes, 1)}</strong> tras este registro.`
            }
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-lg btn-block">
          ${editingProd ? '💾 Guardar Cambios y Actualizar Stock' : '✅ Guardar Producción y Sumar al Stock'}
        </button>
      </form>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>🐔 Galpones y Mortalidad de Aves</h3>
          <p class="muted small">Activas: <strong>${totalAves}</strong> · Bajas acumuladas: <strong>${totalMuertas}</strong></p>
        </div>
        <div class="inline-mini-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-card-create-galpon">+ Crear Galpón</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-card-add-mortality">💀 Registrar Baja</button>
        </div>
      </div>

      <div class="list-stack mb-sm">
        ${galpones.map((g) => {
          const pctMort = g.avesIniciales > 0 ? (g.muertas / g.avesIniciales) * 100 : 0;
          const age = getFlockAgeInfo(g, todayISO);
          return `
            <div class="list-item">
              <div class="list-item-main">
                <div class="list-title">
                  <strong>${escapeHtml(g.nombre)}</strong>
                  <span class="badge badge-green">${g.avesActivas} activas</span>
                  ${g.muertas > 0 ? `<span class="badge badge-red">-${g.muertas} bajas (${pctMort.toFixed(1)}%)</span>` : ''}
                  ${age ? `<span class="badge ${age.badgeClass}">${age.semanas} sem. · ${escapeHtml(age.fase)}</span>` : ''}
                </div>
                <div class="list-sub">
                  Inicio/Base: ${g.avesIniciales} aves${g.raza ? ` · ${escapeHtml(g.raza)}` : ''}${age ? ` · Ingreso: ${formatShortDateES(age.fechaIngreso)}` : ''}
                </div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-edit-galpon="${escapeHtml(g.id)}">✏️ Editar</button>
            </div>
          `;
        }).join('')}
      </div>

      ${recentMortalities.length > 0 ? `
        <div class="card-head mt-sm">
          <h4>📉 Historial de Mortalidad</h4>
        </div>
        <div class="list-stack">
          ${recentMortalities.map((m) => `
            <div class="list-item">
              <div class="list-item-main">
                <div class="list-title">
                  <strong>${formatShortDateES(m.fecha)}</strong> · ${escapeHtml(m.galponNombre || m.galponId)}
                  <span class="badge badge-red">-${m.cantidad} ave(s)</span>
                </div>
                <div class="list-sub">${escapeHtml(m.causa || 'Muerte')}${m.notas ? ` · ${escapeHtml(m.notas)}` : ''}</div>
              </div>
              <button type="button" class="btn btn-ghost-danger btn-sm" data-del-mort="${escapeHtml(m.id)}" title="Anular baja">🗑️</button>
            </div>
          `).join('')}
        </div>
      ` : '<p class="muted small">Sin bajas registradas. Si muere alguna gallina, regístrala arriba para mantener exacto el % de postura.</p>'}
    </section>

    <section class="card">
      ${(() => {
        const sanidadLogs = [...(state.sanidadLogs || [])].sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
        const sanAlerts = getSanidadAlerts(sanidadLogs, todayISO);
        return `
          <div class="card-head">
            <div>
              <h3>💉 Calendario de Sanidad y Vacunación</h3>
              <p class="muted small">Vacunas, vitaminas y desparasitación${sanAlerts.length > 0 ? ` · <strong class="text-red">${sanAlerts.length} pendiente(s)</strong>` : ''}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-card-add-sanidad">+ Registrar</button>
          </div>
          ${sanAlerts.length > 0 ? `
            <div class="alert-strip mb-xs">
              ${sanAlerts.slice(0, 3).map((a) => `
                <div><strong>${escapeHtml(a.statusLabel)}:</strong> ${escapeHtml(a.tipo)} — ${escapeHtml(a.producto || '')} (${escapeHtml(a.galponNombre || 'Galpón')})</div>
              `).join('')}
            </div>
          ` : ''}
          ${sanidadLogs.length === 0 ? `
            <p class="muted small">Aún no hay registros sanitarios. Lleva control de vacunas, vitaminas y fechas de refuerzo por galpón.</p>
          ` : `
            <div class="list-stack">
              ${sanidadLogs.slice(0, 10).map((s) => `
                <div class="list-item">
                  <div class="list-item-main">
                    <div class="list-title">
                      <span class="badge badge-neutral">${escapeHtml(s.tipo)}</span>
                      <strong>${escapeHtml(s.producto || s.tipo)}</strong>
                      ${s.proximaFecha && !s.completada ? `<span class="badge ${s.proximaFecha < todayISO ? 'badge-red' : 'badge-amber'}">Próx: ${formatShortDateES(s.proximaFecha)}</span>` : ''}
                      ${s.completada ? `<span class="badge badge-green">✓ Hecho</span>` : ''}
                    </div>
                    <div class="list-sub">
                      ${formatShortDateES(s.fecha)} · ${escapeHtml(s.galponNombre || 'Galpón')}${s.dosis ? ` · ${escapeHtml(s.dosis)}` : ''}${Number(s.costo) > 0 ? ` · ${formatMoney(s.costo, settings)}` : ''}${s.notas ? ` · ${escapeHtml(s.notas)}` : ''}
                    </div>
                  </div>
                  <div class="inline-mini-actions">
                    ${s.proximaFecha && !s.completada ? `<button type="button" class="btn btn-secondary btn-xs" data-done-sanidad="${escapeHtml(s.id)}" title="Marcar recordatorio completado">✓</button>` : ''}
                    <button type="button" class="btn btn-ghost-danger btn-xs" data-del-sanidad="${escapeHtml(s.id)}" title="Eliminar">🗑️</button>
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        `;
      })()}
    </section>

    <section class="card">
      <div class="card-head">
        <h3>📊 Resumen de Producción (% Postura Real)</h3>
        <span class="muted small">Base: ${totalAves} aves activas</span>
      </div>
      ${dailySummaries.length === 0 ? `
        <p class="empty-state">Aún no hay registros de producción. Registra la recolección arriba.</p>
      ` : `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Período / Fecha</th>
                <th>Por Galpón</th>
                <th>Total</th>
                <th>% Postura</th>
              </tr>
            </thead>
            <tbody>
              ${dailySummaries.slice(0, 10).map((d) => `
                <tr>
                  <td>
                    <strong>${escapeHtml(d.periodoLabel || formatShortDateES(d.fecha))}</strong>
                    <br><span class="badge ${d.tipoPeriodo === 'semanal' ? 'badge-amber' : 'badge-neutral'}">${d.tipoPeriodo === 'semanal' ? '🗓️ Semanal (7d)' : '📅 Diaria'}</span>
                  </td>
                  <td>
                    ${d.galpones.map((g) => `
                      <div class="small">${escapeHtml(g.galponNombre)}: ${g.huevos} h. (${g.postura.toFixed(1)}%)</div>
                    `).join('')}
                  </td>
                  <td>
                    <strong>${formatCajasYCartones(d.totalCartones, settings, true)}</strong>
                    <br><small class="muted">${d.totalHuevos} huevos${d.tipoPeriodo === 'semanal' ? ` (~${formatNumber(d.cartonesPorDia, 1)} c/día)` : ''}</small>
                  </td>
                  <td>
                    <span class="badge ${d.posturaGeneral >= 80 ? 'badge-green' : d.posturaGeneral >= 65 ? 'badge-amber' : 'badge-red'}">
                      ${d.posturaGeneral.toFixed(1)}%
                    </span>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>

    <section class="card">
      <div class="card-head">
        <h3>🕒 Últimos Registros de Recolección</h3>
      </div>
      ${recentEntries.length === 0 ? `
        <p class="empty-state">Sin movimientos recientes.</p>
      ` : `
        <div class="list-stack">
          ${recentEntries.map((p) => {
            const pInfo = getProductionPeriodInfo(p);
            const totCart = EGG_TYPES.reduce((s, t) => s + (Number(p?.totalCartonesPorTipo?.[t]) || 0), 0);
            const desglose = EGG_TYPES
              .filter((t) => (Number(p?.totalCartonesPorTipo?.[t]) || 0) > 0)
              .map((t) => `${t}: ${p.totalCartonesPorTipo[t]}c`)
              .join(' · ');
            return `
              <div class="list-item">
                <div class="list-item-main">
                  <div class="list-title">
                    <strong>${pInfo.isWeekly ? escapeHtml(p.semanaLabel || getWeekBounds(p.fecha).label) : formatShortDateES(p.fecha)}</strong> · ${escapeHtml(p.galponNombre || p.galponId)}
                    <span class="badge ${pInfo.isWeekly ? 'badge-neutral' : 'badge-green'}">${pInfo.isWeekly ? '🗓️ Semanal (7d)' : '📅 Diaria'}</span>
                    <span class="badge badge-amber">${Number(p.porcentajePostura || 0).toFixed(1)}% postura</span>
                  </div>
                  <div class="list-sub">
                    ${formatCajasYCartones(totCart, settings, true)} (${p.totalHuevos} huevos) · ${escapeHtml(desglose)}
                  </div>
                  ${p.notas ? `<div class="list-note">📝 ${escapeHtml(p.notas)}</div>` : ''}
                </div>
                <div class="inline-mini-actions">
                  <button type="button" class="btn btn-secondary btn-sm" data-edit-prod="${escapeHtml(p.id)}" title="Editar cantidades">✏️ Editar</button>
                  <button type="button" class="btn btn-ghost-danger btn-sm" data-del-prod="${escapeHtml(p.id)}" title="Eliminar registro">🗑️</button>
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
          <h3>🥚 Mermas, Rotos y Autoconsumo</h3>
          <p class="muted small">Descuenta del stock sin alterar tus precios ni estadísticas de ventas (${formatNumber(inv.totalMermaCartones, 1)} cart. acumulados)</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-card-add-loss">+ Registrar Merma</button>
      </div>
      ${recentLosses.length === 0 ? `
        <p class="empty-state">Sin mermas o autoconsumo registrados.</p>
      ` : `
        <div class="list-stack">
          ${recentLosses.map((l) => `
            <div class="list-item">
              <div class="list-item-main">
                <div class="list-title">
                  <span class="badge badge-amber">${escapeHtml(l.motivo || 'Rotos')}</span>
                  <strong>${formatShortDateES(l.fecha)}</strong>
                  <span>Tipo ${escapeHtml(l.tipoHuevo)} · −${formatNumber(l.totalCartones, 2)} cart. (${formatNumber(l.totalHuevos, 0)} h.)</span>
                </div>
                ${l.notas ? `<div class="list-sub">${escapeHtml(l.notas)}</div>` : ''}
              </div>
              <button type="button" class="btn btn-ghost-danger btn-sm" data-del-loss="${escapeHtml(l.id)}" title="Anular merma">🗑️</button>
            </div>
          `).join('')}
        </div>
      `}
    </section>
  `;

  // Event bindings
  const updatePreviewDOM = () => {
    const p = computePreview();
    const hEl = container.querySelector('#prod-prev-huevos');
    const pEl = container.querySelector('#prod-prev-postura');
    const aEl = container.querySelector('#prod-prev-aves-label');
    if (hEl) {
      hEl.textContent = `${formatNumber(p.totalHuevos, 0)} huevos (${formatNumber(p.totalCart, 1)} cart.)${isWeeklyMode ? ` · ~${formatNumber(p.cartonesPorDia, 1)} cart./día` : ''}`;
    }
    if (pEl) pEl.textContent = `${p.postura.toFixed(1)}%`;
    if (aEl) {
      aEl.textContent = isWeeklyMode
        ? `% Postura semanal (${p.aves} aves × 7d)`
        : `% Postura (${p.aves} aves activas)`;
    }
    const sepEl = container.querySelector('#prod-sep-guard');
    if (sepEl) {
      sepEl.className = `stock-guard ${p.sepRestantes < 0 ? 'guard-warn' : 'guard-ok'}`;
      sepEl.innerHTML = p.sepRestantes < 0
        ? `<div>⚠️ <strong>Faltan ${formatNumber(Math.abs(p.sepRestantes), 1)} separadores</strong> (quedarás en negativo: <strong>${formatNumber(p.sepRestantes, 1)}</strong>). Repón o registra la compra en Insumos.</div>`
        : `<div>📦 Separadores disponibles: <strong>${formatNumber(baseDisponiblesSep, 1)}</strong> → quedarán <strong>${formatNumber(p.sepRestantes, 1)}</strong> tras este registro.</div>`;
    }
    for (const t of EGG_TYPES) {
      const subEl = container.querySelector(`[data-type-subtotal="${t}"]`);
      if (subEl) {
        subEl.textContent = `${formatNumber(toCartones(uiState.prodInputs[t].cajas, uiState.prodInputs[t].cartones, settings), 1)} cart.`;
      }
    }
  };

  container.querySelectorAll('[data-prod-periodo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.prodPeriodo = btn.dataset.prodPeriodo === 'semanal' ? 'semanal' : 'diaria';
      try {
        localStorage.setItem(PROD_PERIOD_STORAGE_KEY, uiState.prodPeriodo);
      } catch {
        // ignore
      }
      renderProduccionView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelector('#btn-campo-create-galpon')?.addEventListener('click', () => {
    openCreateGalponModal(state, (nuevo) => {
      uiState.prodGalponId = nuevo.id;
    });
  });
  container.querySelector('#btn-card-create-galpon')?.addEventListener('click', () => {
    openCreateGalponModal(state, (nuevo) => {
      uiState.prodGalponId = nuevo.id;
    });
  });
  container.querySelector('#btn-campo-edit-galpon')?.addEventListener('click', () => {
    openEditGalponModal(state, activeGalpon?.id);
  });
  container.querySelector('#btn-campo-unify')?.addEventListener('click', () => {
    unifyGalpones(state);
  });
  container.querySelector('#btn-card-add-mortality')?.addEventListener('click', () => {
    openMortalityModal(state, activeGalpon?.id);
  });
  container.querySelectorAll('[data-edit-galpon]').forEach((btn) => {
    btn.addEventListener('click', () => openEditGalponModal(state, btn.dataset.editGalpon));
  });
  container.querySelectorAll('[data-del-mort]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Eliminar este registro de mortalidad? Las aves volverán al conteo activo del galpón.')) {
        await store.deleteMortality(btn.dataset.delMort);
        showToast('Registro de mortalidad anulado');
      }
    });
  });

  const openLossModal = () => {
    openModal('Registrar Merma / Rotos / Autoconsumo', `
      <form id="modal-loss-form" class="list-stack">
        <p class="muted small">Se descontará del stock disponible sin afectar las estadísticas ni precios de venta.</p>
        <div class="form-row-2">
          <label class="field">
            <span>Fecha</span>
            <input type="date" id="loss-fecha" value="${getTodayISO()}" required />
          </label>
          <label class="field">
            <span>Tipo de huevo</span>
            <select id="loss-tipo">
              ${EGG_TYPES.map((t) => `<option value="${t}">Tipo ${t} (${formatNumber(inv.byType[t].disponibleCartones, 1)} cart. disp.)</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="form-row-2">
          <label class="field">
            <span>Unidad</span>
            <select id="loss-unidad">
              <option value="huevos">Huevos sueltos</option>
              <option value="carton">Cartones (${eq.huevosPorCarton} u.)</option>
            </select>
          </label>
          <label class="field">
            <span>Cantidad</span>
            <input type="number" id="loss-qty" min="0.1" step="any" inputmode="decimal" value="1" required />
          </label>
        </div>
        <label class="field">
          <span>Motivo</span>
          <select id="loss-motivo">
            <option value="Rotos">🥚 Huevos rotos / cascados</option>
            <option value="Autoconsumo">🏠 Autoconsumo / Casa</option>
            <option value="Descarte">⚠️ Descarte / Vencidos</option>
            <option value="Regalo">🎁 Obsequio</option>
          </select>
        </label>
        <label class="field">
          <span>Nota (opcional)</span>
          <input type="text" id="loss-notas" placeholder="Ej: Se cayeron 4 huevos al recoger" />
        </label>
        <button type="submit" class="btn btn-primary btn-block">💾 Descontar del Stock</button>
      </form>
    `, (sheet) => {
      sheet.querySelector('#modal-loss-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fecha = sheet.querySelector('#loss-fecha').value || getTodayISO();
        const tipoHuevo = sheet.querySelector('#loss-tipo').value;
        const unidad = sheet.querySelector('#loss-unidad').value;
        const qty = Math.max(0, Number(sheet.querySelector('#loss-qty').value) || 0);
        if (qty <= 0) {
          showToast('La cantidad debe ser mayor a 0', 'error');
          return;
        }
        const totalCartones = unidad === 'carton'
          ? Math.round(qty * 100) / 100
          : Math.round((qty / eq.huevosPorCarton) * 100) / 100;
        const totalHuevos = unidad === 'carton'
          ? Math.round(qty * eq.huevosPorCarton)
          : Math.round(qty);
        await store.addLoss({
          fecha,
          tipoHuevo,
          unidad,
          cantidad: qty,
          totalCartones,
          totalHuevos,
          motivo: sheet.querySelector('#loss-motivo').value,
          notas: (sheet.querySelector('#loss-notas').value || '').trim()
        });
        closeModal();
        showToast(`Merma descontada (−${formatNumber(totalCartones, 2)} cart. de Tipo ${tipoHuevo})`);
      });
    });
  };
  container.querySelector('#btn-add-loss')?.addEventListener('click', openLossModal);
  container.querySelector('#btn-card-add-loss')?.addEventListener('click', openLossModal);
  container.querySelectorAll('[data-stock-detail]').forEach((card) => {
    card.addEventListener('click', () => {
      const tipo = card.dataset.stockDetail;
      const snap = store.getSnapshot();
      const invNow = calculateInventory(snap);
      const item = invNow.byType[tipo];
      if (!item) return;
      const prodLines = (snap.productions || [])
        .map((p) => {
          const rawVal = p?.totalCartonesPorTipo?.[tipo];
          const hasRaw = rawVal !== undefined && rawVal !== null && rawVal !== '';
          const qty = hasRaw ? Number(rawVal) : toCartones(p?.cajas?.[tipo] || 0, p?.cartones?.[tipo] || 0, snap.settings);
          return qty > 0 ? { fecha: p.fecha, label: p.galponNombre || p.galponId || 'Galpón', qty } : null;
        })
        .filter(Boolean)
        .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));

      const saleLines = [];
      for (const s of snap.sales || []) {
        for (const it of getSaleItems(s, eq.cartonesPorCaja, eq.huevosPorCarton)) {
          if (it.tipoHuevo === tipo && (Number(it.totalCartones) || 0) > 0) {
            saleLines.push({
              fecha: s.fecha,
              label: s.clienteNombre || 'Cliente',
              qty: Number(it.totalCartones) || 0,
              estado: s.estado || 'Pendiente'
            });
          }
        }
      }
      saleLines.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));

      const lossLines = (snap.losses || [])
        .filter((l) => l.tipoHuevo === tipo && (Number(l.totalCartones) || 0) > 0)
        .map((l) => ({ fecha: l.fecha, label: l.motivo || 'Merma', qty: Number(l.totalCartones) || 0 }))
        .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));

      openModal(`🔍 Desglose Stock — Tipo ${tipo}`, `
        <div class="list-stack">
          <div class="sync-info-box">
            <div style="display:flex;justify-content:space-between;"><span>Stock inicial (Ajustes)</span><strong>${formatNumber(item.inicialCartones, 2)} cart.</strong></div>
            <div style="display:flex;justify-content:space-between;"><span class="text-green">+ Producción</span><strong class="text-green">+${formatNumber(item.producidoCartones, 2)} cart.</strong></div>
            <div style="display:flex;justify-content:space-between;"><span class="text-red">− Ventas</span><strong class="text-red">−${formatNumber(item.vendidoCartones, 2)} cart.</strong></div>
            <div style="display:flex;justify-content:space-between;"><span class="text-amber">− Mermas / Casa</span><strong class="text-amber">−${formatNumber(item.mermaCartones, 2)} cart.</strong></div>
            <div style="display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:6px;">
              <strong>= Disponible actual</strong>
              <strong>${formatNumber(item.disponibleCartones, 2)} cart.</strong>
            </div>
          </div>

          <div>
            <strong class="small">📈 Entradas de Producción (${prodLines.length})</strong>
            ${prodLines.length === 0 ? '<p class="small muted">Sin registros.</p>' : prodLines.slice(0, 15).map((r) => `
              <div class="small" style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--border);">
                <span>${formatShortDateES(r.fecha)} · ${escapeHtml(r.label)}</span>
                <strong class="text-green">+${formatNumber(r.qty, 2)} c.</strong>
              </div>
            `).join('')}
          </div>

          <div>
            <strong class="small">🚚 Salidas por Ventas (${saleLines.length})</strong>
            ${saleLines.length === 0 ? '<p class="small muted">Sin ventas de este tipo.</p>' : saleLines.slice(0, 15).map((r) => `
              <div class="small" style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--border);">
                <span>${formatShortDateES(r.fecha)} · ${escapeHtml(r.label)} (${escapeHtml(r.estado)})</span>
                <strong class="text-red">−${formatNumber(r.qty, 2)} c.</strong>
              </div>
            `).join('')}
          </div>

          ${lossLines.length > 0 ? `
            <div>
              <strong class="small">🥚 Mermas / Casa (${lossLines.length})</strong>
              ${lossLines.slice(0, 10).map((r) => `
                <div class="small" style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--border);">
                  <span>${formatShortDateES(r.fecha)} · ${escapeHtml(r.label)}</span>
                  <strong class="text-amber">−${formatNumber(r.qty, 2)} c.</strong>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>
      `);
    });
  });

  container.querySelectorAll('[data-del-loss]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Anular esta merma? Los huevos volverán al stock disponible.')) {
        await store.deleteLoss(btn.dataset.delLoss);
        showToast('Merma anulada');
      }
    });
  });

  container.querySelector('#mort-inline-minus')?.addEventListener('click', () => {
    uiState.prodMuertas = Math.max(0, (Number(uiState.prodMuertas) || 0) - 1);
    const inp = container.querySelector('#prod-muertas');
    if (inp) inp.value = uiState.prodMuertas;
    updatePreviewDOM();
  });
  container.querySelector('#mort-inline-plus')?.addEventListener('click', () => {
    uiState.prodMuertas = (Number(uiState.prodMuertas) || 0) + 1;
    const inp = container.querySelector('#prod-muertas');
    if (inp) inp.value = uiState.prodMuertas;
    updatePreviewDOM();
  });
  container.querySelector('#prod-muertas')?.addEventListener('input', (e) => {
    uiState.prodMuertas = Math.max(0, Math.round(Number(e.target.value) || 0));
    updatePreviewDOM();
  });

  container.querySelector('#prod-fecha')?.addEventListener('change', (e) => {
    uiState.prodFecha = e.target.value;
    const hintEl = container.querySelector('#prod-semana-hint');
    if (hintEl && uiState.prodFecha) {
      hintEl.innerHTML = `Semana: <strong>${escapeHtml(getWeekBounds(uiState.prodFecha).label)}</strong>`;
    }
  });

  container.querySelector('#prod-notas')?.addEventListener('input', (e) => {
    uiState.prodNotas = e.target.value;
  });

  container.querySelectorAll('[data-galpon-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.prodGalponId = btn.dataset.galponId;
      renderProduccionView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelectorAll('.step-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tipo = btn.dataset.tipo;
      const unit = btn.dataset.unit;
      const delta = Number(btn.dataset.step);
      const curr = Number(uiState.prodInputs[tipo][unit]) || 0;
      const next = Math.max(0, curr + delta);
      uiState.prodInputs[tipo][unit] = next;
      const input = container.querySelector(`input[data-input-tipo="${tipo}"][data-input-unit="${unit}"]`);
      if (input) input.value = next;
      updatePreviewDOM();
    });
  });

  container.querySelectorAll('input[data-input-tipo]').forEach((input) => {
    input.addEventListener('input', () => {
      const tipo = input.dataset.inputTipo;
      const unit = input.dataset.inputUnit;
      uiState.prodInputs[tipo][unit] = Math.max(0, Number(input.value) || 0);
      updatePreviewDOM();
    });
  });

  container.querySelector('#btn-cancel-edit-prod')?.addEventListener('click', () => {
    resetProdFormState(uiState);
    renderProduccionView(container, store.getSnapshot(), uiState);
    showToast('Edición cancelada');
  });

  container.querySelector('#form-produccion')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { totalCart, totalHuevos, postura, aves, muertasHoy, sepRestantes } = computePreview();
    if (totalCart <= 0 && muertasHoy <= 0) {
      showToast(
        uiState.editingProdId
          ? 'Ingresa al menos 1 caja/cartón o usa 🗑️ para eliminar el registro.'
          : 'Ingresa al menos 1 caja/cartón o una baja de ave para guardar.',
        'error'
      );
      return;
    }

    const fechaSel = uiState.prodFecha || getTodayISO();

    if (muertasHoy > 0) {
      await store.addMortality({
        fecha: fechaSel,
        galponId: activeGalpon.id,
        galponNombre: activeGalpon.nombre,
        cantidad: muertasHoy,
        causa: 'Registro en recolección',
        notas: (uiState.prodNotas || '').trim()
      });
    }

    const wasEditing = Boolean(uiState.editingProdId);
    if (totalCart > 0) {
      const cajas = {};
      const cartones = {};
      const totalCartonesPorTipo = {};
      for (const t of EGG_TYPES) {
        cajas[t] = Number(uiState.prodInputs[t].cajas) || 0;
        cartones[t] = Number(uiState.prodInputs[t].cartones) || 0;
        totalCartonesPorTipo[t] = toCartones(cajas[t], cartones[t], settings);
      }

      const payload = {
        fecha: fechaSel,
        tipoPeriodo: isWeeklyMode ? 'semanal' : 'diaria',
        diasPeriodo: periodDays,
        semanaLabel: isWeeklyMode ? getWeekBounds(fechaSel).label : null,
        galponId: activeGalpon.id,
        galponNombre: activeGalpon.nombre,
        avesAlRegistro: aves,
        cajas,
        cartones,
        totalCartonesPorTipo,
        totalHuevos,
        porcentajePostura: Math.round(postura * 100) / 100,
        notas: (uiState.prodNotas || '').trim()
      };

      if (uiState.editingProdId) {
        await store.updateProduction(uiState.editingProdId, payload);
      } else {
        await store.addProduction(payload);
      }
    }

    resetProdFormState(uiState);
    const tipoTxt = isWeeklyMode ? 'semanal' : 'diaria';
    if (totalCart > 0 && sepRestantes < 0) {
      showToast(
        `Producción guardada (+${formatNumber(totalCart, 1)} cart. huevos · −${formatNumber(totalCart, 1)} sep.). Faltan ${formatNumber(Math.abs(sepRestantes), 1)} separadores (stock: ${formatNumber(sepRestantes, 1)})`,
        'warning'
      );
    } else if (wasEditing) {
      showToast(`Registro actualizado (${formatNumber(totalCart, 1)} cart. · quedan ${formatNumber(sepRestantes, 1)} separadores)`);
    } else if (totalCart > 0 && muertasHoy > 0) {
      showToast(`Producción ${tipoTxt} (+${formatNumber(totalCart, 1)} cart., −${formatNumber(totalCart, 1)} sep., quedan ${formatNumber(sepRestantes, 1)}) y baja (-${muertasHoy} ave) guardadas`);
    } else if (muertasHoy > 0) {
      showToast(`Mortalidad registrada (-${muertasHoy} ave). Quedan ${aves} activas.`);
    } else {
      showToast(`Producción ${tipoTxt} guardada (+${formatNumber(totalCart, 1)} cart. huevos · −${formatNumber(totalCart, 1)} sep. · quedan ${formatNumber(sepRestantes, 1)} sep.)`);
    }
  });

  container.querySelectorAll('[data-edit-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = store.getSnapshot().productions.find((x) => x.id === btn.dataset.editProd);
      if (!target) return;
      const pInfo = getProductionPeriodInfo(target);
      uiState.editingProdId = target.id;
      uiState.prodFecha = target.fecha || getTodayISO();
      uiState.prodPeriodo = pInfo.tipoPeriodo;
      if (target.galponId) uiState.prodGalponId = target.galponId;
      uiState.prodMuertas = 0;
      uiState.prodNotas = target.notas || '';
      uiState.prodInputs = createEmptyProdInputs();
      for (const t of EGG_TYPES) {
        if (target.cajas?.[t] !== undefined || target.cartones?.[t] !== undefined) {
          uiState.prodInputs[t] = {
            cajas: Number(target.cajas?.[t]) || 0,
            cartones: Number(target.cartones?.[t]) || 0
          };
        } else {
          const sp = splitCajasYCartones(Number(target?.totalCartonesPorTipo?.[t]) || 0, settings);
          uiState.prodInputs[t] = { cajas: sp.cajas, cartones: sp.cartones };
        }
      }
      renderProduccionView(container, store.getSnapshot(), uiState);
      container.querySelector('#prod-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  container.querySelectorAll('[data-del-prod]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Eliminar este registro de producción? También se descontará del stock disponible.')) {
        if (uiState.editingProdId === btn.dataset.delProd) {
          resetProdFormState(uiState);
        }
        await store.deleteProduction(btn.dataset.delProd);
        showToast('Registro de producción eliminado');
      }
    });
  });

  container.querySelector('#btn-card-add-sanidad')?.addEventListener('click', () => {
    openSanidadModal(store.getSnapshot(), uiState.prodGalponId);
  });

  container.querySelectorAll('[data-done-sanidad]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await store.markSanidadCompleted(btn.dataset.doneSanidad);
      showToast('Recordatorio de sanidad completado');
    });
  });

  container.querySelectorAll('[data-del-sanidad]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Eliminar este registro sanitario?')) {
        await store.deleteSanidadLog(btn.dataset.delSanidad);
        showToast('Registro sanitario eliminado');
      }
    });
  });
}

function resetExpenseFormState(uiState, settings) {
  uiState.editingExpId = null;
  uiState.expDesc = '';
  const cat = uiState.expCategoria || 'Alimento';
  uiState.expCantidad = cat === 'Alimento' ? 1 : cat === 'Separadores' ? 100 : 1;
  uiState.expUnitario = cat === 'Alimento'
    ? (Number(settings?.estructuraCostos?.precioSaco) || 0)
    : cat === 'Separadores'
      ? (Number(settings?.estructuraCostos?.costoSeparadorPorCarton) || 0)
      : 0;
  uiState.expTotal = Math.round(uiState.expCantidad * uiState.expUnitario * 100) / 100;
  uiState.expDiasCobertura = 7;
}

export function renderInsumosView(container, state, uiState) {
  const { settings, expenses, feedConsumptions = [] } = state;
  const weekly = calculateWeeklyTraceability(state);
  const supplyInv = calculateSupplyInventory(state);
  const be = calculateBreakEven(state);
  const refSacos = Number(settings?.referenciaSemanal?.sacosAlimentoSemana) || 3.5;
  const refCajas = Number(settings?.referenciaSemanal?.cajasHuevoSemana) || 3.5;

  if (!uiState.expFecha) uiState.expFecha = getTodayISO();
  if (!uiState.expCategoria) uiState.expCategoria = 'Alimento';
  if (!uiState.expDiasCobertura) uiState.expDiasCobertura = 7;

  const editingExp = uiState.editingExpId
    ? expenses.find((x) => x.id === uiState.editingExpId) || null
    : null;
  if (uiState.editingExpId && !editingExp) {
    uiState.editingExpId = null;
  }

  const cat = uiState.expCategoria;
  const sortedExpenses = [...expenses].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  const sortedFeedConsumptions = [...feedConsumptions].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

  const defaultUnitCost = cat === 'Alimento'
    ? (Number(settings?.estructuraCostos?.precioSaco) || 0)
    : cat === 'Separadores'
      ? (Number(settings?.estructuraCostos?.costoSeparadorPorCarton) || 0)
      : 0;
  const formQty = uiState.expCantidad !== undefined ? uiState.expCantidad : (cat === 'Alimento' ? 1 : 100);
  const formUnit = uiState.expUnitario !== undefined ? uiState.expUnitario : defaultUnitCost;
  const formTotal = uiState.expTotal !== undefined
    ? uiState.expTotal
    : Math.round(formQty * formUnit * 100) / 100;

  container.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>📦 Inventario Real de Insumos y Costo Promedio</h2>
          <p class="muted">Los separadores se descuentan automáticamente con cada cartón de huevo reportado</p>
        </div>
        <div class="inline-mini-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-adjust-supply-init">⚙️ Stock Inicial</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-add-feed-use">➖ Consumo Alimento</button>
        </div>
      </div>

      <div class="stock-grid">
        <div class="stock-card ${supplyInv.separadores.disponible < 0 || (supplyInv.separadores.diasRestantes !== null && supplyInv.separadores.diasRestantes <= 3) ? 'stock-low' : 'stock-ok'}">
          <div class="stock-card-top">
            <span class="badge ${supplyInv.separadores.disponible < 0 || (supplyInv.separadores.diasRestantes !== null && supplyInv.separadores.diasRestantes <= 3) ? 'badge-red' : 'badge-green'}">📦 Separadores</span>
            <span class="stock-eggs">${supplyInv.separadores.usaPromedioReal ? `${supplyInv.separadores.comprasCount} compra(s)` : 'Base config.'}</span>
          </div>
          <div class="stock-main">${formatNumber(supplyInv.separadores.disponible, 1)} disponibles</div>
          <div class="stock-sub">
            Entradas (Ini + Comp): ${formatNumber(supplyInv.separadores.inicial + supplyInv.separadores.comprados, 1)}
            <br>Consumidos en huevos: <strong>−${formatNumber(supplyInv.separadores.consumidos, 1)}</strong>
            <br>Costo prom.: <strong>${formatMoney(supplyInv.separadores.costoPromedio, settings)}</strong> / u.
            ${supplyInv.separadores.diasRestantes !== null ? `<br>⏳ Alcanza para ~<strong>${formatNumber(supplyInv.separadores.diasRestantes, 1)} días</strong> (${formatNumber(supplyInv.separadores.consumoDiario, 1)} cart./día)` : ''}
          </div>
          ${supplyInv.separadores.disponible < 0 ? `
            <div class="text-red small mt-xs"><strong>⚠️ Faltan ${formatNumber(supplyInv.separadores.faltante, 1)} separadores (negativo). Repón stock.</strong></div>
          ` : (supplyInv.separadores.diasRestantes !== null && supplyInv.separadores.diasRestantes <= 3 ? `
            <div class="text-red small mt-xs"><strong>🔴 ¡Alerta de recompra! Quedan ≤3 días de separadores.</strong></div>
          ` : '')}
        </div>

        <div class="stock-card ${supplyInv.alimento.disponible < 0 || (supplyInv.alimento.diasRestantes !== null && supplyInv.alimento.diasRestantes <= 3) ? 'stock-low' : 'stock-ok'}">
          <div class="stock-card-top">
            <span class="badge ${supplyInv.alimento.disponible < 0 || (supplyInv.alimento.diasRestantes !== null && supplyInv.alimento.diasRestantes <= 3) ? 'badge-red' : 'badge-green'}">🌾 Alimento (Sacos)</span>
            <span class="stock-eggs">${supplyInv.alimento.usaPromedioReal ? `${supplyInv.alimento.comprasCount} compra(s)` : 'Base config.'}</span>
          </div>
          <div class="stock-main">${formatNumber(supplyInv.alimento.disponible, 1)} sacos</div>
          <div class="stock-sub">
            Ini: ${formatNumber(supplyInv.alimento.inicial, 1)} + Comp: ${formatNumber(supplyInv.alimento.comprados, 1)} − Uso: <strong>${formatNumber(supplyInv.alimento.consumidos, 1)}</strong>
            <br>Costo prom.: <strong>${formatMoney(supplyInv.alimento.costoPromedio, settings)}</strong> / saco
            ${supplyInv.alimento.consumoAutoActivo ? `<br>🤖 Auto-descuento desde ${formatShortDateES(supplyInv.alimento.consumoAutoDesde)} (${supplyInv.alimento.diasAutoTranscurridos} día(s) incl. hoy: −${formatNumber(supplyInv.alimento.consumoAutoSacos, 2)} s.)` : ''}
            ${supplyInv.alimento.diasRestantes !== null ? `<br>⏳ Alcanza para ~<strong>${formatNumber(supplyInv.alimento.diasRestantes, 1)} días</strong> (${formatNumber(supplyInv.alimento.consumoDiario, 2)} sacos/día)` : ''}
          </div>
          ${!supplyInv.alimento.consumoAutoActivo ? `
            <div class="mt-xs">
              <button type="button" class="btn btn-secondary btn-xs" id="btn-consume-feed-today">
                ${feedConsumptions.some((fc) => fc.fecha === getTodayISO())
                  ? `✓ Ya hay consumo hoy · ➖ Descontar otro (${formatNumber(supplyInv.alimento.consumoDiario, 2)} s.)`
                  : `➖ Consumir lo de hoy (−${formatNumber(supplyInv.alimento.consumoDiario, 2)} s.)`}
              </button>
            </div>
          ` : ''}
          ${supplyInv.alimento.disponible < 0 ? `
            <div class="text-red small mt-xs"><strong>⚠️ Faltan ${formatNumber(supplyInv.alimento.faltante, 1)} sacos (negativo).</strong></div>
          ` : (supplyInv.alimento.diasRestantes !== null && supplyInv.alimento.diasRestantes <= 3 ? `
            <div class="text-red small mt-xs"><strong>🔴 ¡Alerta de recompra! Alimento para ≤3 días.</strong></div>
          ` : '')}
        </div>
      </div>

      <div class="live-summary-bar mt-sm">
        <div>
          <span class="muted small">Costo real por cartón (${escapeHtml(be.baseCostoSource)})</span>
          <strong>Operativo: ${formatMoney(be.costoOperativoPorCarton, settings)} · Contable: ${formatMoney(be.costoTotalContablePorCarton, settings)}</strong>
        </div>
        <div class="text-right">
          <span class="muted small">Venta sugerida (+20% / +30%)</span>
          <strong class="text-green">${formatMoney(be.precioSugeridoMargen20, settings)} – ${formatMoney(be.precioSugeridoMargen30, settings)}</strong>
        </div>
      </div>
      ${be.alertasMargen.length > 0 ? `
        <div class="stock-guard guard-warn mt-xs">
          <div>
            ⚠️ <strong>Alerta de margen:</strong> Con tu costo actual de <strong>${formatMoney(be.costoTotalContablePorCarton, settings)}/cartón</strong>,
            ${be.alertasMargen.map((m) => `Tipo ${m.tipo} (${formatMoney(m.precioCarton, settings)}: ${m.estado === 'perdida' ? 'pérdida' : `${formatNumber(m.margenPct, 0)}% margen`})`).join(', ')}.
          </div>
        </div>
      ` : ''}

      ${sortedFeedConsumptions.length > 0 ? `
        <div class="list-stack mt-xs">
          ${sortedFeedConsumptions.slice(0, 5).map((fc) => `
            <div class="list-item">
              <div class="list-item-main">
                <div class="list-title">
                  <span class="badge badge-amber">🍽️ Consumo Alimento</span>
                  <strong>${formatShortDateES(fc.fecha)}</strong>
                  <span>−${formatNumber(fc.cantidad, 1)} saco(s)</span>
                </div>
                ${fc.notas ? `<div class="list-sub">${escapeHtml(fc.notas)}</div>` : ''}
              </div>
              <button type="button" class="btn btn-ghost-danger btn-sm" data-del-feed="${escapeHtml(fc.id)}" title="Anular consumo">🗑️</button>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </section>

    <section class="card form-card" id="exp-form-card">
      <div class="card-head">
        <div>
          <h2>${editingExp ? '✏️ Modificar Compra o Gasto' : '🌾 Registrar Compra de Insumos o Gasto'}</h2>
          <p class="muted">Alimento (sacos), separadores/cartones, mano de obra y otros gastos</p>
        </div>
      </div>

      ${editingExp ? `
        <div class="edit-banner">
          <span>✏️ Editando <strong>${escapeHtml(editingExp.categoria)}</strong> del ${formatShortDateES(editingExp.fecha)}. Corrige cantidad, costo unitario o total y guarda.</span>
          <button type="button" class="btn btn-secondary btn-xs" id="btn-cancel-edit-exp">✕ Cancelar</button>
        </div>
      ` : ''}

      <div class="segmented-pills four-cols" id="exp-cat-pills">
        ${['Alimento', 'Separadores', 'Mano de obra', 'Otros'].map((c) => `
          <button type="button" class="seg-btn ${cat === c ? 'active' : ''}" data-exp-cat="${c}">
            <strong>${c === 'Alimento' ? '🌾 Alimento' : c === 'Separadores' ? '📦 Separadores' : c === 'Mano de obra' ? '👷 Mano Obra' : '🧾 Otros'}</strong>
          </button>
        `).join('')}
      </div>

      <form id="form-expense" class="mt-sm">
        <div class="form-row-2">
          <label class="field">
            <span>Fecha</span>
            <input type="date" id="exp-fecha" value="${escapeHtml(uiState.expFecha)}" required />
          </label>
          <label class="field">
            <span>${cat === 'Alimento' ? 'Marca / Proveedor' : 'Descripción'}</span>
            <input type="text" id="exp-desc" value="${escapeHtml(uiState.expDesc || '')}" placeholder="${cat === 'Alimento' ? 'Ej: Saco Ponedora 40kg ($32)' : cat === 'Separadores' ? 'Ej: Paca 100 cartones ($10 = $0.10 c/u)' : 'Ej: Pago semanal galponero'}" />
          </label>
        </div>

        ${(cat === 'Alimento' || cat === 'Separadores') ? `
          <div class="form-row-3">
            <label class="field">
              <span>${cat === 'Alimento' ? 'Cantidad comprada (Sacos)' : 'Separadores comprados (Unid.)'}</span>
              <input type="number" id="exp-cantidad" min="0.1" step="any" inputmode="decimal" value="${formQty}" required />
            </label>
            <label class="field">
              <span>Costo Unitario (USD)</span>
              <input type="number" id="exp-unitario" min="0" step="any" inputmode="decimal" value="${formUnit}" required />
            </label>
            <label class="field">
              <span>Total Pagado (USD)</span>
              <input type="number" id="exp-total" min="0" step="any" inputmode="decimal" value="${formTotal}" required />
            </label>
          </div>
          ${cat === 'Separadores' ? `<p class="muted small mt-xs">ℹ️ Cada compra suma separadores vacíos al inventario. Cada vez que registras huevos en Producción, se restan automáticamente 1 a 1.</p>` : ''}
        ` : `
          <div class="form-row-2">
            <label class="field">
              <span>Monto Total Pagado (${escapeHtml(settings.moneda || '$')} USD)</span>
              <input type="number" id="exp-total" min="0.01" step="any" inputmode="decimal" value="${uiState.expTotal || ''}" placeholder="0.00" required />
            </label>
            ${cat === 'Mano de obra' ? `
              <div class="field">
                <span>Cobertura del pago (días que cubre)</span>
                <div class="segmented-pills three-cols" id="exp-cobertura-pills">
                  ${[{ d: 7, lbl: '7d Semanal' }, { d: 15, lbl: '15d Quinc.' }, { d: 30, lbl: '30d Mens.' }].map((opt) => `
                    <button type="button" class="seg-btn ${Number(uiState.expDiasCobertura) === opt.d ? 'active' : ''}" data-exp-cobertura="${opt.d}">
                      <strong>${opt.lbl}</strong>
                    </button>
                  `).join('')}
                </div>
                <small class="muted" id="exp-mo-daily-hint">
                  ${Number(uiState.expTotal) > 0
                    ? `Equivale a ${formatMoney(Number(uiState.expTotal) / (Number(uiState.expDiasCobertura) || 7), settings)}/día en tus costos`
                    : 'Ej: si pagas $20 o $30 semanal, déjalo en 7d Semanal'}
                </small>
              </div>
            ` : ''}
          </div>
        `}

        <div class="form-row-2">
          <label class="field">
            <span>Estado del pago</span>
            <select id="exp-estado-pago">
              <option value="Pagado" ${(uiState.expEstadoPago || 'Pagado') === 'Pagado' ? 'selected' : ''}>✅ Pagado</option>
              <option value="Pendiente" ${uiState.expEstadoPago === 'Pendiente' ? 'selected' : ''}>⏳ Por pagar (A crédito)</option>
            </select>
          </label>
          <label class="field" id="exp-metodo-wrap" ${uiState.expEstadoPago === 'Pendiente' ? 'hidden' : ''}>
            <span>Método de pago</span>
            <select id="exp-metodo-pago">
              ${PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m)}" ${(uiState.expMetodoPago || 'Pago Móvil') === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
            </select>
          </label>
          <label class="field" id="exp-vence-wrap" ${uiState.expEstadoPago === 'Pendiente' ? '' : 'hidden'}>
            <span>Fecha vencimiento (opc.)</span>
            <input type="date" id="exp-vencimiento" value="${escapeHtml(uiState.expVencimiento || '')}" />
          </label>
        </div>

        <button type="submit" class="btn btn-primary btn-lg btn-block">
          ${editingExp ? '💾 Guardar Cambios y Recalcular Stock' : '💾 Guardar Gasto / Insumo'}
        </button>
      </form>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>📅 Trazabilidad Semanal Comparativa</h3>
          <p class="muted small">Referencia configurada: ~${refSacos} sacos/sem · ~${refCajas} cajas/sem</p>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Semana</th>
              <th>Producción</th>
              <th>Alimento (Sacos / $)</th>
              <th>Separadores & M. Obra</th>
              <th>Costo Real vs Prod.</th>
            </tr>
          </thead>
          <tbody>
            ${weekly.map((w) => `
              <tr>
                <td>
                  <strong>${escapeHtml(w.label)}</strong>
                  <br><small class="muted">${w.diasConProduccion} días${w.tieneSemanal ? ' (Semanal)' : ' reg.'} · ${w.posturaPromedio.toFixed(1)}% post.</small>
                </td>
                <td>
                  <strong>${escapeHtml(w.produccionTexto)}</strong>
                  <br><small class="muted">${formatNumber(w.produccionCajas, 2)} cajas (Ref: ${refCajas})</small>
                </td>
                <td>
                  <strong>${formatNumber(w.sacosAlimento, 1)} sacos</strong> (Ref: ${refSacos})
                  <br><small class="text-red">${formatMoney(w.costoAlimento, settings)}</small>
                </td>
                <td>
                  <div class="small">Sep: +${formatNumber(w.separadoresComprados, 0)} / −${formatNumber(w.separadoresConsumidos, 1)} u. (${formatMoney(w.costoSeparadores, settings)})</div>
                  <div class="small">M.O.: ${formatMoney(w.costoManoObra, settings)}</div>
                  ${w.costoOtros > 0 ? `<div class="small">Otros: ${formatMoney(w.costoOtros, settings)}</div>` : ''}
                </td>
                <td>
                  ${w.produccionCajas > 0 ? `
                    <div><strong>${formatMoney(w.costoTotalSemanaPorCarton, settings)}</strong> <small class="muted">total / cartón</small></div>
                    <div class="small muted">Alim: ${formatMoney(w.costoAlimentoPorCarton, settings)}/c · ${w.sacosPorCaja.toFixed(2)} sacos/caja</div>
                    <div class="small ${w.pctAlimentoSobreValor > 65 ? 'text-red' : 'text-green'}">${w.pctAlimentoSobreValor.toFixed(1)}% alimento/valor</div>
                  ` : '<span class="muted small">Sin producción aún</span>'}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <h3>🧾 Historial de Compras y Gastos</h3>
      </div>
      ${sortedExpenses.length === 0 ? `
        <p class="empty-state">No hay compras o gastos registrados todavía.</p>
      ` : `
        <div class="list-stack">
          ${sortedExpenses.slice(0, 25).map((e) => {
            const eRate = getExpenseRateInfo(e, state);
            const isPend = e.estadoPago === 'Pendiente';
            return `
            <div class="list-item">
              <div class="list-item-main">
                <div class="list-title">
                  <span class="badge badge-neutral">${escapeHtml(e.categoria)}</span>
                  <strong>${formatShortDateES(e.fecha)}</strong>
                  <span class="text-red"><strong>${formatMoney(e.total, settings)}</strong></span>
                  ${isPend ? `<span class="badge badge-amber">⏳ Por pagar${e.fechaVencimiento ? ` · Vence ${formatShortDateES(e.fechaVencimiento)}` : ''}</span>` : (e.metodoPago ? `<span class="badge badge-neutral">${escapeHtml(e.metodoPago)}</span>` : '')}
                </div>
                <div class="list-sub">
                  ${escapeHtml(e.descripcion || e.categoria)}
                  ${e.cantidad && (e.categoria === 'Alimento' || e.categoria === 'Separadores')
                    ? ` · ${formatNumber(e.cantidad, 1)} u. x ${formatMoney(e.costoUnitario, settings)}`
                    : (e.categoria === 'Mano de obra' ? ` · Cobertura: ${Number(e.diasCobertura) || ((Number(e.total) || 0) < 100 ? 7 : 30)} días` : '')}
                </div>
                ${eRate.tasa > 0 ? `
                  <div class="rate-line-strip">
                    <span class="rate-pill">Tasa: <strong>${formatRate(eRate.tasa)}</strong> → <strong>${formatBsAmount(eRate.totalBs)}</strong>${eRate.exact ? '' : ' <small>(ref.)</small>'}</span>
                  </div>
                ` : ''}
              </div>
              <div class="inline-mini-actions">
                ${isPend ? `<button type="button" class="btn btn-pay btn-sm" data-pay-exp="${escapeHtml(e.id)}" title="Marcar pagado">💰 Pagar</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" data-edit-exp="${escapeHtml(e.id)}" title="Editar compra o gasto">✏️ Editar</button>
                <button type="button" class="btn btn-ghost-danger btn-sm" data-del-exp="${escapeHtml(e.id)}" title="Eliminar gasto">🗑️</button>
              </div>
            </div>
            `;
          }).join('')}
        </div>
      `}
    </section>
  `;

  container.querySelector('#btn-adjust-supply-init')?.addEventListener('click', () => {
    const cur = settings.stockInicialInsumos || {};
    openModal('Ajustar Stock Inicial de Insumos', `
      <form id="modal-supply-init-form" class="list-stack">
        <p class="muted small">
          Separadores ya consumidos por huevos producidos: <strong>${formatNumber(supplyInv.separadores.consumidos, 1)}</strong>.
          <br>Disponible = (Inicial + Comprados) − Consumidos.
        </p>
        <label class="field">
          <span>Separadores iniciales (base antes de consumos)</span>
          <input type="number" id="init-sep" min="0" step="any" inputmode="decimal" value="${Number(cur.separadores) || 0}" required />
        </label>
        <label class="field">
          <span>Alimento inicial disponible (sacos)</span>
          <input type="number" id="init-alim" min="0" step="any" inputmode="decimal" value="${Number(cur.sacosAlimento) || 0}" required />
        </label>
        <label class="checkbox-field" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" id="init-auto-alim" ${cur.consumoAlimentoAuto ? 'checked' : ''} />
          <span>🤖 Descontar alimento automáticamente cada día (incluye el día de inicio · ${formatNumber(supplyInv.alimento.consumoDiario, 2)} sacos/día)</span>
        </label>
        <label class="field" id="wrap-auto-desde" style="${cur.consumoAlimentoAuto ? '' : 'display:none;'}">
          <span>Descontar automáticamente desde</span>
          <input type="date" id="init-auto-desde" value="${escapeHtml(cur.consumoAlimentoAutoDesde || getTodayISO())}" />
        </label>
        <button type="submit" class="btn btn-primary btn-block">💾 Guardar Stock Inicial</button>
      </form>
    `, (sheet) => {
      const chk = sheet.querySelector('#init-auto-alim');
      const wrapDesde = sheet.querySelector('#wrap-auto-desde');
      chk?.addEventListener('change', () => {
        if (wrapDesde) wrapDesde.style.display = chk.checked ? '' : 'none';
      });
      sheet.querySelector('#modal-supply-init-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const separadores = Math.max(0, Number(sheet.querySelector('#init-sep').value) || 0);
        const sacosAlimento = Math.max(0, Number(sheet.querySelector('#init-alim').value) || 0);
        const consumoAlimentoAuto = Boolean(sheet.querySelector('#init-auto-alim')?.checked);
        const consumoAlimentoAutoDesde = consumoAlimentoAuto
          ? (sheet.querySelector('#init-auto-desde')?.value || getTodayISO())
          : (cur.consumoAlimentoAutoDesde || null);
        await store.saveSettings(
          {
            ...settings,
            stockInicialInsumos: {
              ...cur,
              separadores,
              sacosAlimento,
              consumoAlimentoAuto,
              consumoAlimentoAutoDesde
            }
          },
          { auditSummary: `Ajustó stock inicial insumos (Sep: ${separadores}, Alim: ${sacosAlimento}s, Auto: ${consumoAlimentoAuto ? 'Sí' : 'No'})` }
        );
        closeModal();
        showToast('Stock inicial y consumo de alimento actualizados');
      });
    });
  });

  container.querySelector('#btn-consume-feed-today')?.addEventListener('click', async () => {
    const qty = Math.max(0.05, Math.round(supplyInv.alimento.consumoDiario * 100) / 100);
    await store.addFeedConsumption({
      fecha: getTodayISO(),
      cantidad: qty,
      notas: 'Consumo diario correspondiente'
    });
    showToast(`Consumo de hoy descontado (−${formatNumber(qty, 2)} sacos)`);
  });

  container.querySelector('#btn-add-feed-use')?.addEventListener('click', () => {
    const daySacos = Math.round(supplyInv.alimento.consumoDiario * 100) / 100;
    const weekSacos = Math.round(supplyInv.alimento.consumoDiario * 7 * 100) / 100;
    openModal('Registrar Consumo de Alimento', `
      <form id="modal-feed-use-form" class="list-stack">
        <div class="field">
          <span>Acceso rápido (presiona para llenar)</span>
          <div class="inline-mini-actions" style="flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-xs" data-feed-preset="${daySacos}">1 día (${daySacos}s)</button>
            <button type="button" class="btn btn-secondary btn-xs" data-feed-preset="1">1 saco</button>
            <button type="button" class="btn btn-secondary btn-xs" data-feed-preset="${weekSacos}">1 semana (${weekSacos}s)</button>
          </div>
        </div>
        <label class="field">
          <span>Fecha</span>
          <input type="date" id="feed-use-fecha" value="${getTodayISO()}" required />
        </label>
        <label class="field">
          <span>Sacos consumidos</span>
          <input type="number" id="feed-use-qty" min="0.05" step="any" inputmode="decimal" value="1" required />
        </label>
        <label class="field">
          <span>Notas (opcional)</span>
          <input type="text" id="feed-use-notes" placeholder="Ej: Consumo de la semana Galpón 1" />
        </label>
        <button type="submit" class="btn btn-primary btn-block">➖ Descontar de Alimento</button>
      </form>
    `, (sheet) => {
      sheet.querySelectorAll('[data-feed-preset]').forEach((pbtn) => {
        pbtn.addEventListener('click', () => {
          const inp = sheet.querySelector('#feed-use-qty');
          if (inp) inp.value = pbtn.dataset.feedPreset;
        });
      });
      sheet.querySelector('#modal-feed-use-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const cantidad = Math.max(0, Number(sheet.querySelector('#feed-use-qty').value) || 0);
        if (cantidad <= 0) {
          showToast('Ingresa una cantidad mayor a 0', 'error');
          return;
        }
        await store.addFeedConsumption({
          fecha: sheet.querySelector('#feed-use-fecha').value || getTodayISO(),
          cantidad,
          notas: (sheet.querySelector('#feed-use-notes').value || '').trim()
        });
        closeModal();
        showToast(`Consumo registrado (−${formatNumber(cantidad, 1)} sacos)`);
      });
    });
  });

  container.querySelectorAll('[data-del-feed]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Anular este consumo de alimento?')) {
        await store.deleteFeedConsumption(btn.dataset.delFeed);
        showToast('Consumo de alimento anulado');
      }
    });
  });

  container.querySelector('#btn-cancel-edit-exp')?.addEventListener('click', () => {
    resetExpenseFormState(uiState, settings);
    renderInsumosView(container, store.getSnapshot(), uiState);
    showToast('Edición cancelada');
  });

  container.querySelectorAll('[data-exp-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.expCategoria = btn.dataset.expCat;
      if (!uiState.editingExpId) {
        resetExpenseFormState(uiState, settings);
      }
      renderInsumosView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelector('#exp-fecha')?.addEventListener('change', (e) => {
    uiState.expFecha = e.target.value;
  });
  container.querySelector('#exp-desc')?.addEventListener('input', (e) => {
    uiState.expDesc = e.target.value;
  });

  const cantEl = container.querySelector('#exp-cantidad');
  const unitEl = container.querySelector('#exp-unitario');
  const totalEl = container.querySelector('#exp-total');

  const recalcTotal = () => {
    if (cantEl && unitEl && totalEl) {
      uiState.expCantidad = Number(cantEl.value) || 0;
      uiState.expUnitario = Number(unitEl.value) || 0;
      const t = uiState.expCantidad * uiState.expUnitario;
      totalEl.value = Math.round(t * 100) / 100;
      uiState.expTotal = Number(totalEl.value) || 0;
    }
  };
  cantEl?.addEventListener('input', recalcTotal);
  unitEl?.addEventListener('input', recalcTotal);
  container.querySelectorAll('[data-exp-cobertura]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.expDiasCobertura = Number(btn.dataset.expCobertura) || 7;
      container.querySelectorAll('[data-exp-cobertura]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.expCobertura) === uiState.expDiasCobertura);
      });
      const hint = container.querySelector('#exp-mo-daily-hint');
      const totVal = Number(container.querySelector('#exp-total')?.value) || 0;
      if (hint && totVal > 0) {
        hint.textContent = `Equivale a ${formatMoney(totVal / uiState.expDiasCobertura, settings)}/día en tus costos`;
      }
    });
  });

  totalEl?.addEventListener('input', () => {
    uiState.expTotal = Number(totalEl.value) || 0;
    if (cantEl && unitEl && Number(cantEl.value) > 0) {
      const avg = uiState.expTotal / Number(cantEl.value);
      unitEl.value = Math.round(avg * 10000) / 10000;
      uiState.expUnitario = Number(unitEl.value) || 0;
    }
    const hint = container.querySelector('#exp-mo-daily-hint');
    if (hint && cat === 'Mano de obra') {
      hint.textContent = uiState.expTotal > 0
        ? `Equivale a ${formatMoney(uiState.expTotal / (Number(uiState.expDiasCobertura) || 7), settings)}/día en tus costos`
        : 'Ej: si pagas $20 o $30 semanal, déjalo en 7d Semanal';
    }
  });

  const estPagoSel = container.querySelector('#exp-estado-pago');
  estPagoSel?.addEventListener('change', () => {
    uiState.expEstadoPago = estPagoSel.value;
    const isPend = estPagoSel.value === 'Pendiente';
    const metWrap = container.querySelector('#exp-metodo-wrap');
    const venWrap = container.querySelector('#exp-vence-wrap');
    if (metWrap) metWrap.hidden = isPend;
    if (venWrap) venWrap.hidden = !isPend;
  });

  container.querySelector('#form-expense')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const total = Number(totalEl?.value) || 0;
    if (total <= 0) {
      showToast('El monto total debe ser mayor a 0', 'error');
      return;
    }
    const cantidad = cantEl ? (Number(cantEl.value) || 1) : 1;
    const costoUnitario = unitEl ? (Number(unitEl.value) || 0) : total;
    const descripcion = (container.querySelector('#exp-desc')?.value || '').trim();
    const estadoPago = container.querySelector('#exp-estado-pago')?.value === 'Pendiente' ? 'Pendiente' : 'Pagado';
    const metodoPago = estadoPago === 'Pagado' ? (container.querySelector('#exp-metodo-pago')?.value || 'Pago Móvil') : '';
    const fechaVencimiento = estadoPago === 'Pendiente' ? (container.querySelector('#exp-vencimiento')?.value || '') : '';
    const payload = {
      fecha: container.querySelector('#exp-fecha').value || getTodayISO(),
      categoria: cat,
      descripcion: descripcion || cat,
      cantidad,
      costoUnitario,
      total,
      estadoPago,
      metodoPago,
      fechaVencimiento,
      diasCobertura: cat === 'Mano de obra' ? (Number(uiState.expDiasCobertura) || 7) : null
    };

    const wasEdit = Boolean(uiState.editingExpId);
    if (uiState.editingExpId) {
      await store.updateExpense(uiState.editingExpId, payload);
    } else {
      await store.addExpense(payload);
    }

    resetExpenseFormState(uiState, settings);
    uiState.expEstadoPago = 'Pagado';
    uiState.expVencimiento = '';
    if (cat === 'Alimento' || cat === 'Separadores') {
      const updatedBe = calculateBreakEven(store.getSnapshot());
      if (updatedBe.alertasMargen.length > 0) {
        const affected = updatedBe.alertasMargen.map((m) => `Tipo ${m.tipo}`).join(', ');
        showToast(
          `Guardado. ⚠️ Costo (${formatMoney(updatedBe.costoTotalContablePorCarton, settings)}/cart.) deja margen bajo o negativo en: ${affected}.`,
          'warning'
        );
        return;
      }
    }
    showToast(wasEdit
      ? `Compra/gasto actualizado (${cat}: ${formatMoney(total, settings)})`
      : `Gasto guardado: ${cat} (${formatMoney(total, settings)}${estadoPago === 'Pendiente' ? ' · Por pagar' : ''})`);
  });

  container.querySelectorAll('[data-pay-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = store.getSnapshot().expenses.find((x) => x.id === btn.dataset.payExp);
      if (!target) return;
      openModal(`Pagar: ${target.descripcion || target.categoria}`, `
        <form id="modal-pay-exp-form" class="modal-form">
          <div class="sync-info-box">
            <div><strong>${escapeHtml(target.descripcion || target.categoria)}</strong></div>
            <div class="small">Monto a pagar: <strong class="text-red">${formatMoney(target.total, settings)}</strong></div>
          </div>
          <label class="field">
            <span>Fecha de pago</span>
            <input type="date" id="mpe-fecha" value="${getTodayISO()}" required />
          </label>
          <label class="field">
            <span>Método de pago</span>
            <select id="mpe-metodo">
              ${PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>Referencia (opcional)</span>
            <input type="text" id="mpe-ref" placeholder="Ej: 00123456" />
          </label>
          <button type="submit" class="btn btn-pay btn-lg btn-block">✅ Confirmar Pago</button>
        </form>
      `, (sheet) => {
        sheet.querySelector('#modal-pay-exp-form')?.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          await store.markExpensePaid(target.id, {
            fechaPago: sheet.querySelector('#mpe-fecha').value || getTodayISO(),
            metodoPago: sheet.querySelector('#mpe-metodo').value || 'Pago Móvil',
            referenciaPago: sheet.querySelector('#mpe-ref').value.trim()
          });
          closeModal();
          showToast('Cuenta por pagar marcada como pagada');
        });
      });
    });
  });

  container.querySelectorAll('[data-edit-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = store.getSnapshot().expenses.find((x) => x.id === btn.dataset.editExp);
      if (!target) return;
      uiState.editingExpId = target.id;
      uiState.expCategoria = target.categoria || 'Alimento';
      uiState.expFecha = target.fecha || getTodayISO();
      uiState.expDesc = target.descripcion || '';
      uiState.expCantidad = Number(target.cantidad) || 1;
      uiState.expUnitario = Number(target.costoUnitario) || Number(target.total) || 0;
      uiState.expTotal = Number(target.total) || 0;
      uiState.expEstadoPago = target.estadoPago === 'Pendiente' ? 'Pendiente' : 'Pagado';
      uiState.expMetodoPago = target.metodoPago || 'Pago Móvil';
      uiState.expVencimiento = target.fechaVencimiento || '';
      uiState.expDiasCobertura = Number(target.diasCobertura) || ((Number(target.total) || 0) < 100 ? 7 : 30);
      renderInsumosView(container, store.getSnapshot(), uiState);
      container.querySelector('#exp-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  container.querySelectorAll('[data-del-exp]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Eliminar este registro de gasto?')) {
        if (uiState.editingExpId === btn.dataset.delExp) {
          resetExpenseFormState(uiState, settings);
        }
        await store.deleteExpense(btn.dataset.delExp);
        showToast('Gasto eliminado');
      }
    });
  });
}
