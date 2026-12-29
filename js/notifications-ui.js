import { store, getSalePaymentSummary, PAYMENT_METHODS } from './store.js';
import { FARM_ID } from './firebase-config.js';
import { formatShortDateES, getTodayISO, getSanidadAlerts, getDebtAgingInfo } from './calculations.js';
import {
  escapeHtml,
  formatMoney,
  formatBs,
  formatBsAmount,
  formatRate,
  openModal,
  closeModal,
  showToast
} from './ui-helpers.js';

const SEEN_NOTIF_KEY = 'avicola_costa_seen_notif_v1';
let initializedSnapshot = false;
const alertedIds = new Set();

function showSystemNotification(title, body, tag = 'avicola-alert') {
  try {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
      return;
    }
    const opts = {
      body,
      tag,
      icon: './assets/icons/icon-192.png',
      badge: './assets/icons/icon-192.png'
    };
    if ('serviceWorker' in navigator && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, opts))
        .catch(() => {
          try { new Notification(title, opts); } catch { /* ignore */ }
        });
    } else {
      new Notification(title, opts);
    }
  } catch {
    // ignore
  }
}

function loadSeenIds() {
  try {
    const raw = localStorage.getItem(SEEN_NOTIF_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveSeenIds(set) {
  try {
    localStorage.setItem(SEEN_NOTIF_KEY, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // ignore
  }
}

function playSoftNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.11);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // ignore autoplay restriction
  }
}

export function getPendingNotifications(state) {
  const newOrders = (state?.orders || [])
    .filter((o) => o.estado === 'Nuevo')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const pendingPayments = (state?.paymentReports || [])
    .filter((p) => p.estado === 'Pendiente')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const todayISO = getTodayISO();
  const sanidadAlerts = getSanidadAlerts(state?.sanidadLogs || [], todayISO);
  const overdueSales = (state?.sales || []).filter((s) => {
    const p = getSalePaymentSummary(s);
    if (p.isPaid) return false;
    return getDebtAgingInfo(s, todayISO).isOverdue;
  });
  return {
    newOrders,
    pendingPayments,
    sanidadAlerts,
    overdueSales,
    totalCount: newOrders.length + pendingPayments.length + sanidadAlerts.filter((a) => a.diasRestantes <= 0).length
  };
}

export function checkAndNotifyNewIncoming(state) {
  const { newOrders, pendingPayments } = getPendingNotifications(state);
  const seen = loadSeenIds();

  if (!initializedSnapshot) {
    initializedSnapshot = true;
    // Seed existing items on initial load so we only chime for newly arriving ones,
    // while keeping their count badge visible in the header bell.
    newOrders.forEach((o) => alertedIds.add(o.id));
    pendingPayments.forEach((p) => alertedIds.add(p.id));
    return;
  }

  let freshPayment = null;
  let freshOrder = null;

  for (const p of pendingPayments) {
    if (!alertedIds.has(p.id) && !seen.has(p.id)) {
      alertedIds.add(p.id);
      if (!freshPayment) freshPayment = p;
    }
  }
  for (const o of newOrders) {
    if (!alertedIds.has(o.id) && !seen.has(o.id)) {
      alertedIds.add(o.id);
      if (!freshOrder) freshOrder = o;
    }
  }

  if (freshPayment) {
    playSoftNotificationChime();
    const refTxt = freshPayment.referenciaPago ? ` · Ref: ${freshPayment.referenciaPago}` : '';
    const msg = `💳 ¡Llegó un pago de ${freshPayment.clienteNombre}! $${Number(freshPayment.montoUsd || 0).toFixed(2)}${refTxt}`;
    showToast(msg, 'success');
    showSystemNotification('Nuevo pago reportado', msg, `pay-${freshPayment.id}`);
  } else if (freshOrder) {
    playSoftNotificationChime();
    const refTxt = freshOrder.referenciaPago ? ` · Ref: ${freshOrder.referenciaPago}` : '';
    const msg = `🛍️ ¡Nuevo pedido de ${freshOrder.clienteNombre}! $${Number(freshOrder.totalVenta || 0).toFixed(2)}${refTxt}`;
    showToast(msg, 'warning');
    showSystemNotification('Nuevo pedido recibido', msg, `ord-${freshOrder.id}`);
  }
}

export function openProofViewerModal(title, dataUrl, metaText = '') {
  if (!dataUrl) return;
  openModal(title || 'Comprobante de Pago', `
    <div class="list-stack" style="align-items:center;">
      ${metaText ? `<div class="sync-info-box" style="width:100%;">${metaText}</div>` : ''}
      <div class="proof-full-wrap">
        <img src="${dataUrl}" alt="Comprobante de pago" class="proof-full-img" />
      </div>
      <a href="${dataUrl}" download="comprobante-pago.jpg" class="btn btn-secondary btn-block">⬇️ Descargar imagen</a>
    </div>
  `);
}

export function buildSecurePaymentUrl(token) {
  const clean = String(token || '').trim();
  const origin = typeof window !== 'undefined' && window.location?.origin?.startsWith('http')
    ? window.location.origin
    : 'https://avicola-leo.vercel.app';
  const url = new URL('/pedir.html', origin);
  if (clean) url.searchParams.set('p', clean);
  if (FARM_ID && FARM_ID !== 'avicola-leo') {
    url.searchParams.set('farm', FARM_ID);
  }
  return url.toString();
}

function getActivePagoMovilLinesForShare(settings) {
  const pm = settings?.pagoMovil;
  if (!pm || pm.activo === false) return [];
  const banco = String(pm.banco || '').trim();
  const cedula = String(pm.cedula || '').trim();
  const telefono = String(pm.telefono || '').trim();
  if (!banco && !cedula && !telefono) return [];
  return [
    '',
    '💳 *Datos Pago Móvil:*',
    banco ? `• Banco: ${banco}` : '',
    cedula ? `• Cédula: ${cedula}` : '',
    telefono ? `• Teléfono: ${telefono}` : ''
  ].filter(Boolean);
}

function normalizeWaPhoneLocal(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 11) return `58${digits.slice(1)}`;
  return digits;
}

export function openRemainingBalanceShareModal({
  title = '✅ Abono Aprobado — Saldo Restante',
  clienteNombre = 'Cliente',
  clienteTelefono = '',
  resumen = '',
  totalVentaUsd = 0,
  pagadoAcumuladoUsd = 0,
  montoAbonoUsd = 0,
  tasaAbono = 0,
  saldoRestanteUsd = 0,
  payToken = '',
  settings = {}
} = {}) {
  const tasaHoy = Number(settings?.tasaBCV) || Number(tasaAbono) || 0;
  const link = payToken ? buildSecurePaymentUrl(payToken) : '';
  const msg = [
    `🥚 *${settings?.nombreGranja || 'Granja Avícola La Costa'}*`,
    `Hola ${clienteNombre}, confirmamos tu abono ✅`,
    resumen ? `• Pedido: ${resumen}` : '',
    totalVentaUsd > 0 ? `• Total del pedido: ${formatMoney(totalVentaUsd, settings)}` : '',
    montoAbonoUsd > 0 ? `• Abono aprobado: *${formatMoney(montoAbonoUsd, settings)}*${tasaAbono > 0 ? ` (${formatBs(montoAbonoUsd, tasaAbono)})` : ''}` : '',
    pagadoAcumuladoUsd > 0 ? `• Total abonado: ${formatMoney(pagadoAcumuladoUsd, settings)}` : '',
    `• *Saldo restante por pagar: ${formatMoney(saldoRestanteUsd, settings)}*${tasaHoy > 0 ? ` (${formatBs(saldoRestanteUsd, tasaHoy)})` : ''}`,
    ...getActivePagoMovilLinesForShare(settings),
    ...(link ? ['', `🔗 *Enlace seguro para reportar el pago restante:*`, link] : []),
    `¡Muchas gracias!`
  ].filter(Boolean).join('\n');

  openModal(title, `
    <div class="list-stack">
      <div class="sync-info-box" style="background:#ECFDF5;border-color:#A7F3D0;">
        <div class="text-green"><strong>✅ Abono aprobado:</strong> ${formatMoney(montoAbonoUsd, settings)}${tasaAbono > 0 ? ` (${formatBs(montoAbonoUsd, tasaAbono)})` : ''}</div>
        ${totalVentaUsd > 0 ? `<div class="small">Total pedido: ${formatMoney(totalVentaUsd, settings)} · Acumulado pagado: ${formatMoney(pagadoAcumuladoUsd, settings)}</div>` : ''}
      </div>
      <div class="live-summary-bar">
        <div>
          <span class="muted small">Resta por cobrar</span>
          <strong class="text-red">${formatMoney(saldoRestanteUsd, settings)}</strong>
        </div>
        <div class="text-right">
          <span class="muted small">${tasaHoy > 0 ? 'Equivalente en Bs.' : 'Moneda'}</span>
          <strong>${tasaHoy > 0 ? formatBs(saldoRestanteUsd, tasaHoy) : 'USD'}</strong>
        </div>
      </div>
      ${link ? `
        <label class="field">
          <span>Enlace seguro actualizado (datos protegidos)</span>
          <input type="text" readonly value="${escapeHtml(link)}" id="rem-link-input" />
        </label>
        <div class="form-row-2">
          <button type="button" class="btn btn-secondary btn-block" id="btn-copy-rem-link">📋 Copiar Link</button>
          <button type="button" class="btn btn-primary btn-block" id="btn-wa-rem-link">📲 Enviar Cobro WA</button>
        </div>
      ` : ''}
      <button type="button" class="btn btn-secondary btn-block" id="btn-close-rem-modal">Cerrar</button>
    </div>
  `, (sheet) => {
    sheet.querySelector('#btn-copy-rem-link')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(link);
        showToast('Enlace seguro del saldo restante copiado');
      } catch {
        sheet.querySelector('#rem-link-input')?.select();
        document.execCommand?.('copy');
        showToast('Enlace copiado');
      }
    });
    sheet.querySelector('#btn-wa-rem-link')?.addEventListener('click', () => {
      const phone = normalizeWaPhoneLocal(clienteTelefono);
      const encoded = encodeURIComponent(msg);
      const waUrl = phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
      window.open(waUrl, '_blank', 'noopener');
    });
    sheet.querySelector('#btn-close-rem-modal')?.addEventListener('click', () => closeModal());
  });
}

export function openConfirmPaymentReportModal(report, state) {
  if (!report) return;
  const { settings, sales = [], clients = [] } = state;
  const matchedSale = report.saleId ? sales.find((s) => s.id === report.saleId) : null;
  const matchedClient = report.clienteId
    ? clients.find((c) => c.id === report.clienteId)
    : (matchedSale?.clienteId ? clients.find((c) => c.id === matchedSale.clienteId) : null);

  let totalRefUsd = Number(report.saldoAntesUsd) || Number(report.montoUsd) || 0;
  let pagadoAntesUsd = 0;
  let saldoActualUsd = Number(report.montoUsd) || 0;
  if (matchedSale) {
    const sum = getSalePaymentSummary(matchedSale);
    totalRefUsd = sum.totalUsd;
    pagadoAntesUsd = sum.pagadoUsd;
    saldoActualUsd = sum.saldoUsd;
  } else if (matchedClient) {
    const pendingSales = sales.filter((s) => {
      const sum = getSalePaymentSummary(s);
      if (sum.isPaid) return false;
      return s.clienteId === matchedClient.id || String(s.clienteNombre || '').toLowerCase() === String(matchedClient.nombre || '').toLowerCase();
    });
    totalRefUsd = Math.round(pendingSales.reduce((acc, s) => acc + getSalePaymentSummary(s).totalUsd, 0) * 100) / 100;
    pagadoAntesUsd = Math.round(pendingSales.reduce((acc, s) => acc + getSalePaymentSummary(s).pagadoUsd, 0) * 100) / 100;
    saldoActualUsd = Math.round(pendingSales.reduce((acc, s) => acc + getSalePaymentSummary(s).saldoUsd, 0) * 100) / 100;
  }

  const defaultMonto = saldoActualUsd > 0
    ? Math.round(Math.min(saldoActualUsd, Number(report.montoUsd) || saldoActualUsd) * 100) / 100
    : Math.round((Number(report.montoUsd) || 0) * 100) / 100;
  const defaultRate = Math.round((Number(settings?.tasaBCV) || Number(report.tasaBCV) || 0) * 100) / 100;
  const todayISO = getTodayISO();
  const payDateDefault = report.fecha || todayISO;
  const initRem = Math.round(Math.max(0, saldoActualUsd - defaultMonto) * 100) / 100;

  openModal(`Aprobar Pago — ${report.clienteNombre || 'Cliente'}`, `
    <form id="modal-confirm-rep-form" class="modal-form">
      <div class="sync-info-box">
        <div><strong>${escapeHtml(report.clienteNombre || 'Cliente')}</strong>${report.saleResumen ? ` · ${escapeHtml(report.saleResumen)}` : ''}</div>
        <div class="small">Total pedido: <strong>${formatMoney(totalRefUsd, settings)}</strong>${pagadoAntesUsd > 0 ? ` · Ya abonado: <strong class="text-green">${formatMoney(pagadoAntesUsd, settings)}</strong>` : ''}</div>
        <div class="small">Saldo pendiente actual: <strong class="text-red">${formatMoney(saldoActualUsd, settings)}</strong>${defaultRate > 0 ? ` (${formatBs(saldoActualUsd, defaultRate)} @ ${formatRate(defaultRate)})` : ''}</div>
        ${report.referenciaPago ? `<div class="small">Ref. reportada: <strong>${escapeHtml(report.referenciaPago)}</strong></div>` : ''}
        ${report.tasaBCV > 0 && Math.abs(report.tasaBCV - defaultRate) >= 0.01 ? `<div class="small muted">Tasa cuando el cliente reportó: ${formatRate(report.tasaBCV)}</div>` : ''}
      </div>

      ${report.comprobantePago ? `
        <button type="button" class="btn btn-secondary btn-sm btn-block" id="mcr-view-proof">🖼️ Ver foto del comprobante</button>
      ` : ''}

      <label class="field">
        <span>Monto a aprobar (USD) ${saldoActualUsd > 0 ? `(máx. ${formatMoney(saldoActualUsd, settings)})` : ''}</span>
        <input type="number" id="mcr-monto" min="0.01" ${saldoActualUsd > 0 ? `max="${saldoActualUsd.toFixed(2)}"` : ''} step="0.01" inputmode="decimal" value="${defaultMonto}" required />
      </label>

      <div class="form-row-2">
        <label class="field">
          <span>Fecha de aprobación</span>
          <input type="date" id="mcr-fecha" value="${escapeHtml(payDateDefault)}" required />
        </label>
        <label class="field">
          <span>Tasa del día (Bs. / USD)</span>
          <input type="number" id="mcr-tasa" min="0.01" step="any" inputmode="decimal" value="${defaultRate}" required />
        </label>
      </div>

      <div class="live-summary-bar">
        <div>
          <span class="muted small">Monto en Bs.</span>
          <strong id="mcr-bs-out">${formatBs(defaultMonto, defaultRate)}</strong>
        </div>
        <div class="text-right">
          <span class="muted small" id="mcr-status-lbl">${initRem > 0.009 ? '🟡 Pago parcial — Restará' : '✅ Liquida venta'}</span>
          <strong id="mcr-rem-out" class="${initRem > 0.009 ? 'text-amber' : 'text-green'}">${formatMoney(initRem, settings)}${defaultRate > 0 && initRem > 0.009 ? ` (${formatBs(initRem, defaultRate)})` : ''}</strong>
        </div>
      </div>

      <div class="form-row-2">
        <label class="field">
          <span>Método de pago</span>
          <select id="mcr-metodo">
            ${PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m)}" ${m === 'Pago Móvil' ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>Referencia</span>
          <input type="text" id="mcr-ref" maxlength="60" value="${escapeHtml(report.referenciaPago || '')}" placeholder="Ej: 00458912" />
        </label>
      </div>

      <label class="field">
        <span>Nota (opcional)</span>
        <input type="text" id="mcr-notas" maxlength="200" value="${escapeHtml(report.notas || '')}" placeholder="Ej: Verificado en banco" />
      </label>

      <button type="submit" class="btn btn-pay btn-lg btn-block" id="mcr-submit-btn">
        ${initRem > 0.009 ? `✅ Aprobar Abono (${formatMoney(defaultMonto, settings)})` : `✅ Aprobar Pago Total (${formatMoney(defaultMonto, settings)})`}
      </button>
    </form>
  `, (sheet) => {
    const montoInp = sheet.querySelector('#mcr-monto');
    const tasaInp = sheet.querySelector('#mcr-tasa');
    const bsOut = sheet.querySelector('#mcr-bs-out');
    const statusLbl = sheet.querySelector('#mcr-status-lbl');
    const remOut = sheet.querySelector('#mcr-rem-out');
    const submitBtn = sheet.querySelector('#mcr-submit-btn');

    const refreshPreview = () => {
      const m = Math.max(0, Number(montoInp?.value) || 0);
      const r = Math.max(0, Number(tasaInp?.value) || 0);
      const rem = Math.round(Math.max(0, saldoActualUsd - m) * 100) / 100;
      if (bsOut) bsOut.textContent = formatBs(m, r);
      if (statusLbl) statusLbl.textContent = rem > 0.009 ? '🟡 Pago parcial — Restará' : '✅ Liquida venta';
      if (remOut) {
        remOut.className = rem > 0.009 ? 'text-amber' : 'text-green';
        remOut.textContent = `${formatMoney(rem, settings)}${r > 0 && rem > 0.009 ? ` (${formatBs(rem, r)})` : ''}`;
      }
      if (submitBtn) {
        submitBtn.textContent = rem > 0.009
          ? `✅ Aprobar Abono (${formatMoney(m, settings)})`
          : `✅ Aprobar Pago Total (${formatMoney(m, settings)})`;
      }
    };
    montoInp?.addEventListener('input', refreshPreview);
    tasaInp?.addEventListener('input', refreshPreview);

    sheet.querySelector('#mcr-view-proof')?.addEventListener('click', () => {
      const meta = `<strong>${escapeHtml(report.clienteNombre)}</strong> · ${formatMoney(report.montoUsd, settings)}${report.referenciaPago ? ` · Ref: <strong>${escapeHtml(report.referenciaPago)}</strong>` : ''}`;
      openProofViewerModal('Comprobante Reportado', report.comprobantePago, meta);
    });

    sheet.querySelector('#modal-confirm-rep-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const montoUsd = Math.round((Number(montoInp?.value) || 0) * 100) / 100;
      const tasaCobro = Number(tasaInp?.value) || defaultRate;
      const fechaCobro = sheet.querySelector('#mcr-fecha')?.value || payDateDefault;
      const metodoPago = sheet.querySelector('#mcr-metodo')?.value || 'Pago Móvil';
      const referenciaPago = sheet.querySelector('#mcr-ref')?.value || '';
      const notasPago = sheet.querySelector('#mcr-notas')?.value || '';
      if (montoUsd <= 0) {
        showToast('El monto debe ser mayor a $0.00', 'warning');
        return;
      }
      if (saldoActualUsd > 0 && montoUsd > saldoActualUsd + 0.01) {
        showToast(`El monto no puede superar el saldo pendiente (${formatMoney(saldoActualUsd, settings)})`, 'warning');
        return;
      }
      try {
        const res = await store.confirmPaymentReport(report.id, {
          fechaCobro,
          tasaCobro,
          montoUsd,
          metodoPago,
          referenciaPago,
          notasPago
        });
        closeModal();
        const snapAfter = store.getSnapshot();
        if (res && res.saldoRestante > 0.009) {
          let payToken = '';
          let cliTel = report.clienteTelefono || matchedClient?.telefono || '';
          if (report.saleId) {
            const ensured = await store.ensureSalePayToken(report.saleId);
            payToken = ensured?.payToken || '';
          } else if (report.clienteId || matchedClient) {
            const ensured = await store.ensureClientPayToken(report.clienteId || matchedClient);
            payToken = ensured?.payToken || '';
            cliTel = cliTel || ensured?.telefono || '';
          }
          showToast(`✅ Abono aprobado (${formatMoney(res.montoAplicado, snapAfter.settings)}). Resta ${formatMoney(res.saldoRestante, snapAfter.settings)}`);
          openRemainingBalanceShareModal({
            clienteNombre: report.clienteNombre,
            clienteTelefono: cliTel,
            resumen: report.saleResumen || '',
            totalVentaUsd: totalRefUsd,
            pagadoAcumuladoUsd: Math.round((pagadoAntesUsd + res.montoAplicado) * 100) / 100,
            montoAbonoUsd: res.montoAplicado,
            tasaAbono: res.tasaCobro,
            saldoRestanteUsd: res.saldoRestante,
            payToken,
            settings: snapAfter.settings
          });
        } else {
          showToast(`✅ Pago total aprobado de ${report.clienteNombre} (${formatMoney(res?.montoAplicado || montoUsd, snapAfter.settings)})`);
        }
      } catch (err) {
        showToast(err.message || 'No se pudo aprobar el pago', 'error');
      }
    });
  });
}

function buildNotificationsBody(state) {
  const { settings } = state;
  const { newOrders, pendingPayments, sanidadAlerts = [], overdueSales = [], totalCount } = getPendingNotifications(state);
  const canAskPush = typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default';

  const notifOptInHtml = canAskPush ? `
    <div class="sync-info-box" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <span class="small">🔔 Activa avisos del teléfono para enterarte al instante de nuevos pedidos o pagos.</span>
      <button type="button" class="btn btn-secondary btn-xs" id="btn-enable-os-notif">Activar avisos</button>
    </div>
  ` : '';

  const extraAlertsHtml = `
    ${sanidadAlerts.length > 0 ? `
      <div>
        <h4 style="margin:0 0 8px;">💉 Alertas de Sanidad (${sanidadAlerts.length})</h4>
        <div class="list-stack">
          ${sanidadAlerts.map((a) => `
            <div class="order-card" style="border-left:4px solid ${a.isOverdue ? 'var(--red, #DC2626)' : 'var(--amber)'};">
              <div class="client-top">
                <div>
                  <strong>${escapeHtml(a.tipo)}: ${escapeHtml(a.producto || a.tipo)}</strong>
                  <div class="small muted">${escapeHtml(a.galponNombre || 'Galpón')} · Próx. ${formatShortDateES(a.proximaFecha)}</div>
                </div>
                <span class="badge ${a.isOverdue ? 'badge-red' : 'badge-amber'}">${escapeHtml(a.statusLabel)}</span>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
    ${overdueSales.length > 0 ? `
      <div class="sync-info-box" style="background:#FEF3C7;border-color:#FCD34D;">
        <div class="small"><strong>⏳ Cobranza:</strong> tienes <strong>${overdueSales.length} venta(s)</strong> pendiente(s) con más de 7 días.</div>
      </div>
    ` : ''}
  `;

  if (totalCount === 0 && sanidadAlerts.length === 0 && overdueSales.length === 0) {
    return `
      <div class="list-stack">
        ${notifOptInHtml}
        <div class="empty-state">
          ✅ No tienes notificaciones pendientes.<br>
          <span class="small muted">Cuando un cliente envíe un pedido o reporte un pago desde el link, aparecerá aquí.</span>
        </div>
      </div>
    `;
  }

  return `
    <div id="notif-modal-container" class="list-stack">
      ${notifOptInHtml}
      ${pendingPayments.length > 0 ? `
        <div>
          <h4 style="margin:0 0 8px;">💳 Pagos reportados por clientes (${pendingPayments.length})</h4>
          <div class="list-stack">
            ${pendingPayments.map((p) => `
              <div class="order-card" style="border-left:4px solid var(--green);">
                <div class="client-top">
                  <div>
                    <strong>${escapeHtml(p.clienteNombre)}</strong>
                    ${p.esParcial ? `<span class="badge badge-amber">Abono parcial</span>` : `<span class="badge badge-green">Pago total</span>`}
                    ${p.clienteTelefono ? `<div class="small muted">📱 ${escapeHtml(p.clienteTelefono)}</div>` : ''}
                    ${p.saleResumen ? `<div class="small muted">Venta: ${escapeHtml(p.saleResumen)}</div>` : ''}
                    ${p.esParcial && p.saldoDespuesEstimadoUsd > 0 ? `<div class="small text-amber">Restaría aprox.: <strong>${formatMoney(p.saldoDespuesEstimadoUsd, settings)}</strong></div>` : ''}
                  </div>
                  <div class="text-right">
                    <strong class="text-green">${formatMoney(p.montoUsd, settings)}</strong>
                    ${p.tasaBCV > 0 ? `<div class="small muted">${formatBsAmount(p.montoBs)} · @ ${formatRate(p.tasaBCV)}</div>` : ''}
                  </div>
                </div>
                <div class="small mt-xs">
                  ${p.referenciaPago ? `<span class="badge badge-green">Ref: ${escapeHtml(p.referenciaPago)}</span>` : '<span class="badge badge-neutral">Sin ref.</span>'}
                  ${p.comprobantePago ? `<button type="button" class="btn btn-secondary btn-xs" data-notif-view-proof="${escapeHtml(p.id)}" data-proof-kind="payment">🖼️ Ver foto</button>` : ''}
                  <span class="muted"> · ${formatShortDateES(p.fecha)}</span>
                </div>
                ${p.notas ? `<div class="list-note">📝 ${escapeHtml(p.notas)}</div>` : ''}
                <div class="order-actions mt-xs">
                  <button type="button" class="btn btn-pay btn-sm" data-notif-confirm-pay="${escapeHtml(p.id)}">✅ Revisar y Aprobar</button>
                  <button type="button" class="btn btn-ghost-danger btn-sm" data-notif-dismiss-pay="${escapeHtml(p.id)}">✕ Descartar</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${newOrders.length > 0 ? `
        <div>
          <h4 style="margin:0 0 8px;">🛍️ Pedidos nuevos del catálogo (${newOrders.length})</h4>
          <div class="list-stack">
            ${newOrders.map((o) => `
              <div class="order-card" style="border-left:4px solid var(--amber);">
                <div class="client-top">
                  <div>
                    <strong>${escapeHtml(o.clienteNombre)}</strong>
                    ${o.clienteTelefono ? `<div class="small muted">📱 ${escapeHtml(o.clienteTelefono)}</div>` : ''}
                  </div>
                  <div class="text-right">
                    <strong>${formatMoney(o.totalVenta, settings)}</strong>
                    ${o.tasaBCV > 0 ? `<div class="small muted">${formatBsAmount(o.totalBs || (o.totalVenta * o.tasaBCV))} · @ ${formatRate(o.tasaBCV)}</div>` : ''}
                  </div>
                </div>
                <div class="list-sub">
                  ${(o.items || []).map((it) => `${it.cantidad} ${it.unidad}(s) Tipo ${escapeHtml(it.tipoHuevo)}`).join(' + ')}
                </div>
                <div class="small mt-xs">
                  ${o.referenciaPago ? `<span class="badge badge-green">Ref: ${escapeHtml(o.referenciaPago)}</span>` : ''}
                  ${o.comprobantePago ? `<button type="button" class="btn btn-secondary btn-xs" data-notif-view-proof="${escapeHtml(o.id)}" data-proof-kind="order">🖼️ Ver comprobante</button>` : ''}
                </div>
                ${o.notas ? `<div class="list-note">📝 ${escapeHtml(o.notas)}</div>` : ''}
              </div>
            `).join('')}
          </div>
          <button type="button" class="btn btn-primary btn-block mt-sm" id="btn-notif-go-ventas">🚚 Ir a Ventas para Despachar</button>
        </div>
      ` : ''}
      ${extraAlertsHtml}
    </div>
  `;
}

export function openNotificationsModal(state, { onGoVentas } = {}) {
  const { newOrders, pendingPayments, totalCount } = getPendingNotifications(state);
  const seen = loadSeenIds();
  newOrders.forEach((o) => seen.add(o.id));
  pendingPayments.forEach((p) => seen.add(p.id));
  saveSeenIds(seen);

  openModal(`🔔 Notificaciones (${totalCount})`, buildNotificationsBody(state), (sheet) => {
    sheet.querySelector('#btn-enable-os-notif')?.addEventListener('click', async () => {
      try {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          showToast('¡Avisos del teléfono activados!');
          sheet.querySelector('#btn-enable-os-notif').closest('.sync-info-box')?.remove();
        } else {
          showToast('Permiso de notificaciones no otorgado.', 'warning');
        }
      } catch {
        showToast('Este navegador no permite notificaciones.', 'warning');
      }
    });

    sheet.querySelectorAll('[data-notif-view-proof]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snap = store.getSnapshot();
        const id = btn.dataset.notifViewProof;
        const kind = btn.dataset.proofKind;
        const item = kind === 'order'
          ? (snap.orders || []).find((x) => x.id === id)
          : (snap.paymentReports || []).find((x) => x.id === id);
        if (!item?.comprobantePago) return;
        const meta = `<strong>${escapeHtml(item.clienteNombre)}</strong>${item.referenciaPago ? ` · Ref: <strong>${escapeHtml(item.referenciaPago)}</strong>` : ''} · ${formatMoney(item.montoUsd ?? item.totalVenta, snap.settings)}`;
        openProofViewerModal('Comprobante de Pago', item.comprobantePago, meta);
      });
    });

    sheet.querySelectorAll('[data-notif-confirm-pay]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snap = store.getSnapshot();
        const rep = (snap.paymentReports || []).find((r) => r.id === btn.dataset.notifConfirmPay);
        if (!rep) return;
        closeModal();
        openConfirmPaymentReportModal(rep, snap);
      });
    });

    sheet.querySelectorAll('[data-notif-dismiss-pay]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (confirm('¿Descartar esta notificación de pago?')) {
          await store.dismissPaymentReport(btn.dataset.notifDismissPay);
          showToast('Notificación descartada');
          closeModal();
        }
      });
    });

    sheet.querySelector('#btn-notif-go-ventas')?.addEventListener('click', () => {
      closeModal();
      if (typeof onGoVentas === 'function') onGoVentas();
    });
  });
}
