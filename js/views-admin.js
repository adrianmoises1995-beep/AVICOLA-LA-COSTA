import { store, EGG_TYPES } from './store.js';
import {
  calculateInventory,
  calculateSupplyInventory,
  calculateWeeklyTraceability,
  calculateClientBalances,
  calculateCashFlow,
  calculateBreakEven,
  getEquivalencias,
  getTotalAves,
  formatCajasYCartones,
  formatShortDateES,
  shiftPeriodAnchor,
  getTodayISO
} from './calculations.js';
import {
  escapeHtml,
  formatMoney,
  formatBs,
  formatNumber,
  showToast,
  openModal,
  closeModal
} from './ui-helpers.js';

function normalizeWhatsAppPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 11) {
    return `58${digits.slice(1)}`;
  }
  return digits;
}

function openWhatsAppMessage(phone, text) {
  const num = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(text || '');
  const url = num ? `https://wa.me/${num}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
  window.open(url, '_blank', 'noopener');
}

function buildCatalogOrderUrl(client = null) {
  const origin = typeof window !== 'undefined' && window.location?.origin?.startsWith('http')
    ? window.location.origin
    : 'https://avicola-leo.vercel.app';
  const url = new URL('/pedir.html', origin);
  if (client?.nombre && client.nombre !== 'Cliente General') {
    url.searchParams.set('nombre', client.nombre);
  }
  if (client?.telefono) {
    url.searchParams.set('tel', client.telefono);
  }
  return url.toString();
}

function getActivePagoMovil(settings) {
  const pm = settings?.pagoMovil;
  if (!pm || pm.activo === false) return null;
  const banco = String(pm.banco || '').trim();
  const cedula = String(pm.cedula || '').trim();
  const telefono = String(pm.telefono || '').trim();
  if (!banco && !cedula && !telefono) return null;
  return { banco, cedula, telefono };
}

function formatPagoMovilLines(settings) {
  const pm = getActivePagoMovil(settings);
  if (!pm) return [];
  const lines = ['', `💳 *Datos Pago Móvil:*`];
  if (pm.banco) lines.push(`• Banco: ${pm.banco}`);
  if (pm.cedula) lines.push(`• Cédula: ${pm.cedula}`);
  if (pm.telefono) lines.push(`• Teléfono: ${pm.telefono}`);
  return lines;
}

function formatPagoMovilCopyText(settings) {
  const pm = getActivePagoMovil(settings);
  if (!pm) return '';
  return [
    pm.banco ? `Banco: ${pm.banco}` : '',
    pm.cedula ? `Cédula: ${pm.cedula}` : '',
    pm.telefono ? `Teléfono: ${pm.telefono}` : ''
  ].filter(Boolean).join('\n');
}

function buildCatalogWhatsAppMessage(state, client = null) {
  const { settings } = state;
  const inv = calculateInventory(state);
  const orderLink = buildCatalogOrderUrl(client);
  const saludo = client?.nombre ? `Hola ${client.nombre},` : '¡Hola!';

  const lines = EGG_TYPES.map((t) => {
    const disp = inv.byType[t]?.disponibleCartones || 0;
    const pCart = Number(settings?.precios?.[t]?.carton) || 0;
    const pCaja = Number(settings?.precios?.[t]?.caja) || 0;
    if (disp <= 0) return `• Tipo ${t}: Agotado temporalmente`;
    return `• *Tipo ${t}*: ${formatNumber(disp, 1)} cart. disp. → ${formatMoney(pCart, settings)}/cart. | ${formatMoney(pCaja, settings)}/caja`;
  });

  return [
    `🥚 *${settings?.nombreGranja || 'Granja Avícola La Costa'}*`,
    `${saludo} te comparto nuestra disponibilidad de huevos frescos hoy:`,
    ...lines,
    ...formatPagoMovilLines(settings),
    ``,
    `📲 *Haz tu pedido directo desde este enlace y nos llega al instante:*`,
    orderLink
  ].join('\n');
}

function buildSaleWhatsAppMessage(sale, settings) {
  const nombre = sale.clienteNombre || 'Cliente';
  const statusLine = sale.estado === 'Pagado'
    ? `Estado: Pagado ✅${sale.fechaCobro ? ` el ${formatShortDateES(sale.fechaCobro)}` : ''}`
    : `Estado: Pendiente por pagar ⏳`;
  const pmLines = sale.estado === 'Pagado' ? [] : formatPagoMovilLines(settings);
  return [
    `🥚 *${settings?.nombreGranja || 'Granja Avícola La Costa'}*`,
    `Hola ${nombre}, te comparto el detalle de tu pedido:`,
    `• Fecha: ${formatShortDateES(sale.fecha)}`,
    `• Producto: ${sale.cantidad} ${sale.unidad}(s) Huevo Tipo ${sale.tipoHuevo} (${formatNumber(sale.totalCartones, 1)} cart.)`,
    `• Total: *${formatMoney(sale.totalVenta, settings)}*`,
    `• ${statusLine}`,
    ...pmLines,
    `¡Gracias por tu compra!`
  ].join('\n');
}

function buildDebtorWhatsAppMessage(debtor, settings) {
  const pendingLines = (debtor.ventas || [])
    .filter((v) => v.estado !== 'Pagado')
    .slice(0, 6)
    .map((v) => `  - ${formatShortDateES(v.fecha)}: ${v.cantidad} ${v.unidad}(s) Tipo ${v.tipoHuevo} (${formatMoney(v.totalVenta, settings)})`);
  return [
    `🥚 *${settings?.nombreGranja || 'Granja Avícola La Costa'}*`,
    `Hola ${debtor.nombre}, te enviamos tu estado de cuenta:`,
    ...pendingLines,
    `*Saldo total pendiente: ${formatMoney(debtor.saldoPendiente, settings)}*`,
    ...formatPagoMovilLines(settings),
    `Quedamos atentos. ¡Muchas gracias!`
  ].join('\n');
}

function buildWeeklyExecutiveReport(state) {
  const { settings, mortalities = [] } = state;
  const todayISO = getTodayISO();
  const inv = calculateInventory(state);
  const supplyInv = calculateSupplyInventory(state);
  const weekly = calculateWeeklyTraceability(state);
  const cfWeek = calculateCashFlow(state, 'semana', todayISO);
  const be = calculateBreakEven(state);
  const totalAves = getTotalAves(settings, mortalities);
  const currentWeek = weekly.find((w) => todayISO >= w.start && todayISO <= w.end) || weekly[0];
  const desgloseStock = EGG_TYPES.map((t) => `${t}: ${formatNumber(inv.byType[t].disponibleCartones, 1)}c`).join(' | ');
  return [
    `📊 *RESUMEN EJECUTIVO SEMANAL*`,
    `🏡 ${settings?.nombreGranja || 'Granja Avícola La Costa'}`,
    `🗓️ Semana: ${cfWeek.period.label}`,
    ``,
    `🐔 *Aves y Producción*`,
    `• Aves activas: ${totalAves}`,
    currentWeek
      ? `• Producido semana: ${currentWeek.produccionTexto} (${currentWeek.posturaPromedio.toFixed(1)}% postura)`
      : `• Producido semana: Sin registros esta semana`,
    `• Stock huevos actual: ${formatNumber(inv.totalDisponibleCartones, 1)} cart. (${desgloseStock})`,
    ``,
    `🌾 *Insumos y Cobertura*`,
    `• Alimento disp.: ${formatNumber(supplyInv.alimento.disponible, 1)} sacos${supplyInv.alimento.diasRestantes !== null ? ` (~${formatNumber(supplyInv.alimento.diasRestantes, 1)} días)` : ''}`,
    `• Separadores disp.: ${formatNumber(supplyInv.separadores.disponible, 1)} u.${supplyInv.separadores.diasRestantes !== null ? ` (~${formatNumber(supplyInv.separadores.diasRestantes, 1)} días)` : ''}`,
    ``,
    `💵 *Finanzas de la Semana*`,
    `• Cobrado: ${formatMoney(cfWeek.totalCobrado, settings)}`,
    `• Invertido: ${formatMoney(cfWeek.totalInvertido, settings)}`,
    `• Utilidad Neta: ${formatMoney(cfWeek.utilidadNetaReal, settings)}`,
    `• Cuentas por Cobrar (Global): ${formatMoney(cfWeek.totalPorCobrarGlobal, settings)}`,
    ``,
    `⚖️ *Costos y Equilibrio*`,
    `• Costo real contable: ${formatMoney(be.costoTotalContablePorCarton, settings)}/cartón`,
    `• Punto de equilibrio: ${formatNumber(be.peCartonesDia, 1)} cart./día (Prom. real: ${formatNumber(be.promedioRealCartonesDia, 1)} cart./día)`
  ].join('\n');
}

export function renderVentasView(container, state, uiState) {
  const { settings, sales, clients, orders = [] } = state;
  const inv = calculateInventory(state);
  const eq = getEquivalencias(settings);
  const { clientesConSaldo, totalPorCobrar, totalCobrado } = calculateClientBalances(clients, sales);
  const todayISO = getTodayISO();
  const pendingOrders = [...orders]
    .filter((o) => o.estado === 'Nuevo')
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  if (!uiState.saleSubTab) uiState.saleSubTab = 'despacho'; // 'despacho' | 'clientes'
  if (!uiState.saleFecha) uiState.saleFecha = todayISO;
  if (!uiState.saleTipo) uiState.saleTipo = 'Extra';
  if (!uiState.saleUnidad) uiState.saleUnidad = 'carton'; // 'carton' | 'caja'
  if (uiState.saleCantidad === undefined) uiState.saleCantidad = 1;
  if (!uiState.saleEstado) uiState.saleEstado = 'Pendiente';
  if (!uiState.salesFilter) uiState.salesFilter = 'Pendiente'; // 'Pendiente' | 'Pagado' | 'Todas'
  if (uiState.salesSearch === undefined) uiState.salesSearch = '';

  const configuredPrice = Number(settings?.precios?.[uiState.saleTipo]?.[uiState.saleUnidad]) || 0;
  if (!uiState.salePrecioEdited) {
    uiState.salePrecioManual = configuredPrice;
  }
  const defaultBcv = Number(settings?.tasaBCV) || 939.32;
  if (!uiState.saleTasaEdited) {
    uiState.saleTasaBCV = defaultBcv;
  }

  const stockTipoCartones = inv.byType[uiState.saleTipo]?.disponibleCartones || 0;
  const cantCartonesVenta = uiState.saleUnidad === 'caja'
    ? (Number(uiState.saleCantidad) || 0) * eq.cartonesPorCaja
    : (Number(uiState.saleCantidad) || 0);
  const stockRestanteCartones = Math.round((stockTipoCartones - cantCartonesVenta) * 100) / 100;
  const totalVentaCalc = (Number(uiState.saleCantidad) || 0) * (Number(uiState.salePrecioManual) || 0);
  const tasaActual = Number(uiState.saleTasaBCV) || defaultBcv;

  const pendingCount = sales.filter((s) => s.estado !== 'Pagado').length;

  const filteredSales = [...sales]
    .filter((s) => {
      if (uiState.salesFilter === 'Pendiente' && s.estado === 'Pagado') return false;
      if (uiState.salesFilter === 'Pagado' && s.estado !== 'Pagado') return false;
      if (uiState.salesSearch.trim()) {
        const q = uiState.salesSearch.trim().toLowerCase();
        return (s.clienteNombre || '').toLowerCase().includes(q) || (s.tipoHuevo || '').toLowerCase().includes(q);
      }
      return true;
    })
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

  container.innerHTML = `
    <div class="kpi-strip-2">
      <div class="kpi-mini kpi-amber">
        <span class="muted small">⏳ Por Cobrar (Me deben)</span>
        <strong>${formatMoney(totalPorCobrar, settings)}</strong>
        <small>${pendingCount} venta(s) pendiente(s)</small>
      </div>
      <div class="kpi-mini kpi-green">
        <span class="muted small">✅ Total Cobrado (Histórico)</span>
        <strong>${formatMoney(totalCobrado, settings)}</strong>
        <small>Stock: ${formatNumber(inv.totalDisponibleCartones, 1)} cart.</small>
      </div>
    </div>

    <div class="segmented-pills two-cols">
      <button type="button" class="seg-btn ${uiState.saleSubTab === 'despacho' ? 'active' : ''}" data-sale-subtab="despacho">
        <strong>🚚 Despachos y Cobros</strong>
      </button>
      <button type="button" class="seg-btn ${uiState.saleSubTab === 'clientes' ? 'active' : ''}" data-sale-subtab="clientes">
        <strong>👥 Clientes (${clientesConSaldo.length})</strong>
      </button>
    </div>

    ${uiState.saleSubTab === 'despacho' ? `
      ${pendingOrders.length > 0 ? `
        <section class="card" style="border:2px solid var(--amber, #d97706);">
          <div class="card-head">
            <div>
              <h2>🛍️ Pedidos Recibidos por Catálogo (${pendingOrders.length})</h2>
              <p class="muted">Enviados por tus clientes desde el enlace de pedidos</p>
            </div>
            <span class="badge badge-amber">${pendingOrders.length} nuevo(s)</span>
          </div>
          <div class="list-stack">
            ${pendingOrders.map((ord) => `
              <div class="order-card">
                <div class="client-top">
                  <div>
                    <strong class="client-name">${escapeHtml(ord.clienteNombre)}</strong>
                    ${ord.clienteTelefono ? `<div class="small muted">📱 ${escapeHtml(ord.clienteTelefono)}</div>` : ''}
                  </div>
                  <div class="text-right">
                    <span class="badge badge-amber">Nuevo pedido</span>
                    <div class="small muted mt-xs">${formatShortDateES(ord.fecha)}</div>
                  </div>
                </div>
                <div class="list-sub">
                  ${(ord.items || []).map((it) => `<strong>${it.cantidad} ${it.unidad}(s) Tipo ${escapeHtml(it.tipoHuevo)}</strong>`).join(' + ')}
                  · <strong>${formatMoney(ord.totalVenta, settings)}</strong>
                </div>
                ${ord.notas ? `<div class="list-note">📝 ${escapeHtml(ord.notas)}</div>` : ''}
                <div class="order-actions">
                  <button type="button" class="btn btn-primary btn-sm" data-dispatch-order="${escapeHtml(ord.id)}" data-dispatch-estado="Pendiente">✅ Despachar (Fiado)</button>
                  <button type="button" class="btn btn-pay btn-sm" data-dispatch-order="${escapeHtml(ord.id)}" data-dispatch-estado="Pagado">💰 Cobrado</button>
                  ${ord.clienteTelefono ? `<button type="button" class="btn btn-secondary btn-sm" data-wa-order="${escapeHtml(ord.id)}">📲 WA</button>` : ''}
                  <button type="button" class="btn btn-ghost-danger btn-sm" data-cancel-order="${escapeHtml(ord.id)}" title="Cancelar pedido">✕</button>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

      <section class="card form-card">
        <div class="card-head">
          <div>
            <h2>🚚 Nueva Venta / Despacho</h2>
            <p class="muted">Descuenta automáticamente del inventario disponible</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-send-catalog-wa">📲 Enviar Catálogo / Link</button>
        </div>

        <form id="form-venta">
          <div class="form-row-2">
            <div class="field">
              <span>Cliente</span>
              <div class="input-with-btn">
                <select id="sale-cliente" required>
                  <option value="">-- Selecciona un cliente --</option>
                  ${clientesConSaldo.filter((c) => !c.isAdHoc).map((c) => `
                    <option value="${escapeHtml(c.id)}" ${uiState.saleClienteId === c.id ? 'selected' : ''}>
                      ${escapeHtml(c.nombre)}${c.saldoPendiente > 0 ? ` (Debe ${formatMoney(c.saldoPendiente, settings)})` : ''}
                    </option>
                  `).join('')}
                  <option value="__general__" ${uiState.saleClienteId === '__general__' ? 'selected' : ''}>Venta Mostrador / Contado</option>
                </select>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-quick-client">+ Nuevo</button>
              </div>
            </div>
            <label class="field">
              <span>Fecha de despacho</span>
              <input type="date" id="sale-fecha" value="${escapeHtml(uiState.saleFecha)}" required />
            </label>
          </div>

          <div class="field">
            <span>Tipo de huevo (toca para elegir y ver stock)</span>
            <div class="segmented-pills four-cols">
              ${EGG_TYPES.map((t) => {
                const disp = inv.byType[t].disponibleCartones;
                return `
                  <button type="button" class="seg-btn ${uiState.saleTipo === t ? 'active' : ''}" data-sale-tipo="${t}">
                    <strong>${t}</strong>
                    <small class="${disp <= 0 ? 'text-red' : ''}">${formatNumber(disp, 1)} cart.</small>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <div class="form-row-3">
            <div class="field">
              <span>Unidad</span>
              <div class="segmented-pills two-cols">
                <button type="button" class="seg-btn ${uiState.saleUnidad === 'carton' ? 'active' : ''}" data-sale-unidad="carton">
                  <strong>Cartón</strong>
                </button>
                <button type="button" class="seg-btn ${uiState.saleUnidad === 'caja' ? 'active' : ''}" data-sale-unidad="caja">
                  <strong>Caja (${eq.cartonesPorCaja})</strong>
                </button>
              </div>
            </div>

            <div class="field">
              <span>Cantidad</span>
              <div class="stepper">
                <button type="button" class="step-btn" id="sale-qty-minus">−</button>
                <input type="number" id="sale-cantidad" min="0.5" step="0.5" inputmode="decimal" value="${uiState.saleCantidad}" required />
                <button type="button" class="step-btn" id="sale-qty-plus">+</button>
              </div>
            </div>

            <label class="field">
              <span>Precio unitario (USD)</span>
              <input type="number" id="sale-precio" min="0" step="any" inputmode="decimal" value="${uiState.salePrecioManual}" required />
            </label>
          </div>

          <label class="field">
            <span>Nota / Detalle (opcional)</span>
            <input type="text" id="sale-notas" placeholder="Ej: Entregado en tienda, pago móvil" value="${escapeHtml(uiState.saleNotas || '')}" />
          </label>

          <div class="stock-guard ${stockRestanteCartones < 0 ? 'guard-warn' : 'guard-ok'}" id="sale-stock-guard">
            <div>
              <span class="small">Stock Tipo ${uiState.saleTipo}: <strong>${formatCajasYCartones(stockTipoCartones, settings, true)}</strong></span>
              <br>
              <span class="small">Quedará después de vender: <strong id="guard-rem">${formatCajasYCartones(stockRestanteCartones, settings, true)} (${formatNumber(stockRestanteCartones, 1)} cart.)</strong></span>
              ${stockRestanteCartones < 0 ? `<div class="small text-red"><strong>⚠️ Aviso:</strong> supera el stock registrado en sistema.</div>` : ''}
            </div>
            <div class="text-right">
              <span class="small muted">Total Venta</span>
              <div class="total-big" id="sale-total-display">${formatMoney(totalVentaCalc, settings)}</div>
            </div>
          </div>

          <div class="field">
            <span>Estado de cobro inicial</span>
            <div class="segmented-pills two-cols">
              <button type="button" class="seg-btn ${uiState.saleEstado === 'Pendiente' ? 'active' : ''}" data-sale-estado="Pendiente">
                <strong>⏳ Pendiente</strong>
              </button>
              <button type="button" class="seg-btn ${uiState.saleEstado === 'Pagado' ? 'active' : ''}" data-sale-estado="Pagado">
                <strong>✅ Pagado</strong>
              </button>
            </div>
          </div>

          <button type="submit" class="btn btn-primary btn-lg btn-block">
            ${uiState.saleEstado === 'Pagado' ? '✅ Registrar Venta Cobrada y Descontar' : '⏳ Registrar Despacho Pendiente de Cobro'}
          </button>
        </form>
      </section>

      <section class="card">
        <div class="card-head">
          <h3>💰 Control de Ventas y Cobros</h3>
          ${getActivePagoMovil(settings) ? `
            <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-pagomovil-ventas">💳 Copiar Pago Móvil</button>
          ` : ''}
        </div>
        ${(() => {
          const pm = getActivePagoMovil(settings);
          if (!pm) return '';
          return `
            <div class="sync-info-box mb-sm">
              <div>
                <strong>💳 Cuenta Pago Móvil:</strong>
                ${pm.banco ? ` ${escapeHtml(pm.banco)}` : ''}
                ${pm.cedula ? ` · C.I. ${escapeHtml(pm.cedula)}` : ''}
                ${pm.telefono ? ` · 📱 ${escapeHtml(pm.telefono)}` : ''}
              </div>
            </div>
          `;
        })()}

        <div class="filter-bar">
          <div class="segmented-pills three-cols">
            <button type="button" class="seg-btn ${uiState.salesFilter === 'Pendiente' ? 'active' : ''}" data-sales-filter="Pendiente">
              <strong>Pendientes (${pendingCount})</strong>
            </button>
            <button type="button" class="seg-btn ${uiState.salesFilter === 'Pagado' ? 'active' : ''}" data-sales-filter="Pagado">
              <strong>Pagadas</strong>
            </button>
            <button type="button" class="seg-btn ${uiState.salesFilter === 'Todas' ? 'active' : ''}" data-sales-filter="Todas">
              <strong>Todas</strong>
            </button>
          </div>
          <input type="search" id="sales-search" placeholder="🔍 Buscar por cliente o tipo de huevo..." value="${escapeHtml(uiState.salesSearch)}" />
        </div>

        ${filteredSales.length === 0 ? `
          <p class="empty-state">No hay ventas en este filtro.</p>
        ` : `
          <div class="list-stack">
            ${filteredSales.slice(0, 40).map((s) => `
              <div class="list-item sale-item ${s.estado === 'Pagado' ? 'sale-paid' : 'sale-pending'}">
                <div class="list-item-main">
                  <div class="list-title">
                    <strong>${escapeHtml(s.clienteNombre || 'Cliente General')}</strong>
                    <span class="badge ${s.estado === 'Pagado' ? 'badge-green' : 'badge-amber'}">
                      ${s.estado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente'}
                    </span>
                  </div>
                  <div class="list-sub">
                    ${formatShortDateES(s.fecha)} · <strong>${s.cantidad} ${s.unidad}(s)</strong> Tipo ${s.tipoHuevo} (${formatNumber(s.totalCartones, 1)} cart.) · <strong>${formatMoney(s.totalVenta, settings)}</strong>
                  </div>
                  ${s.estado === 'Pagado' && s.fechaCobro ? `<div class="list-note text-green">Cobrado el ${formatShortDateES(s.fechaCobro)}</div>` : ''}
                  ${s.notas ? `<div class="list-note">📝 ${escapeHtml(s.notas)}</div>` : ''}
                </div>
                <div class="list-actions">
                  ${s.estado !== 'Pagado' ? `
                    <button type="button" class="btn btn-pay" data-pay-sale="${escapeHtml(s.id)}">
                      💰 Pagar
                    </button>
                  ` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-wa-sale="${escapeHtml(s.id)}" title="Enviar nota / cobro por WhatsApp">📲 WA</button>
                  <button type="button" class="btn btn-ghost-danger btn-sm" data-del-sale="${escapeHtml(s.id)}" title="Eliminar venta">🗑️</button>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </section>
    ` : `
      <section class="card">
        <div class="card-head">
          <div>
            <h2>👥 Directorio de Clientes</h2>
            <p class="muted">Historial de compras y saldo pendiente por persona</p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="btn-add-client-dir">+ Nuevo Cliente</button>
        </div>

        ${clientesConSaldo.length === 0 ? `
          <p class="empty-state">Aún no has agregado clientes. Toca "+ Nuevo Cliente" para registrar el primero.</p>
        ` : `
          <div class="list-stack">
            ${clientesConSaldo.map((c) => `
              <div class="client-card">
                <div class="client-top">
                  <div>
                    <strong class="client-name">${escapeHtml(c.nombre)}</strong>
                    ${c.telefono ? `<div class="small muted">📱 ${escapeHtml(c.telefono)}</div>` : ''}
                    ${c.notas ? `<div class="small muted">${escapeHtml(c.notas)}</div>` : ''}
                  </div>
                  <div class="text-right">
                    ${c.saldoPendiente > 0 ? `
                      <span class="badge badge-red">Debe ${formatMoney(c.saldoPendiente, settings)}</span>
                    ` : `
                      <span class="badge badge-green">Al día</span>
                    `}
                    <div class="small muted mt-xs">${c.comprasCount} compra(s) · Total ${formatMoney(c.totalComprado, settings)}</div>
                  </div>
                </div>
                <div class="client-actions">
                  ${c.telefono ? `
                    <a class="btn btn-secondary btn-sm" href="tel:${escapeHtml(c.telefono)}">📞 Llamar</a>
                  ` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-edit-client="${escapeHtml(c.id)}">✏️ Editar</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-wa-catalog-client="${escapeHtml(c.id)}">📲 Catálogo</button>
                  ${c.saldoPendiente > 0 ? `
                    <button type="button" class="btn btn-secondary btn-sm" data-wa-debtor="${escapeHtml(c.id)}">📲 Cobrar WA</button>
                  ` : (c.telefono ? `
                    <a class="btn btn-secondary btn-sm" target="_blank" rel="noopener" href="https://wa.me/${escapeHtml(normalizeWhatsAppPhone(c.telefono))}">💬 WhatsApp</a>
                  ` : '')}
                  <button type="button" class="btn btn-secondary btn-sm" data-client-history="${escapeHtml(c.id)}">📋 Ver Historial</button>
                  ${!c.isAdHoc ? `<button type="button" class="btn btn-ghost-danger btn-sm" data-del-client="${escapeHtml(c.id)}">🗑️</button>` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </section>
    `}
  `;

  // Sub-tab switch
  container.querySelectorAll('[data-sale-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.saleSubTab = btn.dataset.saleSubtab;
      renderVentasView(container, store.getSnapshot(), uiState);
    });
  });

  // Quick create / edit client modal
  const openClientModal = (existingClient = null) => {
    const isEdit = Boolean(existingClient);
    openModal(isEdit ? 'Editar Cliente' : 'Nuevo Cliente', `
      <form id="modal-client-form" class="modal-form">
        <label class="field">
          <span>Nombre completo o negocio *</span>
          <input type="text" id="mc-nombre" value="${escapeHtml(existingClient?.nombre || '')}" placeholder="Ej: Tienda Don Carlos" required />
        </label>
        <label class="field">
          <span>Teléfono / WhatsApp</span>
          <input type="tel" id="mc-tel" value="${escapeHtml(existingClient?.telefono || '')}" placeholder="Ej: 04141234567" />
        </label>
        <label class="field">
          <span>Dirección o nota (opcional)</span>
          <input type="text" id="mc-notas" value="${escapeHtml(existingClient?.notas || '')}" placeholder="Ej: Entrega los martes y viernes" />
        </label>
        <button type="submit" class="btn btn-primary btn-lg btn-block">💾 ${isEdit ? 'Guardar Cambios' : 'Guardar Cliente'}</button>
      </form>
    `, (sheet) => {
      sheet.querySelector('#mc-nombre')?.focus();
      sheet.querySelector('#modal-client-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nombre = sheet.querySelector('#mc-nombre').value.trim();
        if (!nombre) return;
        const telefono = sheet.querySelector('#mc-tel').value.trim();
        const excludeId = existingClient && !existingClient.isAdHoc ? existingClient.id : null;
        const dup = store.findExistingClient({ nombre, telefono, excludeId });
        if (dup) {
          showToast(
            `El cliente "${dup.client.nombre}" ya está registrado (${dup.matchedBy === 'telefono' ? 'mismo teléfono' : 'mismo nombre'}). Edita su ficha existente.`,
            'warning'
          );
          return;
        }
        const payload = {
          nombre,
          telefono,
          notas: sheet.querySelector('#mc-notas').value.trim()
        };
        if (excludeId) {
          payload.id = existingClient.id;
          payload.createdAt = existingClient.createdAt;
        }
        try {
          const saved = await store.addOrUpdateClient(payload);
          uiState.saleClienteId = saved.id;
          closeModal();
          showToast(isEdit ? `Cliente actualizado: ${nombre}` : `Cliente agregado: ${nombre}`);
        } catch (err) {
          showToast(err.message || 'No se pudo guardar el cliente', 'warning');
        }
      });
    });
  };

  container.querySelector('#btn-quick-client')?.addEventListener('click', () => openClientModal(null));
  container.querySelector('#btn-add-client-dir')?.addEventListener('click', () => openClientModal(null));

  container.querySelectorAll('[data-edit-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = clientesConSaldo.find((c) => c.id === btn.dataset.editClient);
      if (target) openClientModal(target);
    });
  });

  const openSendCatalogModal = (preClient = null) => {
    const snap = store.getSnapshot();
    const initNombre = preClient?.nombre && preClient.nombre !== 'Cliente General' ? preClient.nombre : '';
    const initTel = preClient?.telefono || '';
    const initialMsg = buildCatalogWhatsAppMessage(snap, initNombre ? { nombre: initNombre, telefono: initTel } : null);
    openModal('Enviar Catálogo e Inventario por WhatsApp', `
      <div class="list-stack">
        <p class="muted small">El enlace del catálogo exige al cliente colocar su <strong>nombre y teléfono obligatorio</strong> antes de enviar su pedido a la app.</p>
        <div class="form-row-2">
          <label class="field">
            <span>Nombre del cliente *</span>
            <input type="text" id="cat-cli-nombre" value="${escapeHtml(initNombre)}" placeholder="Ej: Tienda Don Carlos" />
          </label>
          <label class="field">
            <span>WhatsApp del cliente *</span>
            <input type="tel" id="cat-cli-tel" value="${escapeHtml(initTel)}" placeholder="Ej: 04141234567" />
          </label>
        </div>
        <textarea id="cat-msg-preview" rows="9" readonly style="width:100%;font-family:inherit;font-size:0.86rem;padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt, #f8fafc);color:var(--text);">${escapeHtml(initialMsg)}</textarea>
        <div class="form-row-2">
          <button type="button" class="btn btn-secondary btn-block" id="btn-copy-cat-msg">📋 Copiar Mensaje</button>
          <button type="button" class="btn btn-primary btn-block" id="btn-open-cat-wa">📲 Enviar WhatsApp</button>
        </div>
      </div>
    `, (sheet) => {
      const nomEl = sheet.querySelector('#cat-cli-nombre');
      const telEl = sheet.querySelector('#cat-cli-tel');
      const msgEl = sheet.querySelector('#cat-msg-preview');
      const buildCurrentMsg = () => {
        const nom = (nomEl?.value || '').trim();
        const tel = (telEl?.value || '').trim();
        return buildCatalogWhatsAppMessage(store.getSnapshot(), nom || tel ? { nombre: nom, telefono: tel } : null);
      };
      const refreshMsg = () => {
        if (msgEl) msgEl.value = buildCurrentMsg();
      };
      nomEl?.addEventListener('input', refreshMsg);
      telEl?.addEventListener('input', refreshMsg);

      sheet.querySelector('#btn-copy-cat-msg')?.addEventListener('click', async () => {
        const text = buildCurrentMsg();
        try {
          await navigator.clipboard.writeText(text);
          showToast('Catálogo y enlace copiados');
        } catch {
          showToast('Copia el texto manualmente', 'warning');
        }
      });
      sheet.querySelector('#btn-open-cat-wa')?.addEventListener('click', async () => {
        const nom = (nomEl?.value || '').trim();
        const tel = (telEl?.value || '').trim();
        if (nom.length < 2 || tel.replace(/\D/g, '').length < 7) {
          showToast('Ingresa el nombre y WhatsApp del cliente para enviárselo (o usa "Copiar Mensaje" para difusión).', 'warning');
          if (nom.length < 2) nomEl?.focus();
          else telEl?.focus();
          return;
        }
        await store.addOrUpdateClient({
          nombre: nom,
          telefono: tel,
          notas: 'Catálogo enviado por WhatsApp',
          _allowMergeExisting: true
        });
        openWhatsAppMessage(tel, buildCurrentMsg());
      });
    });
  };

  container.querySelector('#btn-send-catalog-wa')?.addEventListener('click', () => {
    const selId = container.querySelector('#sale-cliente')?.value || '';
    const selClient = clientesConSaldo.find((c) => c.id === selId) || null;
    openSendCatalogModal(selClient);
  });

  container.querySelectorAll('[data-wa-catalog-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const client = clientesConSaldo.find((c) => c.id === btn.dataset.waCatalogClient);
      if (!client) return;
      if (!normalizeWhatsAppPhone(client.telefono)) {
        showToast(`Agrega el WhatsApp de ${client.nombre} para enviarle el catálogo.`, 'warning');
        openSendCatalogModal(client);
        return;
      }
      const msg = buildCatalogWhatsAppMessage(store.getSnapshot(), client);
      openWhatsAppMessage(client.telefono, msg);
    });
  });

  container.querySelectorAll('[data-dispatch-order]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const snap = store.getSnapshot();
      const ord = (snap.orders || []).find((o) => o.id === btn.dataset.dispatchOrder);
      if (!ord) return;
      const estado = btn.dataset.dispatchEstado === 'Pagado' ? 'Pagado' : 'Pendiente';
      const tasaSold = Number(snap.settings?.tasaBCV) || Number(ord.tasaBCV) || 0;

      // Buscar o guardar cliente sin duplicar
      let matchedClient = ord.clienteId
        ? (snap.clients || []).find((c) => c.id === ord.clienteId)
        : null;
      if (!matchedClient && ord.clienteNombre) {
        matchedClient = await store.addOrUpdateClient({
          nombre: ord.clienteNombre,
          telefono: ord.clienteTelefono || '',
          notas: 'Registrado desde Portal Pedidos',
          _allowMergeExisting: true
        });
      } else if (matchedClient && !String(matchedClient.telefono || '').trim() && ord.clienteTelefono) {
        matchedClient = await store.addOrUpdateClient({
          ...matchedClient,
          telefono: ord.clienteTelefono
        });
      }

      const fechaDisp = getTodayISO();
      for (const it of (ord.items || [])) {
        const totCart = Number(it.totalCartones) || 0;
        const totHuevos = Math.round(totCart * eq.huevosPorCarton);
        const totVenta = Math.round((Number(it.subtotal) || (Number(it.cantidad) * Number(it.precioUnitario))) * 100) / 100;
        await store.addSale({
          fecha: fechaDisp,
          clienteId: matchedClient?.id || null,
          clienteNombre: matchedClient?.nombre || ord.clienteNombre,
          tipoHuevo: it.tipoHuevo,
          unidad: it.unidad,
          cantidad: Number(it.cantidad) || 0,
          totalCartones: totCart,
          totalHuevos: totHuevos,
          precioUnitario: Number(it.precioUnitario) || 0,
          totalVenta: totVenta,
          tasaBCV: tasaSold,
          totalBs: tasaSold > 0 ? Math.round(totVenta * tasaSold * 100) / 100 : 0,
          estado,
          fechaCobro: estado === 'Pagado' ? fechaDisp : null,
          notas: ord.notas ? `Pedido web: ${ord.notas}` : 'Pedido desde catálogo web'
        });
      }

      await store.markOrderDispatched(ord.id, estado);
      showToast(`Pedido de ${ord.clienteNombre} despachado (${estado}) y descontado del stock`);
    });
  });

  container.querySelectorAll('[data-wa-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const ord = (snap.orders || []).find((o) => o.id === btn.dataset.waOrder);
      if (!ord) return;
      const itemsTxt = (ord.items || []).map((it) => `${it.cantidad} ${it.unidad}(s) Tipo ${it.tipoHuevo}`).join(', ');
      const msg = [
        `🥚 *${snap.settings?.nombreGranja || 'Granja Avícola La Costa'}*`,
        `Hola ${ord.clienteNombre}, recibimos tu pedido (${itemsTxt} · ${formatMoney(ord.totalVenta, snap.settings)}).`,
        `Te confirmamos en breve para coordinar la entrega. ¡Gracias!`
      ].join('\n');
      openWhatsAppMessage(ord.clienteTelefono || '', msg);
    });
  });

  container.querySelectorAll('[data-cancel-order]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Cancelar este pedido recibido?')) {
        await store.cancelOrder(btn.dataset.cancelOrder);
        showToast('Pedido cancelado');
      }
    });
  });

  // Despacho form bindings
  container.querySelector('#sale-cliente')?.addEventListener('change', (e) => {
    uiState.saleClienteId = e.target.value;
  });
  container.querySelector('#sale-fecha')?.addEventListener('change', (e) => {
    uiState.saleFecha = e.target.value;
  });
  container.querySelector('#sale-notas')?.addEventListener('input', (e) => {
    uiState.saleNotas = e.target.value;
  });

  container.querySelectorAll('[data-sale-tipo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.saleTipo = btn.dataset.saleTipo;
      uiState.salePrecioEdited = false;
      uiState.salePrecioManual = Number(settings?.precios?.[uiState.saleTipo]?.[uiState.saleUnidad]) || 0;
      renderVentasView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelectorAll('[data-sale-unidad]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.saleUnidad = btn.dataset.saleUnidad;
      uiState.salePrecioEdited = false;
      uiState.salePrecioManual = Number(settings?.precios?.[uiState.saleTipo]?.[uiState.saleUnidad]) || 0;
      renderVentasView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelectorAll('[data-sale-estado]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.saleEstado = btn.dataset.saleEstado;
      renderVentasView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelector('#btn-copy-pagomovil-ventas')?.addEventListener('click', async () => {
    const text = formatPagoMovilCopyText(store.getSnapshot().settings);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Datos de Pago Móvil copiados');
    } catch {
      showToast(text, 'info');
    }
  });

  const updateSaleLiveUI = () => {
    const qty = Number(uiState.saleCantidad) || 0;
    const price = Number(uiState.salePrecioManual) || 0;
    const totalUsd = qty * price;
    const totalEl = container.querySelector('#sale-total-display');
    if (totalEl) totalEl.textContent = formatMoney(totalUsd, settings);
    const cartSold = uiState.saleUnidad === 'caja' ? qty * eq.cartonesPorCaja : qty;
    const rem = Math.round((stockTipoCartones - cartSold) * 100) / 100;
    const remEl = container.querySelector('#guard-rem');
    if (remEl) remEl.textContent = `${formatCajasYCartones(rem, settings, true)} (${formatNumber(rem, 1)} cart.)`;
    const guardBox = container.querySelector('#sale-stock-guard');
    if (guardBox) {
      guardBox.classList.toggle('guard-warn', rem < 0);
      guardBox.classList.toggle('guard-ok', rem >= 0);
    }
  };

  container.querySelector('#sale-qty-minus')?.addEventListener('click', () => {
    uiState.saleCantidad = Math.max(0.5, (Number(uiState.saleCantidad) || 1) - 1);
    const inp = container.querySelector('#sale-cantidad');
    if (inp) inp.value = uiState.saleCantidad;
    updateSaleLiveUI();
  });

  container.querySelector('#sale-qty-plus')?.addEventListener('click', () => {
    uiState.saleCantidad = (Number(uiState.saleCantidad) || 0) + 1;
    const inp = container.querySelector('#sale-cantidad');
    if (inp) inp.value = uiState.saleCantidad;
    updateSaleLiveUI();
  });

  container.querySelector('#sale-cantidad')?.addEventListener('input', (e) => {
    uiState.saleCantidad = Math.max(0, Number(e.target.value) || 0);
    updateSaleLiveUI();
  });

  container.querySelector('#sale-precio')?.addEventListener('input', (e) => {
    uiState.salePrecioEdited = true;
    uiState.salePrecioManual = Math.max(0, Number(e.target.value) || 0);
    updateSaleLiveUI();
  });

  container.querySelector('#sale-tasa-bcv')?.addEventListener('input', (e) => {
    uiState.saleTasaEdited = true;
    uiState.saleTasaBCV = Math.max(0, Number(e.target.value) || 0);
    updateSaleLiveUI();
  });

  container.querySelector('#btn-sale-refresh-bcv')?.addEventListener('click', async () => {
    const res = await store.refreshBcvRate({ force: true, silent: false });
    if (res.ok) {
      uiState.saleTasaEdited = false;
      uiState.saleTasaBCV = res.rate;
      const inp = container.querySelector('#sale-tasa-bcv');
      if (inp) inp.value = res.rate;
      updateSaleLiveUI();
      showToast(`Tasa BCV actualizada: Bs. ${res.rate.toFixed(2)}`);
    } else {
      showToast(res.error || 'No se pudo consultar la tasa BCV', 'warning');
    }
  });

  container.querySelector('#form-venta')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const clienteId = container.querySelector('#sale-cliente').value;
    if (!clienteId) {
      showToast('Selecciona un cliente o "Venta Mostrador".', 'error');
      return;
    }
    const qty = Number(uiState.saleCantidad) || 0;
    const price = Number(uiState.salePrecioManual) || 0;
    const tasaSold = Number(uiState.saleTasaBCV) || defaultBcv;
    if (qty <= 0) {
      showToast('La cantidad debe ser mayor a 0.', 'error');
      return;
    }

    const clientObj = clientesConSaldo.find((c) => c.id === clienteId);
    const clienteNombre = clienteId === '__general__' ? 'Venta Mostrador' : (clientObj?.nombre || 'Cliente');
    const totalCartones = uiState.saleUnidad === 'caja' ? qty * eq.cartonesPorCaja : qty;
    const totalHuevos = Math.round(totalCartones * eq.huevosPorCarton);
    const totalVenta = Math.round(qty * price * 100) / 100;
    const totalBs = Math.round(totalVenta * tasaSold * 100) / 100;
    const fecha = container.querySelector('#sale-fecha').value || todayISO;

    await store.addSale({
      fecha,
      clienteId,
      clienteNombre,
      tipoHuevo: uiState.saleTipo,
      unidad: uiState.saleUnidad,
      cantidad: qty,
      totalCartones,
      totalHuevos,
      precioUnitario: price,
      totalVenta,
      tasaBCV: tasaSold,
      totalBs,
      estado: uiState.saleEstado,
      fechaCobro: uiState.saleEstado === 'Pagado' ? fecha : null,
      notas: (uiState.saleNotas || '').trim()
    });

    uiState.saleCantidad = 1;
    uiState.saleNotas = '';
    uiState.salePrecioEdited = false;
    uiState.saleTasaEdited = false;
    showToast(`Venta registrada (-${formatNumber(totalCartones, 1)} cart. de stock ${uiState.saleTipo})`);
  });

  // Sales list filters & actions
  container.querySelectorAll('[data-sales-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.salesFilter = btn.dataset.salesFilter;
      renderVentasView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelector('#sales-search')?.addEventListener('input', (e) => {
    uiState.salesSearch = e.target.value;
    renderVentasView(container, store.getSnapshot(), uiState);
    const input = container.querySelector('#sales-search');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });

  container.querySelectorAll('[data-pay-sale]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await store.markSalePaid(btn.dataset.paySale, getTodayISO());
      showToast('¡Cobro registrado! Sumado a ingresos reales.');
    });
  });

  container.querySelectorAll('[data-wa-sale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const s = snap.sales.find((x) => x.id === btn.dataset.waSale);
      if (!s) return;
      const matchedClient = clientesConSaldo.find((c) => c.id === s.clienteId || c.nombre === s.clienteNombre);
      const msg = buildSaleWhatsAppMessage(s, snap.settings);
      openWhatsAppMessage(matchedClient?.telefono || '', msg);
    });
  });

  container.querySelectorAll('[data-wa-debtor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const debtor = clientesConSaldo.find((c) => c.id === btn.dataset.waDebtor);
      if (!debtor) return;
      openWhatsAppMessage(debtor.telefono || '', buildDebtorWhatsAppMessage(debtor, store.getSnapshot().settings));
    });
  });

  container.querySelectorAll('[data-del-sale]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Eliminar esta venta? Los huevos volverán al stock disponible.')) {
        await store.deleteSale(btn.dataset.delSale);
        showToast('Venta eliminada');
      }
    });
  });

  // Client directory actions
  container.querySelectorAll('[data-client-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.dataset.clientHistory;
      const c = clientesConSaldo.find((x) => x.id === cid);
      if (!c) return;
      openModal(`Historial: ${c.nombre}`, `
        <div class="kpi-strip-2 mb-sm">
          <div class="kpi-mini">
            <span class="small muted">Total Comprado</span>
            <strong>${formatMoney(c.totalComprado, settings)}</strong>
          </div>
          <div class="kpi-mini ${c.saldoPendiente > 0 ? 'kpi-amber' : 'kpi-green'}">
            <span class="small muted">Saldo Pendiente</span>
            <strong>${formatMoney(c.saldoPendiente, settings)}</strong>
          </div>
        </div>
        ${c.ventas.length === 0 ? '<p class="empty-state">Este cliente aún no tiene compras.</p>' : `
          <div class="list-stack">
            ${c.ventas.map((v) => `
              <div class="list-item">
                <div class="list-item-main">
                  <div class="list-title">
                    <strong>${formatShortDateES(v.fecha)}</strong> · ${v.cantidad} ${v.unidad}(s) ${v.tipoHuevo}
                    <span class="badge ${v.estado === 'Pagado' ? 'badge-green' : 'badge-amber'}">${v.estado}</span>
                  </div>
                  <div class="list-sub">Total: <strong>${formatMoney(v.totalVenta, settings)}</strong>${v.fechaCobro ? ` · Cobrado ${formatShortDateES(v.fechaCobro)}` : ''}</div>
                </div>
                ${v.estado !== 'Pagado' ? `<button type="button" class="btn btn-pay btn-sm" data-modal-pay="${escapeHtml(v.id)}">💰 Pagar</button>` : ''}
              </div>
            `).join('')}
          </div>
        `}
      `, (sheet) => {
        sheet.querySelectorAll('[data-modal-pay]').forEach((pbtn) => {
          pbtn.addEventListener('click', async () => {
            await store.markSalePaid(pbtn.dataset.modalPay, getTodayISO());
            closeModal();
            showToast('¡Cobro registrado!');
          });
        });
      });
    });
  });

  container.querySelectorAll('[data-del-client]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Eliminar este cliente del directorio? Sus ventas pasadas se conservarán en el historial.')) {
        await store.deleteClient(btn.dataset.delClient);
        showToast('Cliente eliminado');
      }
    });
  });
}

export function renderFinanzasView(container, state, uiState) {
  const { settings } = state;
  const ec = settings.estructuraCostos || {};
  const todayISO = getTodayISO();

  if (!uiState.finPeriodType) uiState.finPeriodType = 'mes'; // 'semana' | 'quincena' | 'mes' | 'todo'
  if (!uiState.finAnchorDate) uiState.finAnchorDate = todayISO;

  const cf = calculateCashFlow(state, uiState.finPeriodType, uiState.finAnchorDate);
  const be = calculateBreakEven(state);

  const maxBar = Math.max(be.peCartonesDia, be.promedioRealCartonesDia, be.hoyCartones, 1);
  const pctReal = Math.min(100, (be.promedioRealCartonesDia / maxBar) * 100);
  const pctPE = Math.min(100, (be.peCartonesDia / maxBar) * 100);
  const pctPEOp = Math.min(100, (be.peOperativoCartonesDia / maxBar) * 100);

  container.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>💼 Flujo de Caja y Rentabilidad Real</h2>
          <p class="muted">${escapeHtml(cf.period.label)}</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-weekly-exec-report">📋 Resumen Semanal</button>
      </div>

      <div class="segmented-pills four-cols">
        <button type="button" class="seg-btn ${uiState.finPeriodType === 'semana' ? 'active' : ''}" data-period-type="semana">
          <strong>Semana</strong>
        </button>
        <button type="button" class="seg-btn ${uiState.finPeriodType === 'quincena' ? 'active' : ''}" data-period-type="quincena">
          <strong>Quincena</strong>
        </button>
        <button type="button" class="seg-btn ${uiState.finPeriodType === 'mes' ? 'active' : ''}" data-period-type="mes">
          <strong>Mes</strong>
        </button>
        <button type="button" class="seg-btn ${uiState.finPeriodType === 'todo' ? 'active' : ''}" data-period-type="todo">
          <strong>Todo</strong>
        </button>
      </div>

      ${uiState.finPeriodType !== 'todo' ? `
        <div class="period-nav mt-sm">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-period-prev">← Anterior</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-period-today">Hoy</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-period-next">Siguiente →</button>
        </div>
      ` : ''}

      <div class="finance-kpi-grid mt-sm">
        <div class="fin-card fin-green">
          <span class="fin-label">💵 Cuánto he cobrado</span>
          <strong class="fin-value">${formatMoney(cf.totalCobrado, settings)}</strong>
          <small>${settings.tasaBCV ? `${formatBs(cf.totalCobrado, settings.tasaBCV)} · ` : ''}${cf.ventasCobradasCount} cobro(s) en período</small>
          ${uiState.finPeriodType !== 'todo' && cf.totalCobradoHistorico > cf.totalCobrado ? `
            <small class="muted">Acumulado histórico: <strong>${formatMoney(cf.totalCobradoHistorico, settings)}</strong></small>
          ` : ''}
        </div>

        <div class="fin-card fin-amber">
          <span class="fin-label">⏳ Cuánto me deben (Total)</span>
          <strong class="fin-value">${formatMoney(cf.totalPorCobrarGlobal, settings)}</strong>
          <small>${settings.tasaBCV ? `${formatBs(cf.totalPorCobrarGlobal, settings.tasaBCV)} · ` : ''}${cf.deudores.length} deudor(es)</small>
        </div>

        <div class="fin-card fin-red">
          <span class="fin-label">📉 Cuánto he invertido</span>
          <strong class="fin-value">${formatMoney(cf.totalInvertido, settings)}</strong>
          <small>
            Alim: ${formatMoney(cf.inversionPorCategoria.Alimento, settings)} ·
            Sep: ${formatMoney(cf.inversionPorCategoria.Separadores, settings)} ·
            M.O.: ${formatMoney(cf.inversionPorCategoria['Mano de obra'], settings)} ·
            Otros: ${formatMoney(cf.inversionPorCategoria.Otros, settings)}
          </small>
          ${uiState.finPeriodType !== 'todo' && cf.totalInvertidoHistorico > cf.totalInvertido ? `
            <small class="muted">
              Histórico total: <strong>${formatMoney(cf.totalInvertidoHistorico, settings)}</strong>
              (M.O.: ${formatMoney(cf.inversionHistoricaPorCategoria['Mano de obra'], settings)} · Otros: ${formatMoney(cf.inversionHistoricaPorCategoria.Otros, settings)})
            </small>
          ` : ''}
        </div>

        <div class="fin-card ${cf.utilidadNetaReal >= 0 ? 'fin-net-pos' : 'fin-net-neg'}">
          <span class="fin-label">📈 Utilidad Neta Real</span>
          <strong class="fin-value">${formatMoney(cf.utilidadNetaReal, settings)}</strong>
          <small>${settings.tasaBCV ? `${formatBs(cf.utilidadNetaReal, settings.tasaBCV)} · ` : ''}Cobrado − Invertido (${cf.margenNeto.toFixed(1)}% margen)</small>
        </div>
      </div>
    </section>

    ${cf.deudores.length > 0 ? `
      <section class="card">
        <div class="card-head">
          <h3>🧾 Lista de Deudores Activos</h3>
          <span class="badge badge-amber">${formatMoney(cf.totalPorCobrarGlobal, settings)}</span>
        </div>
        <div class="list-stack">
          ${cf.deudores.map((d) => `
            <div class="list-item">
              <div class="list-item-main">
                <div class="list-title">
                  <strong>${escapeHtml(d.nombre)}</strong>
                  <span class="text-red"><strong>${formatMoney(d.saldoPendiente, settings)}</strong></span>
                </div>
                <div class="list-sub">${d.pendientesCount} factura(s) pendiente(s)${d.telefono ? ` · 📱 ${escapeHtml(d.telefono)}` : ''}</div>
              </div>
              <div class="inline-mini-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-wa-fin-debtor="${escapeHtml(d.id)}" title="Enviar estado de cuenta por WhatsApp">📲 WA</button>
                <button type="button" class="btn btn-pay btn-sm" data-pay-debtor="${escapeHtml(d.id)}">💰 Cobrar 1ra</button>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}

    <section class="card">
      <div class="card-head">
        <h3>📋 Movimientos del Período</h3>
      </div>
      ${cf.movimientos.length === 0 ? `
        <p class="empty-state">No hay cobros ni gastos registrados en este período.</p>
      ` : `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Tipo / Categoría</th>
                <th>Detalle</th>
                <th class="text-right">Monto</th>
              </tr>
            </thead>
            <tbody>
              ${cf.movimientos.map((m) => `
                <tr>
                  <td>${formatShortDateES(m.fecha)}</td>
                  <td><span class="badge ${m.tipo === 'Ingreso' ? 'badge-green' : 'badge-neutral'}">${escapeHtml(m.categoria)}</span></td>
                  <td class="small">${escapeHtml(m.detalle)}</td>
                  <td class="text-right ${m.monto >= 0 ? 'text-green' : 'text-red'}"><strong>${formatMoney(m.monto, settings)}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>⚖️ Punto de Equilibrio vs Producción Real</h3>
          <p class="muted small">Precio promedio ponderado: ${formatMoney(be.precioPromedioCarton, settings)}/cartón (según ${be.mixSource})</p>
        </div>
      </div>

      <div class="breakeven-hero ${be.diferenciaVsEquilibrio >= 0 ? 'be-ok' : 'be-warn'}">
        <div>
          <span class="small muted">Mínimo diario necesario (Contable completo)</span>
          <div class="be-big">${formatNumber(be.peCartonesDia, 1)} cartones / día</div>
          <div class="small">Equivale a <strong>${formatNumber(be.peCajasDia, 2)} cajas/día</strong> (${formatNumber(be.peCajasSemana, 1)} cajas/semana)</div>
        </div>
        <div class="text-right">
          <span class="small muted">Producción promedio real (${be.diasAnalizados} días)</span>
          <div class="be-big">${formatNumber(be.promedioRealCartonesDia, 1)} cartones / día</div>
          <div class="small ${be.diferenciaVsEquilibrio >= 0 ? 'text-green' : 'text-red'}">
            <strong>${be.diferenciaVsEquilibrio >= 0 ? '✅ +' : '⚠️ '}${formatNumber(be.diferenciaVsEquilibrio, 1)} cart./día</strong> vs equilibrio
          </div>
        </div>
      </div>

      <div class="be-chart">
        <div class="be-bar-row">
          <div class="be-bar-label">
            <span>🥚 Producción Real Promedio</span>
            <strong>${formatNumber(be.promedioRealCartonesDia, 1)} cart./día (${formatNumber(be.promedioRealCajasDia, 2)} cajas)</strong>
          </div>
          <div class="be-track"><div class="be-fill be-fill-real" style="width:${pctReal}%"></div></div>
        </div>
        <div class="be-bar-row">
          <div class="be-bar-label">
            <span>⚖️ Equilibrio Contable (c/ Depreciación + Lote)</span>
            <strong>${formatNumber(be.peCartonesDia, 1)} cart./día (${formatNumber(be.peCajasDia, 2)} cajas)</strong>
          </div>
          <div class="be-track"><div class="be-fill be-fill-pe" style="width:${pctPE}%"></div></div>
        </div>
        <div class="be-bar-row">
          <div class="be-bar-label">
            <span>💵 Equilibrio Operativo (Solo Caja)</span>
            <strong>${formatNumber(be.peOperativoCartonesDia, 1)} cart./día (${formatNumber(be.peOperativoCajasDia, 2)} cajas)</strong>
          </div>
          <div class="be-track"><div class="be-fill be-fill-op" style="width:${pctPEOp}%"></div></div>
        </div>
      </div>

      <div class="cost-breakdown-grid mt-sm">
        <div class="cost-pill">
          <span>Alimento diario ${be.usaPromedioRealAlimento ? `(prom. ${be.alimentoComprasCount} comp.)` : '(base)'}</span>
          <strong>${formatMoney(be.alimentoDiario, settings)}</strong>
        </div>
        <div class="cost-pill">
          <span>Separador / cartón ${be.usaPromedioRealSeparador ? `(prom. ${be.separadorComprasCount} comp.)` : '(base)'}</span>
          <strong>${formatMoney(be.costoSeparadorPorCarton, settings)}</strong>
        </div>
        <div class="cost-pill">
          <span>Mano de obra/día ${be.usaManoObraReal ? `(real: ${formatMoney(be.manoObra30d, settings)} en ${be.manoObraDiasCubiertos}d)` : '(tarifa fija)'}</span>
          <strong>${formatMoney(be.manoObraDiaria, settings)}</strong>
        </div>
        <div class="cost-pill"><span>Deprec. + Amort./día</span><strong>${formatMoney(be.depreciacionDiaria + be.amortizacionLoteDiaria, settings)}</strong></div>
      </div>

      <div class="live-summary-bar mt-sm">
        <div>
          <span class="muted small">Costo real de 1 cartón (${escapeHtml(be.baseCostoSource)}: ${formatNumber(be.baseCartonesDiaCosto, 1)} cart./día)</span>
          <strong>
            Operativo: ${formatMoney(be.costoOperativoPorCarton, settings)} · Contable: ${formatMoney(be.costoTotalContablePorCarton, settings)}
          </strong>
          <small class="muted">
            Equilibrio 0% ganancia: ${formatMoney(be.precioSugeridoEquilibrio, settings)}/cart. (${formatMoney(be.precioSugeridoEquilibrioCaja, settings)}/caja)
          </small>
        </div>
        <div class="text-right">
          <span class="muted small">Precio sugerido (+20% / +30%)</span>
          <strong class="text-green">${formatMoney(be.precioSugeridoMargen20, settings)} – ${formatMoney(be.precioSugeridoMargen30, settings)}</strong>
          <small class="muted">Caja: ${formatMoney(be.precioSugeridoMargen20Caja, settings)} – ${formatMoney(be.precioSugeridoMargen30Caja, settings)}</small>
        </div>
      </div>

      <div class="cost-breakdown-grid mt-sm">
        ${be.margenesPorTipo.map((m) => `
          <div class="cost-pill">
            <span>Margen Tipo ${m.tipo} (${formatMoney(m.precioCarton, settings)})</span>
            <strong class="${m.estado === 'perdida' ? 'text-red' : m.estado === 'bajo' ? 'text-amber' : 'text-green'}">
              ${m.diferencia >= 0 ? '+' : ''}${formatMoney(m.diferencia, settings)} (${formatNumber(m.margenPct, 0)}%)
            </strong>
          </div>
        `).join('')}
      </div>

      <hr class="divider" />

      <form id="form-estructura-costos" novalidate>
        <h4>⚙️ Configurar Estructura de Costos y Depreciación</h4>
        <div class="sync-info-box mt-xs mb-sm">
          <div>
            <strong>Mano de obra en Insumos (30d):</strong> ${formatMoney(be.manoObra30d, settings)} (${be.manoObraCount30d} reg.) ·
            <strong>Otros gastos (30d):</strong> ${formatMoney(be.otros30d, settings)} (${be.otrosCount30d} reg.) ·
            <strong>Fija config.:</strong> ${formatMoney(be.manoObraConfig, settings)}/mes
          </div>
          ${be.usaPromedioRealAlimento || be.usaPromedioRealSeparador ? `
            <div class="small muted">
              ℹ️ Alimento y/o Separadores promedian automáticamente tus compras reales registradas en Insumos.
            </div>
          ` : ''}
        </div>

        <label class="field">
          <span>Origen de Mano de Obra y Otros Gastos en Equilibrio</span>
          <select id="ec-mo-modo">
            <option value="auto" ${(ec.manoObraModo || 'auto') === 'auto' ? 'selected' : ''}>
              🔄 Automática desde Insumos si hay registros (M.O.: ${formatMoney(be.manoObra30d, settings)} · Otros: ${formatMoney(be.otros30d, settings)})
            </option>
            <option value="fijo" ${ec.manoObraModo === 'fijo' ? 'selected' : ''}>
              📌 Usar solo tarifas fijas manuales de abajo (${formatMoney(ec.manoObraMensual ?? 0, settings)}/mes)
            </option>
          </select>
        </label>

        <div class="form-row-3 mt-xs">
          <label class="field">
            <span>Sacos alimento / semana</span>
            <input type="number" step="any" min="0" inputmode="decimal" id="ec-sacos" value="${ec.sacosPorSemana ?? 3.5}" />
          </label>
          <label class="field">
            <span>Precio por saco</span>
            <input type="number" step="any" min="0" inputmode="decimal" id="ec-precio-saco" value="${ec.precioSaco ?? 0}" />
          </label>
          <label class="field">
            <span>Separador / cartón (Var.)</span>
            <input type="number" step="any" min="0" inputmode="decimal" id="ec-separador" value="${ec.costoSeparadorPorCarton ?? 0}" />
          </label>
        </div>

        <div class="form-row-2">
          <label class="field">
            <span>Mano de obra mensual (Tarifa Fija)</span>
            <input type="number" step="any" min="0" inputmode="decimal" id="ec-mo" value="${ec.manoObraMensual ?? 0}" />
          </label>
          <label class="field">
            <span>Gastos operativos mensuales (Luz, agua, etc.)</span>
            <input type="number" step="any" min="0" inputmode="decimal" id="ec-op" value="${ec.gastosOperativosMensuales ?? 0}" />
          </label>
        </div>

        <div class="form-row-2">
          <label class="field">
            <span>Valor infraestructura y equipos</span>
            <input type="number" step="any" min="0" inputmode="decimal" id="ec-infra" value="${ec.valorInfraestructura ?? 0}" />
          </label>
          <label class="field">
            <span>Vida útil infraestructura (meses)</span>
            <input type="number" min="1" step="1" inputmode="numeric" id="ec-infra-meses" value="${ec.vidaUtilInfraMeses ?? 60}" />
          </label>
        </div>

        <div class="form-row-3">
          <label class="field">
            <span>Costo lote aves</span>
            <input type="number" step="any" min="0" inputmode="decimal" id="ec-lote" value="${ec.costoLoteAves ?? 0}" />
          </label>
          <label class="field">
            <span>Valor descarte/rescate lote</span>
            <input type="number" step="any" min="0" inputmode="decimal" id="ec-rescate" value="${ec.valorRescateLote ?? 0}" />
          </label>
          <label class="field">
            <span>Ciclo productivo (meses)</span>
            <input type="number" min="1" step="1" inputmode="numeric" id="ec-ciclo" value="${ec.cicloLoteMeses ?? 16}" />
          </label>
        </div>

        <button type="submit" class="btn btn-primary btn-block">💾 Guardar Costos y Recalcular Equilibrio</button>
      </form>
    </section>
  `;

  container.querySelectorAll('[data-period-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.finPeriodType = btn.dataset.periodType;
      renderFinanzasView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelector('#btn-period-prev')?.addEventListener('click', () => {
    uiState.finAnchorDate = shiftPeriodAnchor(uiState.finPeriodType, uiState.finAnchorDate, -1);
    renderFinanzasView(container, store.getSnapshot(), uiState);
  });

  container.querySelector('#btn-period-next')?.addEventListener('click', () => {
    uiState.finAnchorDate = shiftPeriodAnchor(uiState.finPeriodType, uiState.finAnchorDate, 1);
    renderFinanzasView(container, store.getSnapshot(), uiState);
  });

  container.querySelector('#btn-period-today')?.addEventListener('click', () => {
    uiState.finAnchorDate = getTodayISO();
    renderFinanzasView(container, store.getSnapshot(), uiState);
  });

  container.querySelectorAll('[data-pay-debtor]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const debtor = cf.deudores.find((d) => d.id === btn.dataset.payDebtor);
      const firstPending = debtor?.ventas?.find((v) => v.estado !== 'Pagado');
      if (firstPending) {
        await store.markSalePaid(firstPending.id, getTodayISO());
        showToast(`Cobro registrado de ${debtor.nombre} (${formatMoney(firstPending.totalVenta, settings)})`);
      }
    });
  });

  container.querySelectorAll('[data-wa-fin-debtor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const debtor = cf.deudores.find((d) => d.id === btn.dataset.waFinDebtor);
      if (!debtor) return;
      openWhatsAppMessage(debtor.telefono || '', buildDebtorWhatsAppMessage(debtor, store.getSnapshot().settings));
    });
  });

  container.querySelector('#btn-weekly-exec-report')?.addEventListener('click', () => {
    const reportText = buildWeeklyExecutiveReport(store.getSnapshot());
    openModal('Resumen Ejecutivo Semanal', `
      <div class="list-stack">
        <p class="muted small">Listo para copiar o enviar por WhatsApp:</p>
        <textarea id="weekly-report-text" rows="15" readonly style="width:100%;font-family:inherit;font-size:0.9rem;padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt, #f8fafc);color:var(--text);">${escapeHtml(reportText)}</textarea>
        <div class="form-row-2">
          <button type="button" class="btn btn-secondary btn-block" id="btn-copy-weekly-report">📋 Copiar Texto</button>
          <button type="button" class="btn btn-primary btn-block" id="btn-wa-weekly-report">📲 Enviar WhatsApp</button>
        </div>
      </div>
    `, (sheet) => {
      sheet.querySelector('#btn-copy-weekly-report')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(reportText);
          showToast('Resumen copiado al portapapeles');
        } catch {
          const ta = sheet.querySelector('#weekly-report-text');
          ta?.select();
          document.execCommand?.('copy');
          showToast('Resumen copiado');
        }
      });
      sheet.querySelector('#btn-wa-weekly-report')?.addEventListener('click', () => {
        openWhatsAppMessage('', reportText);
      });
    });
  });

  container.querySelector('#form-estructura-costos')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const parseNum = (sel, fallback = 0) => {
      const raw = String(container.querySelector(sel)?.value ?? '').replace(',', '.').trim();
      const val = Number(raw);
      return Number.isFinite(val) && val >= 0 ? val : fallback;
    };

    const latestSettings = store.getSnapshot().settings;
    const latestEc = latestSettings.estructuraCostos || {};
    const manoObraModo = container.querySelector('#ec-mo-modo')?.value === 'fijo' ? 'fijo' : 'auto';
    const updated = {
      ...latestSettings,
      estructuraCostos: {
        ...latestEc,
        manoObraModo,
        sacosPorSemana: parseNum('#ec-sacos', 3.5),
        precioSaco: parseNum('#ec-precio-saco', 0),
        costoSeparadorPorCarton: parseNum('#ec-separador', 0),
        manoObraMensual: parseNum('#ec-mo', 0),
        gastosOperativosMensuales: parseNum('#ec-op', 0),
        valorInfraestructura: parseNum('#ec-infra', 0),
        vidaUtilInfraMeses: Math.max(1, Math.round(parseNum('#ec-infra-meses', 60) || 60)),
        costoLoteAves: parseNum('#ec-lote', 0),
        valorRescateLote: parseNum('#ec-rescate', 0),
        cicloLoteMeses: Math.max(1, Math.round(parseNum('#ec-ciclo', 16) || 16))
      }
    };
    await store.saveSettings(updated, {
      immediate: true,
      auditSummary: `Actualizó costos fijos y equilibrio (M.O.: $${updated.estructuraCostos.manoObraMensual}, Modo: ${manoObraModo})`
    });
    showToast('Estructura de costos guardada y sincronizada');
  });
}
