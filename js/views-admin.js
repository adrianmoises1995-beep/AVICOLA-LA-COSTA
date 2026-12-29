import { store, EGG_TYPES, PAYMENT_METHODS } from './store.js';
import { FARM_ID } from './firebase-config.js';
import {
  calculateInventory,
  calculateSupplyInventory,
  calculateWeeklyTraceability,
  calculateClientBalances,
  calculateCashFlow,
  calculateBreakEven,
  calculateRateLinesReport,
  calculateCajaSummary,
  getDebtAgingInfo,
  getDebtorAgingSummary,
  getAgingSummaryBuckets,
  getSaleRateInfo,
  getSalePaymentSummary,
  getSaleItems,
  formatSaleItemsSummary,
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
  formatBsAmount,
  formatRate,
  formatNumber,
  compressImageFileToDataUrl,
  showToast,
  openModal,
  closeModal
} from './ui-helpers.js';
import {
  openProofViewerModal,
  buildSecurePaymentUrl,
  openConfirmPaymentReportModal,
  openRemainingBalanceShareModal
} from './notifications-ui.js';
import { openSaleReceiptModal, openClientStatementModal } from './receipts.js';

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
  if (FARM_ID && FARM_ID !== 'avicola-leo') {
    url.searchParams.set('farm', FARM_ID);
  }
  if (client?.nombre && client.nombre !== 'Cliente General') {
    url.searchParams.set('nombre', client.nombre);
  }
  if (client?.telefono) {
    url.searchParams.set('tel', client.telefono);
  }
  return url.toString();
}

function buildPaymentLinkUrl({ sale = null, client = null, token = '' } = {}) {
  const resolvedToken = String(token || sale?.payToken || client?.payToken || '').trim();
  return buildSecurePaymentUrl(resolvedToken);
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

  const lines = EGG_TYPES
    .filter((t) => (Number(inv.byType[t]?.disponibleCartones) || 0) > 0)
    .map((t) => {
      const disp = inv.byType[t].disponibleCartones;
      const pCart = Number(settings?.precios?.[t]?.carton) || 0;
      const pCaja = Number(settings?.precios?.[t]?.caja) || 0;
      return `• *Tipo ${t}*: ${formatNumber(disp, 1)} cart. disp. → ${formatMoney(pCart, settings)}/cart. | ${formatMoney(pCaja, settings)}/caja`;
    });

  if (lines.length === 0) {
    lines.push('• Por los momentos no hay stock disponible. Te avisaremos apenas tengamos producción.');
  }

  return [
    `🥚 *${settings?.nombreGranja || 'Granja Avícola La Costa'}*`,
    `${saludo} te comparto nuestra oferta de huevos frescos disponibles hoy (precios en USD):`,
    ...lines,
    ...(getActivePagoMovil(settings)
      ? [
          ``,
          `💳 *Pago Móvil disponible (para tu referencia):*`,
          ...(getActivePagoMovil(settings).banco ? [`• Banco: ${getActivePagoMovil(settings).banco}`] : []),
          ...(getActivePagoMovil(settings).cedula ? [`• Cédula: ${getActivePagoMovil(settings).cedula}`] : []),
          ...(getActivePagoMovil(settings).telefono ? [`• Teléfono: ${getActivePagoMovil(settings).telefono}`] : [])
        ]
      : []),
    ``,
    `📲 *Para hacer tu pedido, entra al enlace, coloca tu nombre y WhatsApp y selecciona lo que deseas:*`,
    orderLink
  ].join('\n');
}

function buildSaleWhatsAppMessage(sale, settings, client = null, payToken = '') {
  const nombre = sale.clienteNombre || 'Cliente';
  const tasaHoy = Number(settings?.tasaBCV) || 0;
  const pay = getSalePaymentSummary(sale);
  const statusLine = pay.isPaid
    ? `Estado: Pagado ✅${sale.fechaCobro ? ` el ${formatShortDateES(sale.fechaCobro)}` : ''}`
    : (pay.isPartial
      ? `Estado: Pago parcial 🟡 (Resta ${formatMoney(pay.saldoUsd, settings)})`
      : `Estado: Pendiente por pagar ⏳`);
  const pmLines = pay.isPaid ? [] : formatPagoMovilLines(settings);
  const secureToken = String(payToken || sale?.payToken || '').trim();
  const payLinkLines = pay.isPaid || !secureToken
    ? []
    : [
        ``,
        `🔗 *Enlace seguro para reportar tu pago${pay.isPartial ? ' restante' : ''} (datos protegidos):*`,
        buildPaymentLinkUrl({ token: secureToken })
      ];
  return [
    `🥚 *${settings?.nombreGranja || 'Granja Avícola La Costa'}*`,
    `Hola ${nombre}, te comparto el detalle de tu pedido:`,
    `• Fecha: ${formatShortDateES(sale.fecha)}`,
    `• Producto: ${formatSaleItemsSummary(sale)} (${formatNumber(sale.totalCartones, 1)} cart.)`,
    `• Total pedido: ${formatMoney(pay.totalUsd, settings)}`,
    ...(pay.isPartial ? [
      `• Abonado: *−${formatMoney(pay.pagadoUsd, settings)}*`,
      `• *Resta por pagar: ${formatMoney(pay.saldoUsd, settings)}*${tasaHoy > 0 ? ` (${formatBs(pay.saldoUsd, tasaHoy)})` : ''}`
    ] : [
      `• ${pay.isPaid ? 'Total' : 'Por pagar'}: *${formatMoney(pay.totalUsd, settings)}*${tasaHoy > 0 && !pay.isPaid ? ` (${formatBs(pay.totalUsd, tasaHoy)})` : ''}`
    ]),
    `• ${statusLine}`,
    ...pmLines,
    ...payLinkLines,
    `¡Gracias por tu compra!`
  ].join('\n');
}

function buildDebtorWhatsAppMessage(debtor, settings, payToken = '') {
  const tasaHoy = Number(settings?.tasaBCV) || 0;
  const pendingLines = (debtor.ventas || [])
    .filter((v) => !getSalePaymentSummary(v).isPaid)
    .slice(0, 6)
    .map((v) => {
      const pay = getSalePaymentSummary(v);
      const abonoTxt = pay.isPartial ? ` · Abonado ${formatMoney(pay.pagadoUsd, settings)} · Resta ${formatMoney(pay.saldoUsd, settings)}` : ` (${formatMoney(pay.saldoUsd, settings)})`;
      return `  - ${formatShortDateES(v.fecha)}: ${formatSaleItemsSummary(v)}${abonoTxt}`;
    });
  const secureToken = String(payToken || debtor?.payToken || '').trim();
  return [
    `🥚 *${settings?.nombreGranja || 'Granja Avícola La Costa'}*`,
    `Hola ${debtor.nombre}, te enviamos tu estado de cuenta:`,
    ...pendingLines,
    `*Saldo total restante: ${formatMoney(debtor.saldoPendiente, settings)}*${tasaHoy > 0 ? ` (${formatBs(debtor.saldoPendiente, tasaHoy)})` : ''}`,
    ...formatPagoMovilLines(settings),
    ...(secureToken ? [
      ``,
      `🔗 *Enlace seguro para reportar tu pago / abono:*`,
      buildPaymentLinkUrl({ token: secureToken })
    ] : []),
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

function openCollectPaymentModal(sale, state) {
  if (!sale) return;
  const { settings } = state;
  const pay = getSalePaymentSummary(sale);
  if (pay.isPaid) {
    showToast('Esta venta ya está pagada en su totalidad');
    return;
  }
  const rInfo = getSaleRateInfo(sale, state);
  const todayISO = getTodayISO();
  const defaultRate = Math.round((Number(settings?.tasaBCV) || rInfo.tasaVenta || 0) * 100) / 100;
  const totalUsd = pay.totalUsd;
  const pagadoAntesUsd = pay.pagadoUsd;
  const saldoActualUsd = pay.saldoUsd;
  let proofDataUrl = '';

  openModal(`Registrar Cobro / Abono — ${sale.clienteNombre || 'Cliente'}`, `
    <form id="modal-collect-form" class="modal-form">
      <div class="sync-info-box">
        <div><strong>Venta:</strong> ${formatShortDateES(sale.fecha)} · ${escapeHtml(formatSaleItemsSummary(sale))}</div>
        <div class="small">Total pedido: <strong>${formatMoney(totalUsd, settings)}</strong>${pagadoAntesUsd > 0 ? ` · Ya abonado: <strong class="text-green">${formatMoney(pagadoAntesUsd, settings)}</strong>` : ''}</div>
        <div class="small">Saldo pendiente actual: <strong class="text-red">${formatMoney(saldoActualUsd, settings)}</strong>${defaultRate > 0 ? ` (${formatBs(saldoActualUsd, defaultRate)} @ ${formatRate(defaultRate)})` : ''}</div>
        <div class="small muted">Tasa día de venta: <strong>${formatRate(rInfo.tasaVenta)}</strong> → ${formatBsAmount(rInfo.totalBsVenta)}</div>
      </div>

      <label class="field">
        <span>Monto a cobrar / abonar (USD) — máx. ${formatMoney(saldoActualUsd, settings)}</span>
        <input type="number" id="mc-pay-monto" min="0.01" max="${saldoActualUsd.toFixed(2)}" step="0.01" inputmode="decimal" value="${saldoActualUsd.toFixed(2)}" required />
      </label>

      <div class="form-row-2">
        <label class="field">
          <span>Fecha de cobro</span>
          <input type="date" id="mc-pay-fecha" value="${todayISO}" required />
        </label>
        <label class="field">
          <span>Tasa del día (Bs. / USD)</span>
          <input type="number" id="mc-pay-tasa" min="0.01" step="any" inputmode="decimal" value="${defaultRate}" required />
        </label>
      </div>

      <div class="live-summary-bar">
        <div>
          <span class="muted small">Monto cobrado (Bs.)</span>
          <strong id="mc-pay-bs-total">${formatBs(saldoActualUsd, defaultRate)}</strong>
        </div>
        <div class="text-right">
          <span class="muted small" id="mc-pay-rem-lbl">✅ Liquida venta</span>
          <strong id="mc-pay-rem-val" class="text-green">${formatMoney(0, settings)}</strong>
        </div>
      </div>

      <div class="form-row-2">
        <label class="field">
          <span>Método de pago</span>
          <select id="mc-pay-metodo">
            ${PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>N° de referencia (opcional)</span>
          <input type="text" id="mc-pay-ref" maxlength="60" value="" placeholder="Ej: 00458912" />
        </label>
      </div>

      <div class="field">
        <span>Comprobante (opcional)</span>
        <label class="btn btn-secondary btn-block btn-file" style="min-height:46px;justify-content:center;">
          <span id="mc-pay-photo-lbl">📷 Subir foto</span>
          <input type="file" id="mc-pay-photo" accept="image/*" hidden />
        </label>
      </div>

      <div id="mc-pay-preview-box" style="display:none;">
        <div class="proof-preview-wrap">
          <img id="mc-pay-preview-img" src="" alt="Comprobante" class="proof-preview-thumb" />
          <button type="button" class="btn btn-ghost-danger btn-xs" id="mc-pay-clear-photo">✕ Quitar foto</button>
        </div>
      </div>

      <label class="field">
        <span>Nota de cobro (opcional)</span>
        <input type="text" id="mc-pay-notas" maxlength="200" placeholder="Ej: Pago móvil Banco Caribe" />
      </label>

      <button type="submit" class="btn btn-pay btn-lg btn-block" id="mc-pay-submit-btn">✅ Confirmar Pago Total (${formatMoney(saldoActualUsd, settings)})</button>
    </form>
  `, (sheet) => {
    const montoInp = sheet.querySelector('#mc-pay-monto');
    const tasaInp = sheet.querySelector('#mc-pay-tasa');
    const bsOut = sheet.querySelector('#mc-pay-bs-total');
    const remLbl = sheet.querySelector('#mc-pay-rem-lbl');
    const remVal = sheet.querySelector('#mc-pay-rem-val');
    const submitBtn = sheet.querySelector('#mc-pay-submit-btn');

    const updatePreview = () => {
      const m = Math.max(0, Number(montoInp?.value) || 0);
      const rate = Number(tasaInp?.value) || 0;
      const rem = Math.round(Math.max(0, saldoActualUsd - m) * 100) / 100;
      if (bsOut) bsOut.textContent = formatBs(m, rate);
      if (remLbl) remLbl.textContent = rem > 0.009 ? '🟡 Abono parcial — Restará' : '✅ Liquida venta';
      if (remVal) {
        remVal.className = rem > 0.009 ? 'text-amber' : 'text-green';
        remVal.textContent = `${formatMoney(rem, settings)}${rate > 0 && rem > 0.009 ? ` (${formatBs(rem, rate)})` : ''}`;
      }
      if (submitBtn) {
        submitBtn.textContent = rem > 0.009
          ? `✅ Registrar Abono (${formatMoney(m, settings)})`
          : `✅ Confirmar Pago Total (${formatMoney(m, settings)})`;
      }
    };
    montoInp?.addEventListener('input', updatePreview);
    tasaInp?.addEventListener('input', updatePreview);

    sheet.querySelector('#mc-pay-photo')?.addEventListener('change', async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      try {
        proofDataUrl = await compressImageFileToDataUrl(file);
        const img = sheet.querySelector('#mc-pay-preview-img');
        const box = sheet.querySelector('#mc-pay-preview-box');
        const lbl = sheet.querySelector('#mc-pay-photo-lbl');
        if (img) img.src = proofDataUrl;
        if (box) box.style.display = '';
        if (lbl) lbl.textContent = '🔄 Cambiar foto';
      } catch (err) {
        showToast(err.message || 'No se pudo cargar la foto', 'warning');
      }
    });

    sheet.querySelector('#mc-pay-clear-photo')?.addEventListener('click', () => {
      proofDataUrl = '';
      const box = sheet.querySelector('#mc-pay-preview-box');
      const lbl = sheet.querySelector('#mc-pay-photo-lbl');
      if (box) box.style.display = 'none';
      if (lbl) lbl.textContent = '📷 Subir foto';
    });

    sheet.querySelector('#modal-collect-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const montoUsd = Math.round((Number(montoInp?.value) || 0) * 100) / 100;
      const fechaCobro = sheet.querySelector('#mc-pay-fecha')?.value || todayISO;
      const tasaCobro = Number(tasaInp?.value) || defaultRate;
      const metodoPago = sheet.querySelector('#mc-pay-metodo')?.value || 'Pago Móvil';
      const referenciaPago = sheet.querySelector('#mc-pay-ref')?.value || '';
      const notasPago = sheet.querySelector('#mc-pay-notas')?.value || '';
      if (montoUsd <= 0) {
        showToast('El monto debe ser mayor a $0.00', 'warning');
        return;
      }
      if (montoUsd > saldoActualUsd + 0.01) {
        showToast(`El monto no puede superar el saldo pendiente (${formatMoney(saldoActualUsd, settings)})`, 'warning');
        return;
      }
      const res = await store.addSalePayment(sale.id, {
        fechaCobro,
        montoUsd,
        tasaCobro,
        metodoPago,
        referenciaPago,
        comprobantePago: proofDataUrl,
        notasPago
      });
      closeModal();
      const snapAfter = store.getSnapshot();
      if (res && res.saldoRestante > 0.009) {
        const ensured = await store.ensureSalePayToken(sale.id);
        const matchedCli = (snapAfter.clients || []).find((c) => c.id === sale.clienteId || c.nombre === sale.clienteNombre);
        showToast(`✅ Abono registrado (${formatMoney(res.abono.montoUsd, snapAfter.settings)}). Resta ${formatMoney(res.saldoRestante, snapAfter.settings)}`);
        openRemainingBalanceShareModal({
          clienteNombre: sale.clienteNombre || 'Cliente',
          clienteTelefono: matchedCli?.telefono || '',
          resumen: formatSaleItemsSummary(sale),
          totalVentaUsd: totalUsd,
          pagadoAcumuladoUsd: Math.round((pagadoAntesUsd + res.abono.montoUsd) * 100) / 100,
          montoAbonoUsd: res.abono.montoUsd,
          tasaAbono: tasaCobro,
          saldoRestanteUsd: res.saldoRestante,
          payToken: ensured?.payToken || '',
          settings: snapAfter.settings
        });
      } else {
        showToast(`¡Cobro total registrado! ${formatMoney(montoUsd, snapAfter.settings)} (${formatBs(montoUsd, tasaCobro)} @ ${formatRate(tasaCobro)})`);
      }
    });
  });
}

export function renderVentasView(container, state, uiState) {
  const { settings, sales, clients, orders = [], paymentReports = [] } = state;
  const inv = calculateInventory(state);
  const eq = getEquivalencias(settings);
  const { clientesConSaldo, totalPorCobrar, totalCobrado } = calculateClientBalances(clients, sales);
  const todayISO = getTodayISO();
  const pendingOrders = [...orders]
    .filter((o) => o.estado === 'Nuevo')
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const pendingPayments = [...paymentReports]
    .filter((p) => p.estado === 'Pendiente')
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

  const pendingCount = sales.filter((s) => !getSalePaymentSummary(s).isPaid).length;

  const filteredSales = [...sales]
    .filter((s) => {
      const isPaid = getSalePaymentSummary(s).isPaid;
      if (uiState.salesFilter === 'Pendiente' && isPaid) return false;
      if (uiState.salesFilter === 'Pagado' && !isPaid) return false;
      if (uiState.salesSearch.trim()) {
        const q = uiState.salesSearch.trim().toLowerCase();
        return (s.clienteNombre || '').toLowerCase().includes(q) ||
          (s.tipoHuevo || '').toLowerCase().includes(q) ||
          formatSaleItemsSummary(s).toLowerCase().includes(q) ||
          (s.referenciaPago || '').toLowerCase().includes(q);
      }
      return true;
    })
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

  container.innerHTML = `
    <div class="kpi-strip-2">
      <div class="kpi-mini kpi-amber">
        <span class="muted small">⏳ Por Cobrar (Tasa hoy ${formatRate(defaultBcv)})</span>
        <strong>${formatMoney(totalPorCobrar, settings)}</strong>
        <small>${defaultBcv > 0 ? `${formatBs(totalPorCobrar, defaultBcv)} · ` : ''}${pendingCount} venta(s) pend.</small>
      </div>
      <div class="kpi-mini kpi-green">
        <span class="muted small">✅ Total Cobrado (Histórico)</span>
        <strong>${formatMoney(totalCobrado, settings)}</strong>
        <small>Stock: ${formatNumber(inv.totalDisponibleCartones, 1)} cart.</small>
      </div>
    </div>

    <div class="segmented-pills two-cols">
      <button type="button" class="seg-btn ${uiState.saleSubTab === 'despacho' ? 'active' : ''}" data-sale-subtab="despacho">
        <strong>🚚 Despachos y Cobros${pendingOrders.length + pendingPayments.length > 0 ? ` (${pendingOrders.length + pendingPayments.length})` : ''}</strong>
      </button>
      <button type="button" class="seg-btn ${uiState.saleSubTab === 'clientes' ? 'active' : ''}" data-sale-subtab="clientes">
        <strong>👥 Clientes (${clientesConSaldo.length})</strong>
      </button>
    </div>

    ${uiState.saleSubTab === 'despacho' ? `
      ${pendingPayments.length > 0 ? `
        <section class="card" style="border:2px solid var(--green, #047857);">
          <div class="card-head">
            <div>
              <h2>💳 Pagos Reportados por Clientes (${pendingPayments.length})</h2>
              <p class="muted">Verifica referencia / comprobante y confirma para marcar como pagado</p>
            </div>
            <span class="badge badge-green">${pendingPayments.length} por confirmar</span>
          </div>
          <div class="list-stack">
            ${pendingPayments.map((pay) => `
              <div class="order-card" style="border-left:4px solid var(--green);">
                <div class="client-top">
                  <div>
                    <strong class="client-name">${escapeHtml(pay.clienteNombre)}</strong>
                    ${pay.esParcial ? `<span class="badge badge-amber">Abono parcial</span>` : `<span class="badge badge-green">Pago total</span>`}
                    ${pay.clienteTelefono ? `<div class="small muted">📱 ${escapeHtml(pay.clienteTelefono)}</div>` : ''}
                    ${pay.saleResumen ? `<div class="small muted">Venta: ${escapeHtml(pay.saleResumen)}</div>` : ''}
                    ${pay.esParcial && pay.saldoDespuesEstimadoUsd > 0 ? `<div class="small text-amber">Restaría aprox.: <strong>${formatMoney(pay.saldoDespuesEstimadoUsd, settings)}</strong></div>` : ''}
                  </div>
                  <div class="text-right">
                    <strong class="text-green">${formatMoney(pay.montoUsd, settings)}</strong>
                    ${pay.tasaBCV > 0 ? `<div class="small muted">${formatBsAmount(pay.montoBs || (pay.montoUsd * pay.tasaBCV))} · @ ${formatRate(pay.tasaBCV)}</div>` : ''}
                    <div class="small muted">${formatShortDateES(pay.fecha)}</div>
                  </div>
                </div>
                <div class="small mt-xs" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                  ${pay.referenciaPago ? `<span class="badge badge-green">Ref: ${escapeHtml(pay.referenciaPago)}</span>` : '<span class="badge badge-neutral">Sin referencia</span>'}
                  ${pay.comprobantePago ? `<button type="button" class="btn btn-secondary btn-xs" data-view-payment-proof="${escapeHtml(pay.id)}">🖼️ Ver comprobante</button>` : ''}
                </div>
                ${pay.notas ? `<div class="list-note">📝 ${escapeHtml(pay.notas)}</div>` : ''}
                <div class="order-actions">
                  <button type="button" class="btn btn-pay btn-sm" data-confirm-payment-report="${escapeHtml(pay.id)}">✅ Revisar y Aprobar</button>
                  <button type="button" class="btn btn-ghost-danger btn-sm" data-dismiss-payment-report="${escapeHtml(pay.id)}" title="Descartar aviso">✕ Descartar</button>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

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
                  ${ord.tasaBCV > 0 ? ` · <span class="muted">${formatBsAmount(ord.totalBs || (ord.totalVenta * ord.tasaBCV))} (@ ${formatRate(ord.tasaBCV)})</span>` : ''}
                </div>
                ${(ord.referenciaPago || ord.comprobantePago) ? `
                  <div class="small mt-xs" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                    ${ord.referenciaPago ? `<span class="badge badge-green">Ref: ${escapeHtml(ord.referenciaPago)}</span>` : ''}
                    ${ord.comprobantePago ? `<button type="button" class="btn btn-secondary btn-xs" data-view-order-proof="${escapeHtml(ord.id)}">🖼️ Ver comprobante</button>` : ''}
                  </div>
                ` : ''}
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

          <div class="form-row-2">
            <label class="field">
              <span>Nota / Detalle (opcional)</span>
              <input type="text" id="sale-notas" placeholder="Ej: Entregado en tienda, pago móvil" value="${escapeHtml(uiState.saleNotas || '')}" />
            </label>
            <div class="field">
              <div class="field-head-inline">
                <span>Tasa BCV del día (Bs. / USD)</span>
                <button type="button" class="btn btn-secondary btn-xs" id="btn-sale-refresh-bcv">🔄 BCV</button>
              </div>
              <input type="number" id="sale-tasa-bcv" min="0.01" step="any" inputmode="decimal" value="${tasaActual}" required />
            </div>
          </div>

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
              <div class="small muted" id="sale-total-bs-display">${tasaActual > 0 ? formatBs(totalVentaCalc, tasaActual) : ''}</div>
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

          <label class="field" id="sale-metodo-wrap" ${uiState.saleEstado === 'Pagado' ? '' : 'hidden'}>
            <span>Método de pago</span>
            <select id="sale-metodo-pago">
              ${PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m)}" ${(uiState.saleMetodoPago || 'Pago Móvil') === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
            </select>
          </label>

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
            ${filteredSales.slice(0, 40).map((s) => {
              const rInfo = getSaleRateInfo(s, state);
              const pay = getSalePaymentSummary(s);
              const aging = !pay.isPaid ? getDebtAgingInfo(s, todayISO) : null;
              const rateChangedOnPay = pay.isPaid && rInfo.tasaCobro > 0 && rInfo.tasaVenta > 0 && Math.abs(rInfo.tasaCobro - rInfo.tasaVenta) >= 0.01;
              const badgeClass = pay.isPaid ? 'badge-green' : 'badge-amber';
              const badgeText = pay.isPaid
                ? '✅ Pagado'
                : (pay.isPartial ? `🟡 Parcial · Resta ${formatMoney(pay.saldoUsd, settings)}` : '⏳ Pendiente');
              return `
              <div class="list-item sale-item ${pay.isPaid ? 'sale-paid' : 'sale-pending'}">
                <div class="list-item-main">
                  <div class="list-title">
                    <strong>${escapeHtml(s.clienteNombre || 'Cliente General')}</strong>
                    <span class="badge ${badgeClass}">${badgeText}</span>
                    ${aging ? `<span class="badge ${aging.badgeClass}">${escapeHtml(aging.label)}</span>` : ''}
                    ${pay.isPaid && s.metodoPago ? `<span class="badge badge-neutral">${escapeHtml(s.metodoPago)}</span>` : ''}
                    ${s.referenciaPago ? `<span class="badge badge-neutral">Ref: ${escapeHtml(s.referenciaPago)}</span>` : ''}
                  </div>
                  <div class="list-sub">
                    ${formatShortDateES(s.fecha)} · <strong>${escapeHtml(formatSaleItemsSummary(s))}</strong> (${formatNumber(s.totalCartones, 1)} cart.) · <strong>${formatMoney(pay.totalUsd, settings)}</strong>
                    ${pay.isPartial ? ` · Abonado: <strong class="text-green">${formatMoney(pay.pagadoUsd, settings)}</strong> · Resta: <strong class="text-red">${formatMoney(pay.saldoUsd, settings)}</strong>` : ''}
                  </div>
                  ${(() => {
                    const lineItems = getSaleItems(s, eq.cartonesPorCaja, eq.huevosPorCarton);
                    if (lineItems.length <= 1) return '';
                    return `
                      <div class="small muted" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:2px;">
                        ${lineItems.map((it) => `<span class="badge badge-neutral">${it.cantidad} ${it.unidad}(s) Tipo ${escapeHtml(it.tipoHuevo)}: ${formatMoney(it.subtotal, settings)}</span>`).join('')}
                      </div>
                    `;
                  })()}
                  <div class="rate-line-strip">
                    <span class="rate-pill">
                      Venta: <strong>${formatRate(rInfo.tasaVenta)}</strong> → <strong>${formatBsAmount(rInfo.totalBsVenta)}</strong>${rInfo.exactVenta ? '' : ' <small>(ref.)</small>'}
                    </span>
                    ${pay.isPaid ? `
                      <span class="rate-pill rate-pill-paid">
                        Cobrado${s.fechaCobro ? ` ${formatShortDateES(s.fechaCobro)}` : ''}: <strong>${formatRate(rInfo.tasaCobro)}</strong> → <strong>${formatBsAmount(rInfo.totalBsCobro)}</strong>
                        ${rateChangedOnPay ? ` <small class="${rInfo.diffBs >= 0 ? 'text-green' : 'text-red'}">(${rInfo.diffBs >= 0 ? '+' : ''}${formatBsAmount(rInfo.diffBs)})</small>` : ''}
                      </span>
                    ` : (defaultBcv > 0 ? `
                      <span class="rate-pill rate-pill-today">
                        ${pay.isPartial ? 'Resta hoy' : 'Hoy'} (${formatRate(defaultBcv)}): <strong>${formatBs(pay.saldoUsd, defaultBcv)}</strong>
                      </span>
                    ` : '')}
                  </div>
                  ${pay.abonos.length > 0 && !pay.isPaid ? `
                    <div class="small mt-xs" style="display:flex;flex-direction:column;gap:2px;">
                      ${pay.abonos.map((a) => `
                        <span class="muted">
                          ✅ Abono ${formatShortDateES(a.fecha)}: <strong class="text-green">${formatMoney(a.montoUsd, settings)}</strong>
                          ${a.tasaBCV > 0 ? ` (${formatBsAmount(a.montoBs || (a.montoUsd * a.tasaBCV))} @ ${formatRate(a.tasaBCV)})` : ''}
                          ${a.referenciaPago ? ` · Ref: ${escapeHtml(a.referenciaPago)}` : ''}
                        </span>
                      `).join('')}
                    </div>
                  ` : ''}
                  ${s.notas ? `<div class="list-note">📝 ${escapeHtml(s.notas)}</div>` : ''}
                  ${s.comprobantePago ? `<div class="mt-xs"><button type="button" class="btn btn-secondary btn-xs" data-view-sale-proof="${escapeHtml(s.id)}">🖼️ Ver comprobante</button></div>` : ''}
                </div>
                <div class="list-actions">
                  ${!pay.isPaid ? `
                    <button type="button" class="btn btn-pay" data-pay-sale="${escapeHtml(s.id)}">
                      ${pay.isPartial ? '💰 Abonar' : '💰 Pagar'}
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" data-link-sale="${escapeHtml(s.id)}" title="Copiar link de cobro seguro">🔗 Link</button>
                  ` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-receipt-sale="${escapeHtml(s.id)}" title="Imprimir o guardar recibo PDF">🧾 PDF</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-wa-sale="${escapeHtml(s.id)}" title="Enviar nota / cobro por WhatsApp">📲 WA</button>
                  <button type="button" class="btn btn-ghost-danger btn-sm" data-del-sale="${escapeHtml(s.id)}" title="Eliminar venta">🗑️</button>
                </div>
              </div>
              `;
            }).join('')}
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
            ${clientesConSaldo.map((c) => {
              const aging = c.saldoPendiente > 0 ? getDebtorAgingSummary(c, todayISO) : null;
              const overLimit = Number(c.limiteCredito) > 0 && c.saldoPendiente > Number(c.limiteCredito);
              return `
              <div class="client-card">
                <div class="client-top">
                  <div>
                    <strong class="client-name">${escapeHtml(c.nombre)}</strong>
                    ${c.telefono ? `<div class="small muted">📱 ${escapeHtml(c.telefono)}</div>` : ''}
                    ${Number(c.limiteCredito) > 0 ? `<div class="small muted">💳 Límite crédito: ${formatMoney(c.limiteCredito, settings)}${Number(c.diasCredito) > 0 ? ` · ${c.diasCredito}d` : ''}</div>` : ''}
                    ${c.notas ? `<div class="small muted">${escapeHtml(c.notas)}</div>` : ''}
                  </div>
                  <div class="text-right">
                    ${c.saldoPendiente > 0 ? `
                      <span class="badge badge-red">Debe ${formatMoney(c.saldoPendiente, settings)}</span>
                      ${aging ? ` <span class="badge ${aging.badgeClass}">${escapeHtml(aging.label)}</span>` : ''}
                      ${overLimit ? `<div><span class="badge badge-red">⚠️ Excede límite</span></div>` : ''}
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
                    <button type="button" class="btn btn-secondary btn-sm" data-stmt-client="${escapeHtml(c.id)}">📄 Estado</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-wa-debtor="${escapeHtml(c.id)}">📲 Cobrar WA</button>
                  ` : (c.telefono ? `
                    <a class="btn btn-secondary btn-sm" target="_blank" rel="noopener" href="https://wa.me/${escapeHtml(normalizeWhatsAppPhone(c.telefono))}">💬 WhatsApp</a>
                  ` : '')}
                  <button type="button" class="btn btn-secondary btn-sm" data-client-history="${escapeHtml(c.id)}">📋 Ver Historial</button>
                  ${!c.isAdHoc ? `<button type="button" class="btn btn-ghost-danger btn-sm" data-del-client="${escapeHtml(c.id)}">🗑️</button>` : ''}
                </div>
              </div>
              `;
            }).join('')}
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
        <div class="form-row-2">
          <label class="field">
            <span>Límite crédito USD (0 = sin límite)</span>
            <input type="number" id="mc-limite" min="0" step="1" inputmode="decimal" value="${Number(existingClient?.limiteCredito) || 0}" />
          </label>
          <label class="field">
            <span>Plazo crédito (días, opc.)</span>
            <input type="number" id="mc-dias" min="0" step="1" inputmode="numeric" value="${Number(existingClient?.diasCredito) || 0}" />
          </label>
        </div>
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
        const limiteCredito = Math.max(0, Number(sheet.querySelector('#mc-limite').value) || 0);
        const diasCredito = Math.max(0, Math.round(Number(sheet.querySelector('#mc-dias').value) || 0));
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
          limiteCredito,
          diasCredito,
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
    const targetClient = preClient && preClient.nombre && preClient.nombre !== 'Cliente General' ? preClient : null;
    const msg = buildCatalogWhatsAppMessage(snap, targetClient);
    const catalogUrl = buildCatalogOrderUrl(targetClient);
    openModal('Enviar Catálogo / Oferta por WhatsApp', `
      <div class="list-stack">
        <p class="muted small">Comparte tu oferta de hoy con cualquier cliente o grupo. Al abrir el enlace, <strong>el cliente deberá llenar obligatoriamente su nombre y WhatsApp</strong> para que te llegue su pedido.</p>
        <label class="field">
          <span>Enlace directo del catálogo</span>
          <input type="text" readonly value="${escapeHtml(catalogUrl)}" id="cat-url-input" />
        </label>
        <textarea id="cat-msg-preview" rows="10" readonly style="width:100%;font-family:inherit;font-size:0.86rem;padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt, #f8fafc);color:var(--text);">${escapeHtml(msg)}</textarea>
        <div class="form-row-2">
          <button type="button" class="btn btn-secondary btn-block" id="btn-copy-cat-msg">📋 Copiar Catálogo</button>
          <button type="button" class="btn btn-primary btn-block" id="btn-open-cat-wa">📲 Enviar por WhatsApp</button>
        </div>
      </div>
    `, (sheet) => {
      sheet.querySelector('#btn-copy-cat-msg')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(msg);
          showToast('Catálogo y enlace copiados');
        } catch {
          showToast('Copia el texto manualmente', 'warning');
        }
      });
      sheet.querySelector('#btn-open-cat-wa')?.addEventListener('click', () => {
        openWhatsAppMessage(targetClient?.telefono || '', msg);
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
      const msg = buildCatalogWhatsAppMessage(store.getSnapshot(), client);
      openWhatsAppMessage(client.telefono || '', msg);
    });
  });

  // Payment report actions
  container.querySelectorAll('[data-view-payment-proof]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const pay = (snap.paymentReports || []).find((p) => p.id === btn.dataset.viewPaymentProof);
      if (!pay?.comprobantePago) return;
      const meta = `<strong>${escapeHtml(pay.clienteNombre)}</strong> · ${formatMoney(pay.montoUsd, snap.settings)}${pay.tasaBCV > 0 ? ` (${formatBsAmount(pay.montoBs || (pay.montoUsd * pay.tasaBCV))} @ ${formatRate(pay.tasaBCV)})` : ''}${pay.referenciaPago ? ` · Ref: <strong>${escapeHtml(pay.referenciaPago)}</strong>` : ''}`;
      openProofViewerModal('Comprobante de Pago Reportado', pay.comprobantePago, meta);
    });
  });

  container.querySelectorAll('[data-confirm-payment-report]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const pay = (snap.paymentReports || []).find((p) => p.id === btn.dataset.confirmPaymentReport);
      if (!pay) return;
      openConfirmPaymentReportModal(pay, snap);
    });
  });

  container.querySelectorAll('[data-dismiss-payment-report]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (confirm('¿Descartar este reporte de pago?')) {
        await store.dismissPaymentReport(btn.dataset.dismissPaymentReport);
        showToast('Reporte de pago descartado');
      }
    });
  });

  container.querySelectorAll('[data-view-order-proof]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const ord = (snap.orders || []).find((o) => o.id === btn.dataset.viewOrderProof);
      if (!ord?.comprobantePago) return;
      const meta = `<strong>${escapeHtml(ord.clienteNombre)}</strong> · Pedido ${formatMoney(ord.totalVenta, snap.settings)}${ord.referenciaPago ? ` · Ref: <strong>${escapeHtml(ord.referenciaPago)}</strong>` : ''}`;
      openProofViewerModal('Comprobante del Pedido', ord.comprobantePago, meta);
    });
  });

  container.querySelectorAll('[data-view-sale-proof]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const s = (snap.sales || []).find((x) => x.id === btn.dataset.viewSaleProof);
      if (!s?.comprobantePago) return;
      const meta = `<strong>${escapeHtml(s.clienteNombre)}</strong> · ${formatMoney(s.totalVenta, snap.settings)}${s.referenciaPago ? ` · Ref: <strong>${escapeHtml(s.referenciaPago)}</strong>` : ''}`;
      openProofViewerModal('Comprobante de Venta / Cobro', s.comprobantePago, meta);
    });
  });

  const openSalePaymentLinkModal = async (saleId) => {
    const snap = store.getSnapshot();
    const sOrig = (snap.sales || []).find((x) => x.id === saleId);
    if (!sOrig) return;
    const ensured = await store.ensureSalePayToken(sOrig.id);
    const liveSnap = store.getSnapshot();
    const s = ensured || sOrig;
    const pay = getSalePaymentSummary(s);
    const matchedClient = (liveSnap.clients || []).find((c) => c.id === s.clienteId || c.nombre === s.clienteNombre);
    const link = buildPaymentLinkUrl({ token: s.payToken });
    const tasaHoy = Number(liveSnap.settings?.tasaBCV) || 0;
    openModal('🔗 Enlace Seguro de Cobro', `
      <div class="list-stack">
        <p class="small muted">Enlace protegido para <strong>${escapeHtml(s.clienteNombre || 'el cliente')}</strong>. No expone nombre, teléfono ni monto en la URL. El cliente solo podrá ver su pedido y editar el valor a pagar.</p>
        <div class="sync-info-box">
          <div class="small"><strong>Total pedido:</strong> ${formatMoney(pay.totalUsd, liveSnap.settings)}${pay.isPartial ? ` · Abonado: <strong class="text-green">−${formatMoney(pay.pagadoUsd, liveSnap.settings)}</strong>` : ''}</div>
          <div><strong>${pay.isPartial ? 'Resta por pagar:' : 'Monto a pagar:'}</strong> <strong class="text-red">${formatMoney(pay.saldoUsd, liveSnap.settings)}</strong> ${tasaHoy > 0 ? `(${formatBs(pay.saldoUsd, tasaHoy)} @ ${formatRate(tasaHoy)})` : ''}</div>
        </div>
        <label class="field">
          <span>Enlace seguro (token privado)</span>
          <input type="text" readonly value="${escapeHtml(link)}" id="pay-link-copy-input" />
        </label>
        <div class="form-row-2">
          <button type="button" class="btn btn-secondary btn-block" id="btn-copy-sale-paylink">📋 Copiar Link</button>
          <button type="button" class="btn btn-primary btn-block" id="btn-wa-sale-paylink">📲 Enviar por WA</button>
        </div>
      </div>
    `, (sheet) => {
      sheet.querySelector('#btn-copy-sale-paylink')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(link);
          showToast('Link seguro de cobro copiado');
        } catch {
          sheet.querySelector('#pay-link-copy-input')?.select();
          document.execCommand?.('copy');
          showToast('Link copiado');
        }
      });
      sheet.querySelector('#btn-wa-sale-paylink')?.addEventListener('click', () => {
        const msg = buildSaleWhatsAppMessage(s, liveSnap.settings, matchedClient, s.payToken);
        openWhatsAppMessage(matchedClient?.telefono || '', msg);
      });
    });
  };

  container.querySelectorAll('[data-link-sale]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await openSalePaymentLinkModal(btn.dataset.linkSale);
    });
  });

  container.querySelectorAll('[data-dispatch-order]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const snap = store.getSnapshot();
      const ord = (snap.orders || []).find((o) => o.id === btn.dataset.dispatchOrder);
      if (!ord) return;
      const estado = btn.dataset.dispatchEstado === 'Pagado' ? 'Pagado' : 'Pendiente';
      const tasaSold = Number(ord.tasaBCV) || Number(snap.settings?.tasaBCV) || 0;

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
      const rawOrderItems = Array.isArray(ord.items) ? ord.items : [];
      if (rawOrderItems.length === 0) {
        showToast('Este pedido no tiene productos', 'warning');
        return;
      }
      const lineItems = rawOrderItems.map((it) => {
        const cantidad = Number(it.cantidad) || 0;
        const unidad = it.unidad === 'caja' ? 'caja' : 'carton';
        const totalCartones = Number(it.totalCartones) || (unidad === 'caja' ? cantidad * eq.cartonesPorCaja : cantidad);
        const totalHuevos = Math.round(totalCartones * eq.huevosPorCarton);
        const precioUnitario = Number(it.precioUnitario) || 0;
        const subtotal = Math.round((Number(it.subtotal) || (cantidad * precioUnitario)) * 100) / 100;
        return {
          tipoHuevo: it.tipoHuevo,
          unidad,
          cantidad,
          totalCartones: Math.round(totalCartones * 100) / 100,
          totalHuevos,
          precioUnitario,
          subtotal
        };
      });
      const totCart = Math.round(lineItems.reduce((sum, it) => sum + it.totalCartones, 0) * 100) / 100;
      const totHuevos = lineItems.reduce((sum, it) => sum + it.totalHuevos, 0);
      const totVenta = Math.round(lineItems.reduce((sum, it) => sum + it.subtotal, 0) * 100) / 100;
      const isSingle = lineItems.length === 1;
      const tipoResumen = isSingle
        ? lineItems[0].tipoHuevo
        : lineItems.map((it) => it.tipoHuevo).join(' + ');

      await store.addSale({
        fecha: fechaDisp,
        clienteId: matchedClient?.id || null,
        clienteNombre: matchedClient?.nombre || ord.clienteNombre,
        orderId: ord.id,
        items: lineItems,
        tipoHuevo: tipoResumen,
        unidad: isSingle ? lineItems[0].unidad : 'varios',
        cantidad: isSingle ? lineItems[0].cantidad : totCart,
        totalCartones: totCart,
        totalHuevos: totHuevos,
        precioUnitario: isSingle
          ? lineItems[0].precioUnitario
          : (totCart > 0 ? Math.round((totVenta / totCart) * 100) / 100 : 0),
        totalVenta: totVenta,
        tasaBCV: tasaSold,
        totalBs: tasaSold > 0 ? Math.round(totVenta * tasaSold * 100) / 100 : 0,
        tasaCobro: estado === 'Pagado' ? tasaSold : null,
        totalBsCobrado: estado === 'Pagado' && tasaSold > 0 ? Math.round(totVenta * tasaSold * 100) / 100 : null,
        referenciaPago: ord.referenciaPago || '',
        comprobantePago: ord.comprobantePago || '',
        estado,
        fechaCobro: estado === 'Pagado' ? fechaDisp : null,
        notas: ord.notas ? `Pedido web: ${ord.notas}` : 'Pedido desde catálogo web'
      });

      await store.markOrderDispatched(ord.id, estado);
      showToast(`Pedido de ${ord.clienteNombre} despachado como 1 factura (${estado}) y descontado del stock`);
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
    const rate = Number(uiState.saleTasaBCV) || defaultBcv;
    const totalUsd = qty * price;
    const totalEl = container.querySelector('#sale-total-display');
    if (totalEl) totalEl.textContent = formatMoney(totalUsd, settings);
    const totalBsEl = container.querySelector('#sale-total-bs-display');
    if (totalBsEl) totalBsEl.textContent = rate > 0 ? formatBs(totalUsd, rate) : '';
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
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const s = snap.sales.find((x) => x.id === btn.dataset.paySale);
      if (s) openCollectPaymentModal(s, snap);
    });
  });

  container.querySelectorAll('[data-wa-sale]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const snap = store.getSnapshot();
      const s = snap.sales.find((x) => x.id === btn.dataset.waSale);
      if (!s) return;
      const pay = getSalePaymentSummary(s);
      const matchedClient = clientesConSaldo.find((c) => c.id === s.clienteId || c.nombre === s.clienteNombre);
      if (pay.isPaid || (s.payToken && String(s.payToken).length >= 16)) {
        const msg = buildSaleWhatsAppMessage(s, snap.settings, matchedClient, s.payToken);
        openWhatsAppMessage(matchedClient?.telefono || '', msg);
      } else {
        await openSalePaymentLinkModal(s.id);
      }
    });
  });

  const openDebtorShareModal = async (debtor) => {
    if (!debtor) return;
    const ensured = await store.ensureClientPayToken(debtor);
    const liveSnap = store.getSnapshot();
    const token = ensured?.payToken || '';
    const link = buildPaymentLinkUrl({ token });
    const tasaHoy = Number(liveSnap.settings?.tasaBCV) || 0;
    const msg = buildDebtorWhatsAppMessage(debtor, liveSnap.settings, token);
    openModal(`📲 Cobrar a ${debtor.nombre}`, `
      <div class="list-stack">
        <p class="small muted">Enlace seguro actualizado con las ventas pendientes y abonos aprobados. No expone datos personales en la URL.</p>
        <div class="sync-info-box">
          <div><strong>Saldo total restante:</strong> <strong class="text-red">${formatMoney(debtor.saldoPendiente, liveSnap.settings)}</strong> ${tasaHoy > 0 ? `(${formatBs(debtor.saldoPendiente, tasaHoy)} @ ${formatRate(tasaHoy)})` : ''}</div>
        </div>
        <label class="field">
          <span>Enlace seguro (token privado)</span>
          <input type="text" readonly value="${escapeHtml(link)}" id="debtor-link-copy-input" />
        </label>
        <div class="form-row-2">
          <button type="button" class="btn btn-secondary btn-block" id="btn-copy-debtor-link">📋 Copiar Link</button>
          <button type="button" class="btn btn-primary btn-block" id="btn-wa-debtor-send">📲 Enviar por WA</button>
        </div>
      </div>
    `, (sheet) => {
      sheet.querySelector('#btn-copy-debtor-link')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(link);
          showToast('Link seguro de cobro copiado');
        } catch {
          sheet.querySelector('#debtor-link-copy-input')?.select();
          document.execCommand?.('copy');
          showToast('Link copiado');
        }
      });
      sheet.querySelector('#btn-wa-debtor-send')?.addEventListener('click', () => {
        openWhatsAppMessage(debtor.telefono || ensured?.telefono || '', msg);
      });
    });
  };

  container.querySelectorAll('[data-wa-debtor]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const debtor = clientesConSaldo.find((c) => c.id === btn.dataset.waDebtor);
      if (!debtor) return;
      if (debtor.payToken && String(debtor.payToken).length >= 16) {
        openWhatsAppMessage(debtor.telefono || '', buildDebtorWhatsAppMessage(debtor, store.getSnapshot().settings, debtor.payToken));
      } else {
        await openDebtorShareModal(debtor);
      }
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
      const activity = store.getClientActivityMatches(c);
      const totalActivity = activity.sales.length + activity.orders.length + activity.paymentReports.length;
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
            ${c.ventas.map((v) => {
              const pay = getSalePaymentSummary(v);
              const badgeTxt = pay.isPaid ? 'Pagado' : (pay.isPartial ? `Parcial · Resta ${formatMoney(pay.saldoUsd, settings)}` : 'Pendiente');
              return `
              <div class="list-item">
                <div class="list-item-main">
                  <div class="list-title">
                    <strong>${formatShortDateES(v.fecha)}</strong> · ${escapeHtml(formatSaleItemsSummary(v))}
                    <span class="badge ${pay.isPaid ? 'badge-green' : 'badge-amber'}">${badgeTxt}</span>
                  </div>
                  <div class="list-sub">
                    Total: <strong>${formatMoney(pay.totalUsd, settings)}</strong>
                    ${pay.isPartial ? ` · Abonado: <strong class="text-green">${formatMoney(pay.pagadoUsd, settings)}</strong> · Resta: <strong class="text-red">${formatMoney(pay.saldoUsd, settings)}</strong>` : ''}
                    ${v.fechaCobro ? ` · Últ. cobro ${formatShortDateES(v.fechaCobro)}` : ''}
                  </div>
                </div>
                ${!pay.isPaid ? `
                  <div class="list-actions">
                    <button type="button" class="btn btn-pay btn-sm" data-modal-pay="${escapeHtml(v.id)}">${pay.isPartial ? '💰 Abonar' : '💰 Pagar'}</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-modal-link="${escapeHtml(v.id)}" title="Link seguro">🔗</button>
                  </div>
                ` : ''}
              </div>
              `;
            }).join('')}
          </div>
        `}
        ${totalActivity > 0 ? `
          <div class="sync-info-box mt-sm" style="border-color:#FCA5A5;background:#FEF2F2;">
            <div class="small">
              <strong>🧹 Registros asociados:</strong> ${activity.sales.length} venta(s), ${activity.orders.length} pedido(s), ${activity.paymentReports.length} reporte(s) de pago.
            </div>
            <button type="button" class="btn btn-ghost-danger btn-sm btn-block mt-xs" id="btn-purge-client-records">
              🧹 Borrar pruebas / registros de ${escapeHtml(c.nombre)}
            </button>
          </div>
        ` : ''}
      `, (sheet) => {
        sheet.querySelectorAll('[data-modal-pay]').forEach((pbtn) => {
          pbtn.addEventListener('click', () => {
            const snap = store.getSnapshot();
            const sale = snap.sales.find((s) => s.id === pbtn.dataset.modalPay);
            closeModal();
            if (sale) openCollectPaymentModal(sale, snap);
          });
        });
        sheet.querySelectorAll('[data-modal-link]').forEach((lbtn) => {
          lbtn.addEventListener('click', async () => {
            closeModal();
            await openSalePaymentLinkModal(lbtn.dataset.modalLink);
          });
        });
        sheet.querySelector('#btn-purge-client-records')?.addEventListener('click', async () => {
          const msg = `¿Eliminar TODOS los registros asociados a "${c.nombre}"?\n\n` +
            `• ${activity.sales.length} venta(s) (los huevos volverán al stock)\n` +
            `• ${activity.orders.length} pedido(s)\n` +
            `• ${activity.paymentReports.length} reporte(s) de pago / cobros\n\n` +
            `La ficha del cliente se conservará para nuevas pruebas y no se tocarán otros registros.`;
          if (!confirm(msg)) return;
          const res = await store.purgeClientActivity(c, { deleteClient: false });
          closeModal();
          showToast(
            `Limpieza lista: ${res.deletedSales} venta(s), ${res.deletedOrders} pedido(s), ${res.deletedPaymentReports} reporte(s) eliminados`
          );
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
  const rateReport = calculateRateLinesReport(state);
  if (!uiState.cajaPeriod) uiState.cajaPeriod = 'dia';
  const caja = calculateCajaSummary(state, uiState.cajaPeriod, todayISO);
  const agingSummary = getAgingSummaryBuckets(state.sales || [], todayISO);
  if (!uiState.rateReportView) uiState.rateReportView = 'fecha'; // 'fecha' | 'tasa'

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
          <small>${cf.totalCobradoBs > 0 ? `${formatBsAmount(cf.totalCobradoBs)} (hist. tasa día) · ` : ''}${cf.ventasCobradasCount} cobro(s) en período</small>
          ${uiState.finPeriodType !== 'todo' && cf.totalCobradoHistorico > cf.totalCobrado ? `
            <small class="muted">Acumulado histórico: <strong>${formatMoney(cf.totalCobradoHistorico, settings)}</strong> (${formatBsAmount(cf.totalCobradoBsHistorico)})</small>
          ` : ''}
        </div>

        <div class="fin-card fin-amber">
          <span class="fin-label">⏳ Cuánto me deben (Tasa hoy)</span>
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
          ${cf.totalPorPagar > 0 ? `<small class="text-amber">Por pagar (crédito): <strong>${formatMoney(cf.totalPorPagar, settings)}</strong></small>` : ''}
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

    <section class="card">
      <div class="card-head">
        <div>
          <h3>🧮 Cierre de Caja por Método de Pago</h3>
          <p class="muted small">${escapeHtml(caja.period.label)} · Cuadra banco vs. efectivo</p>
        </div>
        <div class="segmented-pills three-cols" style="min-width:190px;">
          <button type="button" class="seg-btn ${uiState.cajaPeriod === 'dia' ? 'active' : ''}" data-caja-period="dia"><strong>Hoy</strong></button>
          <button type="button" class="seg-btn ${uiState.cajaPeriod === 'semana' ? 'active' : ''}" data-caja-period="semana"><strong>Sem.</strong></button>
          <button type="button" class="seg-btn ${uiState.cajaPeriod === 'mes' ? 'active' : ''}" data-caja-period="mes"><strong>Mes</strong></button>
        </div>
      </div>
      <div class="kpi-strip-2 mb-xs">
        <div class="kpi-mini kpi-green">
          <span class="muted small">Entradas − Salidas</span>
          <strong>${formatMoney(caja.netoUsd, settings)}</strong>
          <small>Cobrado: ${formatMoney(caja.totalIngresosUsd, settings)} · Pagado: ${formatMoney(caja.totalEgresosUsd, settings)}</small>
        </div>
        <div class="kpi-mini">
          <span class="muted small">Neto en Bs. (hist.)</span>
          <strong>${formatBsAmount(caja.netoBs)}</strong>
          <small>${caja.totalPorPagar > 0 ? `Por pagar: ${formatMoney(caja.totalPorPagar, settings)}` : 'Sin deudas a proveedores'}</small>
        </div>
      </div>
      ${caja.byMethod.length === 0 ? `
        <p class="muted small">Sin movimientos de caja en este corte.</p>
      ` : `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Método</th>
                <th class="text-right">Ingresos</th>
                <th class="text-right">Egresos</th>
                <th class="text-right">Neto USD</th>
                <th class="text-right">Neto Bs.</th>
              </tr>
            </thead>
            <tbody>
              ${caja.byMethod.map((b) => `
                <tr>
                  <td><strong>${escapeHtml(b.metodo)}</strong> <small class="muted">(${b.count})</small></td>
                  <td class="text-right text-green small">${formatMoney(b.ingresosUsd, settings)}</td>
                  <td class="text-right text-red small">${formatMoney(b.egresosUsd, settings)}</td>
                  <td class="text-right ${b.netoUsd >= 0 ? 'text-green' : 'text-red'}"><strong>${formatMoney(b.netoUsd, settings)}</strong></td>
                  <td class="text-right small">${formatBsAmount(b.netoBs)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>

    ${cf.deudores.length > 0 ? `
      <section class="card">
        <div class="card-head">
          <h3>🧾 Lista de Deudores Activos (Antigüedad)</h3>
          <span class="badge badge-amber">${formatMoney(cf.totalPorCobrarGlobal, settings)}</span>
        </div>
        <div class="aging-grid mb-sm">
          ${Object.values(agingSummary.buckets).map((b) => `
            <div class="aging-box">
              <span class="badge ${b.cls}">${escapeHtml(b.label)}</span>
              <strong class="aging-amount">${formatMoney(b.usd, settings)}</strong>
              <span class="small muted">${b.count} fact.</span>
            </div>
          `).join('')}
        </div>
        <div class="list-stack">
          ${cf.deudores.map((d) => {
            const ag = getDebtorAgingSummary(d, todayISO);
            return `
            <div class="list-item debtor-item">
              <div class="list-item-main">
                <div class="list-title">
                  <strong>${escapeHtml(d.nombre)}</strong>
                  <span class="badge ${ag.badgeClass}">${escapeHtml(ag.label)}</span>
                </div>
                <div class="debtor-amount-row">
                  <strong class="text-red">${formatMoney(d.saldoPendiente, settings)}</strong>
                  ${settings.tasaBCV ? `<span class="small muted">(${formatBs(d.saldoPendiente, settings.tasaBCV)})</span>` : ''}
                </div>
                <div class="list-sub">${d.pendientesCount} factura(s) pendiente(s)${ag.oldestFecha ? ` · Desde ${formatShortDateES(ag.oldestFecha)}` : ''}${d.telefono ? ` · 📱 ${escapeHtml(d.telefono)}` : ''}</div>
              </div>
              <div class="list-actions debtor-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-stmt-fin-debtor="${escapeHtml(d.id)}" title="Imprimir estado de cuenta PDF">📄 PDF</button>
                <button type="button" class="btn btn-secondary btn-sm" data-wa-fin-debtor="${escapeHtml(d.id)}" title="Enviar estado de cuenta por WhatsApp">📲 WA</button>
                <button type="button" class="btn btn-pay btn-sm" data-pay-debtor="${escapeHtml(d.id)}">💰 Cobrar 1ra</button>
              </div>
            </div>
            `;
          }).join('')}
        </div>
      </section>
    ` : ''}

    ${cf.cuentasPorPagar.length > 0 ? `
      <section class="card">
        <div class="card-head">
          <h3>📤 Cuentas por Pagar (Proveedores)</h3>
          <span class="badge badge-red">${formatMoney(cf.totalPorPagar, settings)}</span>
        </div>
        <div class="list-stack">
          ${cf.cuentasPorPagar.map((e) => `
            <div class="list-item">
              <div class="list-item-main">
                <div class="list-title">
                  <span class="badge badge-neutral">${escapeHtml(e.categoria)}</span>
                  <strong>${escapeHtml(e.descripcion || e.categoria)}</strong>
                  <span class="text-red"><strong>${formatMoney(e.total, settings)}</strong></span>
                </div>
                <div class="list-sub">
                  Fecha: ${formatShortDateES(e.fecha)}${e.fechaVencimiento ? ` · Vence: <strong class="${e.fechaVencimiento < todayISO ? 'text-red' : ''}">${formatShortDateES(e.fechaVencimiento)}</strong>` : ''}
                </div>
              </div>
              <div class="list-actions">
                <button type="button" class="btn btn-pay btn-sm" data-pay-fin-exp="${escapeHtml(e.id)}">💰 Pagar</button>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}

    <section class="card">
      <div class="card-head">
        <h3>📋 Movimientos del Período (con Tasas)</h3>
        <span class="small muted">Cada movimiento conserva su tasa, USD y Bs. de ese momento</span>
      </div>
      ${cf.movimientos.length === 0 ? `
        <p class="empty-state">No hay cobros ni gastos registrados en este período.</p>
      ` : `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Tipo</th>
                <th>Detalle</th>
                <th class="text-right">Tasa (Bs./USD)</th>
                <th class="text-right">USD</th>
                <th class="text-right">Bs. (ese día)</th>
              </tr>
            </thead>
            <tbody>
              ${cf.movimientos.map((m) => `
                <tr>
                  <td>${formatShortDateES(m.fecha)}</td>
                  <td><span class="badge ${m.tipo === 'Ingreso' ? 'badge-green' : 'badge-neutral'}">${escapeHtml(m.categoria)}</span></td>
                  <td class="small">
                    ${escapeHtml(m.detalle)}
                    ${m.metodoPago ? ` <span class="badge badge-neutral">${escapeHtml(m.metodoPago)}</span>` : ''}
                    ${m.referenciaPago ? ` <span class="badge badge-neutral">Ref: ${escapeHtml(m.referenciaPago)}</span>` : ''}
                  </td>
                  <td class="text-right small">${m.tasa > 0 ? `${formatRate(m.tasa)}${m.exactRate ? '' : ' *'}` : '—'}</td>
                  <td class="text-right ${m.monto >= 0 ? 'text-green' : 'text-red'}"><strong>${formatMoney(m.monto, settings)}</strong></td>
                  <td class="text-right small ${m.totalBs >= 0 ? 'text-green' : 'text-red'}">${m.tasa > 0 ? formatBsAmount(m.totalBs) : '—'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <p class="small muted mt-xs">* Movimientos anteriores sin tasa congelada usan la tasa histórica más cercana o la tasa actual como referencia.</p>
      `}
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>💱 Reporte por Líneas de Tasas (Histórico)</h3>
          <p class="muted small">Compara cuánto cobraste, vendiste y gastaste a cada tasa del día vs la tasa actual (${formatRate(rateReport.tasaHoy)})</p>
        </div>
        <div class="segmented-pills two-cols" style="min-width:210px;">
          <button type="button" class="seg-btn ${uiState.rateReportView === 'fecha' ? 'active' : ''}" data-rate-view="fecha"><strong>Por Fecha y Tasa</strong></button>
          <button type="button" class="seg-btn ${uiState.rateReportView === 'tasa' ? 'active' : ''}" data-rate-view="tasa"><strong>Por Tasa</strong></button>
        </div>
      </div>

      ${rateReport.lines.length === 0 ? `
        <p class="empty-state">Registra ventas, cobros o gastos para ver las líneas de tasas históricas.</p>
      ` : `
        <div class="cost-breakdown-grid mb-sm">
          <div class="cost-pill">
            <span>Total Cobrado USD</span>
            <strong class="text-green">${formatMoney(rateReport.totals.totalCobradoUsd, settings)}</strong>
          </div>
          <div class="cost-pill">
            <span>Cobrado Bs. (Hist. Real)</span>
            <strong>${formatBsAmount(rateReport.totals.totalCobradoBs)}</strong>
          </div>
          <div class="cost-pill">
            <span>Equiv. a Tasa Hoy</span>
            <strong>${formatBsAmount(rateReport.totals.totalCobradoEquivHoyBs)}</strong>
          </div>
          <div class="cost-pill">
            <span>Dif. Cambiaria vs Hoy</span>
            <strong class="${rateReport.totals.diferenciaVsHoyBs >= 0 ? 'text-green' : 'text-red'}">${rateReport.totals.diferenciaVsHoyBs >= 0 ? '+' : ''}${formatBsAmount(rateReport.totals.diferenciaVsHoyBs)}</strong>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${uiState.rateReportView === 'tasa' ? 'Tasa (Bs./USD)' : 'Fecha'}</th>
                ${uiState.rateReportView === 'tasa' ? '<th>Días</th>' : '<th class="text-right">Tasa (Bs./USD)</th>'}
                <th class="text-right">Vendido</th>
                <th class="text-right">Cobrado USD</th>
                <th class="text-right">Cobrado Bs. (día)</th>
                <th class="text-right">Egresos USD / Bs.</th>
                <th class="text-right">Dif. vs Hoy (Bs.)</th>
              </tr>
            </thead>
            <tbody>
              ${(uiState.rateReportView === 'tasa' ? rateReport.byRateTier : rateReport.lines).map((l) => `
                <tr>
                  <td><strong>${uiState.rateReportView === 'tasa' ? formatRate(l.tasa) : formatShortDateES(l.fecha)}</strong></td>
                  ${uiState.rateReportView === 'tasa'
                    ? `<td class="small">${l.fechasCount} día(s)</td>`
                    : `<td class="text-right"><strong>${formatRate(l.tasa)}</strong></td>`
                  }
                  <td class="text-right small">${l.vendidoUsd > 0 ? `${formatMoney(l.vendidoUsd, settings)}<br><span class="muted">${formatBsAmount(l.vendidoBs)}</span>` : '—'}</td>
                  <td class="text-right text-green"><strong>${l.cobradoUsd > 0 ? formatMoney(l.cobradoUsd, settings) : '—'}</strong></td>
                  <td class="text-right small">${l.cobradoBs > 0 ? `<strong>${formatBsAmount(l.cobradoBs)}</strong>` : '—'}</td>
                  <td class="text-right small text-red">${l.gastadoUsd > 0 ? `${formatMoney(l.gastadoUsd, settings)}<br><span class="muted">${formatBsAmount(l.gastadoBs)}</span>` : '—'}</td>
                  <td class="text-right small ${l.diferenciaVsHoyBs >= 0 ? 'text-green' : 'text-red'}">${l.cobradoUsd > 0 ? `${l.diferenciaVsHoyBs >= 0 ? '+' : ''}${formatBsAmount(l.diferenciaVsHoyBs)}` : '—'}</td>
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

  container.querySelectorAll('[data-rate-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.rateReportView = btn.dataset.rateView === 'tasa' ? 'tasa' : 'fecha';
      renderFinanzasView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelectorAll('[data-pay-debtor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const debtor = cf.deudores.find((d) => d.id === btn.dataset.payDebtor);
      const firstPending = debtor?.ventas?.find((v) => !getSalePaymentSummary(v).isPaid);
      if (firstPending) {
        const liveSale = snap.sales.find((s) => s.id === firstPending.id) || firstPending;
        openCollectPaymentModal(liveSale, snap);
      }
    });
  });

  container.querySelectorAll('[data-caja-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.cajaPeriod = btn.dataset.cajaPeriod;
      renderFinanzasView(container, store.getSnapshot(), uiState);
    });
  });

  container.querySelectorAll('[data-stmt-fin-debtor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snap = store.getSnapshot();
      const debtor = cf.deudores.find((d) => d.id === btn.dataset.stmtFinDebtor);
      if (debtor) openClientStatementModal(debtor, snap);
    });
  });

  container.querySelectorAll('[data-pay-fin-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = store.getSnapshot().expenses.find((x) => x.id === btn.dataset.payFinExp);
      if (!target) return;
      openModal(`Pagar: ${target.descripcion || target.categoria}`, `
        <form id="modal-fin-pay-exp-form" class="modal-form">
          <div class="sync-info-box">
            <div><strong>${escapeHtml(target.descripcion || target.categoria)}</strong></div>
            <div class="small">Monto a pagar: <strong class="text-red">${formatMoney(target.total, settings)}</strong></div>
          </div>
          <label class="field">
            <span>Fecha de pago</span>
            <input type="date" id="mfpe-fecha" value="${getTodayISO()}" required />
          </label>
          <label class="field">
            <span>Método de pago</span>
            <select id="mfpe-metodo">
              ${PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>Referencia (opcional)</span>
            <input type="text" id="mfpe-ref" placeholder="Ej: 00123456" />
          </label>
          <button type="submit" class="btn btn-pay btn-lg btn-block">✅ Confirmar Pago</button>
        </form>
      `, (sheet) => {
        sheet.querySelector('#modal-fin-pay-exp-form')?.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          await store.markExpensePaid(target.id, {
            fechaPago: sheet.querySelector('#mfpe-fecha').value || getTodayISO(),
            metodoPago: sheet.querySelector('#mfpe-metodo').value || 'Pago Móvil',
            referenciaPago: sheet.querySelector('#mfpe-ref').value.trim()
          });
          closeModal();
          showToast('Cuenta por pagar marcada como pagada');
        });
      });
    });
  });

  container.querySelectorAll('[data-wa-fin-debtor]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const debtor = cf.deudores.find((d) => d.id === btn.dataset.waFinDebtor);
      if (!debtor) return;
      const ensured = await store.ensureClientPayToken(debtor);
      const liveSnap = store.getSnapshot();
      const token = ensured?.payToken || debtor.payToken || '';
      openWhatsAppMessage(debtor.telefono || ensured?.telefono || '', buildDebtorWhatsAppMessage(debtor, liveSnap.settings, token));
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
