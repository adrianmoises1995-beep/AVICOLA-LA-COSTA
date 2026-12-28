import { store } from './store.js';
import { formatShortDateES } from './calculations.js';
import {
  escapeHtml,
  formatMoney,
  formatBsAmount,
  formatRate,
  openModal,
  closeModal,
  showToast
} from './ui-helpers.js';

const SEEN_NOTIF_KEY = 'avicola_costa_seen_notif_v1';
let initializedSnapshot = false;
const alertedIds = new Set();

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
  return {
    newOrders,
    pendingPayments,
    totalCount: newOrders.length + pendingPayments.length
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
    showToast(`💳 ¡Llegó un pago de ${freshPayment.clienteNombre}! $${Number(freshPayment.montoUsd || 0).toFixed(2)}${refTxt}`, 'success');
  } else if (freshOrder) {
    playSoftNotificationChime();
    const refTxt = freshOrder.referenciaPago ? ` · Ref: ${freshOrder.referenciaPago}` : '';
    showToast(`🛍️ ¡Nuevo pedido de ${freshOrder.clienteNombre}! $${Number(freshOrder.totalVenta || 0).toFixed(2)}${refTxt}`, 'warning');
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

function buildNotificationsBody(state) {
  const { settings } = state;
  const { newOrders, pendingPayments, totalCount } = getPendingNotifications(state);

  if (totalCount === 0) {
    return `
      <div class="empty-state">
        ✅ No tienes notificaciones pendientes.<br>
        <span class="small muted">Cuando un cliente envíe un pedido o reporte un pago desde el link, aparecerá aquí.</span>
      </div>
    `;
  }

  return `
    <div id="notif-modal-container" class="list-stack">
      ${pendingPayments.length > 0 ? `
        <div>
          <h4 style="margin:0 0 8px;">💳 Pagos reportados por clientes (${pendingPayments.length})</h4>
          <div class="list-stack">
            ${pendingPayments.map((p) => `
              <div class="order-card" style="border-left:4px solid var(--green);">
                <div class="client-top">
                  <div>
                    <strong>${escapeHtml(p.clienteNombre)}</strong>
                    ${p.clienteTelefono ? `<div class="small muted">📱 ${escapeHtml(p.clienteTelefono)}</div>` : ''}
                    ${p.saleResumen ? `<div class="small muted">Venta: ${escapeHtml(p.saleResumen)}</div>` : ''}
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
                  <button type="button" class="btn btn-pay btn-sm" data-notif-confirm-pay="${escapeHtml(p.id)}">✅ Confirmar Cobro</button>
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
      btn.addEventListener('click', async () => {
        const snap = store.getSnapshot();
        const rep = (snap.paymentReports || []).find((r) => r.id === btn.dataset.notifConfirmPay);
        if (!rep) return;
        await store.confirmPaymentReport(rep.id);
        showToast(`✅ Pago confirmado de ${rep.clienteNombre}`);
        closeModal();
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
