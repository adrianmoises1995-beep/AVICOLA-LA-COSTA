import { getSalePaymentSummary, getSaleItems } from './store.js';
import { formatShortDateES, getTodayISO, getDebtAgingInfo } from './calculations.js';
import { escapeHtml, formatMoney, formatBs, formatBsAmount, openModal, showToast } from './ui-helpers.js';

function getPagoMovilHtml(settings) {
  const pm = settings?.pagoMovil;
  if (!pm || pm.activo === false) return '';
  const banco = String(pm.banco || '').trim();
  const cedula = String(pm.cedula || '').trim();
  const telefono = String(pm.telefono || '').trim();
  if (!banco && !cedula && !telefono) return '';
  return `
    <div style="margin-top:16px;padding:12px 14px;border:1px solid #d1d5db;border-radius:8px;background:#f9fafb;font-size:13px;">
      <strong>Datos Pago Móvil</strong><br>
      ${banco ? `Banco: ${escapeHtml(banco)}<br>` : ''}
      ${cedula ? `Cédula/RIF: ${escapeHtml(cedula)}<br>` : ''}
      ${telefono ? `Teléfono: ${escapeHtml(telefono)}` : ''}
    </div>
  `;
}

function openPrintableDocument(docTitle, innerHtml) {
  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(docTitle)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; margin: 0; padding: 20px; background: #fff; }
  .sheet { max-width: 720px; margin: 0 auto; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #15803d; padding-bottom: 12px; margin-bottom: 16px; gap: 12px; }
  .brand { font-size: 20px; font-weight: 800; color: #14532d; margin: 0; }
  .muted { color: #6b7280; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  th, td { border-bottom: 1px solid #e5e7eb; padding: 8px 6px; text-align: left; }
  th { background: #f3f4f6; font-size: 12px; text-transform: uppercase; letter-spacing: .02em; color: #374151; }
  .right { text-align: right; }
  .totals { margin-top: 14px; margin-left: auto; width: 260px; max-width: 100%; font-size: 14px; }
  .totals-row { display: flex; justify-content: space-between; padding: 4px 0; }
  .totals-grand { font-size: 17px; font-weight: 800; border-top: 2px solid #111827; margin-top: 6px; padding-top: 6px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .b-green { background: #dcfce7; color: #166534; }
  .b-amber { background: #fef3c7; color: #92400e; }
  .b-red { background: #fee2e2; color: #991b1b; }
  .actions { text-align: center; margin-top: 22px; }
  .btn-print { background: #15803d; color: #fff; border: 0; padding: 10px 18px; border-radius: 8px; font-size: 14px; font-weight: 700; cursor: pointer; }
  @media print {
    body { padding: 8px; }
    .actions { display: none; }
  }
</style>
</head>
<body>
  <div class="sheet">
    ${innerHtml}
    <div class="actions">
      <button class="btn-print" onclick="window.print()">🖨️ Imprimir / Guardar PDF</button>
    </div>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=800,height=900');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
  } else {
    showToast('Tu navegador bloqueó la ventana de impresión. Permite pop-ups para guardar PDF.', 'warning');
  }
}

export function buildSaleReceiptHtml(sale, state, { includeRate = false } = {}) {
  const { settings } = state;
  const eq = settings?.equivalencias || {};
  const pay = getSalePaymentSummary(sale);
  const items = getSaleItems(sale, eq.cartonesPorCaja || 12, eq.huevosPorCarton || 30);
  const tasaHoy = Number(settings?.tasaBCV) || 0;
  const badgeCls = pay.isPaid ? 'b-green' : (pay.isPartial ? 'b-amber' : 'b-red');
  const badgeTxt = pay.isPaid ? 'PAGADO' : (pay.isPartial ? 'ABONO PARCIAL' : 'PENDIENTE');
  const folio = String(sale.id || '').slice(-6).toUpperCase();

  return `
    <div class="head">
      <div>
        <h1 class="brand">${escapeHtml(settings?.nombreGranja || 'Granja Avícola La Costa')}</h1>
        <div class="muted">Nota de Entrega / Recibo de Venta</div>
      </div>
      <div class="right">
        <div style="font-weight:800;">N° ${escapeHtml(folio)}</div>
        <div class="muted">Fecha venta: ${escapeHtml(sale.fecha || getTodayISO())}</div>
        <div style="margin-top:4px;"><span class="badge ${badgeCls}">${badgeTxt}</span></div>
      </div>
    </div>

    <div style="font-size:14px;margin-bottom:10px;">
      <strong>Cliente:</strong> ${escapeHtml(sale.clienteNombre || 'Cliente General')}
      ${sale.referenciaPago ? `<br><strong>Ref. pago:</strong> ${escapeHtml(sale.referenciaPago)}` : ''}
      ${sale.metodoPago ? `<br><strong>Método:</strong> ${escapeHtml(sale.metodoPago)}` : ''}
    </div>

    <table>
      <thead>
        <tr>
          <th>Descripción</th>
          <th class="right">Cant.</th>
          <th class="right">Precio Unit.</th>
          <th class="right">Subtotal</th>
        </tr>
      </thead>
      <tbody>
        ${items.map((it) => `
          <tr>
            <td>Huevos Tipo ${escapeHtml(it.tipoHuevo)} (${it.unidad === 'caja' ? 'Caja' : 'Cartón'})</td>
            <td class="right">${it.cantidad}</td>
            <td class="right">${formatMoney(it.precioUnitario, settings)}</td>
            <td class="right"><strong>${formatMoney(it.subtotal, settings)}</strong></td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div class="totals">
      <div class="totals-row"><span>Total Venta:</span><strong>${formatMoney(pay.totalUsd, settings)}</strong></div>
      ${pay.pagadoUsd > 0 ? `<div class="totals-row"><span>Pagado / Abonado:</span><strong style="color:#166534;">${formatMoney(pay.pagadoUsd, settings)}</strong></div>` : ''}
      <div class="totals-row totals-grand">
        <span>${pay.isPaid ? 'Saldo:' : 'Saldo Pendiente:'}</span>
        <span>${formatMoney(pay.saldoUsd, settings)}</span>
      </div>
      ${includeRate && !pay.isPaid && tasaHoy > 0 ? `
        <div class="totals-row muted"><span>Equiv. Bs. (ref.):</span><span>${formatBs(pay.saldoUsd, tasaHoy)}</span></div>
      ` : ''}
    </div>

    ${pay.abonos.length > 0 ? `
      <div style="margin-top:16px;">
        <strong style="font-size:13px;">Historial de pagos / abonos</strong>
        <table>
          <thead>
            <tr><th>Fecha</th><th>Método / Ref.</th><th class="right">Monto</th></tr>
          </thead>
          <tbody>
            ${pay.abonos.map((a) => `
              <tr>
                <td>${escapeHtml(a.fecha || '')}</td>
                <td>${escapeHtml([a.metodoPago, a.referenciaPago ? `Ref: ${a.referenciaPago}` : ''].filter(Boolean).join(' · ') || 'Pago registrado')}</td>
                <td class="right"><strong>${formatMoney(a.montoUsd, settings)}</strong>${includeRate && Number(a.montoBs) > 0 ? ` <span class="muted">(${formatBsAmount(a.montoBs)})</span>` : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    ` : ''}

    ${!pay.isPaid ? getPagoMovilHtml(settings) : ''}
    ${sale.notas ? `<p class="muted" style="margin-top:14px;">Nota: ${escapeHtml(sale.notas)}</p>` : ''}
    <p class="muted" style="margin-top:20px;text-align:center;">Emitido el ${escapeHtml(getTodayISO())} · ¡Gracias por su compra!</p>
  `;
}

export function openSaleReceiptModal(sale, state) {
  if (!sale) return;
  const { settings } = state;
  const pay = getSalePaymentSummary(sale);
  const folio = String(sale.id || '').slice(-6).toUpperCase();

  openModal(`🧾 Recibo / Nota N° ${folio}`, `
    <div class="list-stack">
      <div class="sync-info-box">
        <div><strong>${escapeHtml(sale.clienteNombre || 'Cliente')}</strong> · ${formatShortDateES(sale.fecha)}</div>
        <div class="small">Total: <strong>${formatMoney(pay.totalUsd, settings)}</strong> · Pagado: <strong class="text-green">${formatMoney(pay.pagadoUsd, settings)}</strong> · Saldo: <strong class="${pay.isPaid ? 'text-green' : 'text-red'}">${formatMoney(pay.saldoUsd, settings)}</strong></div>
      </div>
      <label class="small" style="display:flex;align-items:center;gap:6px;cursor:pointer;">
        <input type="checkbox" id="rcpt-include-bs" />
        <span>Incluir montos en Bs. (opcional — desactivado para compartir al cliente)</span>
      </label>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="btn-rcpt-print">🖨️ Imprimir / Guardar PDF</button>
    </div>
  `, (sheet) => {
    sheet.querySelector('#btn-rcpt-print')?.addEventListener('click', () => {
      const includeRate = Boolean(sheet.querySelector('#rcpt-include-bs')?.checked);
      openPrintableDocument(`Recibo_${folio}_${sale.clienteNombre || 'Cliente'}`, buildSaleReceiptHtml(sale, state, { includeRate }));
    });
  });
}

export function openClientStatementModal(debtor, state) {
  if (!debtor) return;
  const { settings } = state;
  const todayISO = getTodayISO();
  const rawPending = Array.isArray(debtor.ventasPendientes)
    ? debtor.ventasPendientes
    : (Array.isArray(debtor.ventas) ? debtor.ventas.filter((s) => !getSalePaymentSummary(s).isPaid) : []);
  const ventas = [...rawPending].sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));

  openModal(`📄 Estado de Cuenta — ${debtor.nombre}`, `
    <div class="list-stack">
      <div class="sync-info-box">
        <div><strong>${escapeHtml(debtor.nombre)}</strong>${debtor.telefono ? ` · ${escapeHtml(debtor.telefono)}` : ''}</div>
        <div class="small">${ventas.length} factura(s) pendiente(s) · Saldo total: <strong class="text-red">${formatMoney(debtor.saldoPendiente, settings)}</strong></div>
      </div>
      <label class="small" style="display:flex;align-items:center;gap:6px;cursor:pointer;">
        <input type="checkbox" id="stmt-include-bs" />
        <span>Incluir equivalente en Bs. (opcional — copia interna)</span>
      </label>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="btn-stmt-print">🖨️ Imprimir / Guardar PDF</button>
    </div>
  `, (sheet) => {
    sheet.querySelector('#btn-stmt-print')?.addEventListener('click', () => {
      const includeRate = Boolean(sheet.querySelector('#stmt-include-bs')?.checked);
      const tasaHoy = Number(settings?.tasaBCV) || 0;
      const html = `
        <div class="head">
          <div>
            <h1 class="brand">${escapeHtml(settings?.nombreGranja || 'Granja Avícola La Costa')}</h1>
            <div class="muted">Estado de Cuenta de Cliente</div>
          </div>
          <div class="right">
            <div style="font-weight:800;">${escapeHtml(debtor.nombre)}</div>
            <div class="muted">Corte: ${escapeHtml(todayISO)}</div>
          </div>
        </div>
        <table>
          <thead>
            <tr><th>Fecha</th><th>Antigüedad</th><th class="right">Total</th><th class="right">Abonado</th><th class="right">Saldo</th></tr>
          </thead>
          <tbody>
            ${ventas.map((s) => {
              const p = getSalePaymentSummary(s);
              const ag = getDebtAgingInfo(s, todayISO);
              return `
                <tr>
                  <td>${escapeHtml(s.fecha || '')}</td>
                  <td><span class="badge ${ag.isOverdue ? (ag.dias > 30 ? 'b-red' : 'b-amber') : 'b-green'}">${escapeHtml(ag.label)}</span></td>
                  <td class="right">${formatMoney(p.totalUsd, settings)}</td>
                  <td class="right">${formatMoney(p.pagadoUsd, settings)}</td>
                  <td class="right"><strong>${formatMoney(p.saldoUsd, settings)}</strong></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
        <div class="totals">
          <div class="totals-row totals-grand">
            <span>Total Pendiente:</span>
            <span>${formatMoney(debtor.saldoPendiente, settings)}</span>
          </div>
          ${includeRate && tasaHoy > 0 ? `
            <div class="totals-row muted"><span>Equiv. Bs. (hoy):</span><span>${formatBs(debtor.saldoPendiente, tasaHoy)}</span></div>
          ` : ''}
        </div>
        ${getPagoMovilHtml(settings)}
        <p class="muted" style="margin-top:20px;text-align:center;">Documento informativo generado el ${escapeHtml(todayISO)}</p>
      `;
      openPrintableDocument(`Estado_Cuenta_${debtor.nombre}`, html);
    });
  });
}
