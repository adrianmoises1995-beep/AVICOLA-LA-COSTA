import { escapeHtml, formatMoney, formatNumber, showToast } from './ui-helpers.js';

function getActivePagoMovil(cat) {
  const pm = cat?.pagoMovil;
  if (!pm || pm.activo === false) return null;
  const banco = String(pm.banco || '').trim();
  const cedula = String(pm.cedula || '').trim();
  const telefono = String(pm.telefono || '').trim();
  if (!banco && !cedula && !telefono) return null;
  return { banco, cedula, telefono };
}

function renderPagoMovilBox(cat) {
  const pm = getActivePagoMovil(cat);
  if (!pm) return '';
  return `
    <div class="sync-info-box mt-sm" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
      <div>
        <strong>💳 Pago Móvil disponible (solo referencia)</strong>
        ${pm.banco ? `<div class="small">Banco: <strong>${escapeHtml(pm.banco)}</strong></div>` : ''}
        ${pm.cedula ? `<div class="small">Cédula: <strong>${escapeHtml(pm.cedula)}</strong></div>` : ''}
        ${pm.telefono ? `<div class="small">Teléfono: <strong>${escapeHtml(pm.telefono)}</strong></div>` : ''}
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-copy-pub-pm>📋 Copiar Datos</button>
    </div>
  `;
}

const EGG_TYPES = ['Extra', 'A', 'B', 'C'];
const params = new URLSearchParams(window.location.search);
const farmId = (params.get('farm') || 'avicola-leo').replace(/[^a-zA-Z0-9_-]/g, '') || 'avicola-leo';
const ownerWa = (params.get('wa') || '').replace(/\D/g, '');

const orderState = {
  catalog: null,
  loading: true,
  error: null,
  submitting: false,
  submittedOrder: null,
  nombre: params.get('nombre') || '',
  telefono: params.get('tel') || '',
  notas: '',
  cart: {
    Extra: { unidad: 'carton', cantidad: 0 },
    A: { unidad: 'carton', cantidad: 0 },
    B: { unidad: 'carton', cantidad: 0 },
    C: { unidad: 'carton', cantidad: 0 }
  }
};

function getTodayLocalISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeOrderTotals() {
  const cat = orderState.catalog;
  if (!cat) return { items: [], totalCartones: 0, totalUsd: 0, totalBs: 0, overStock: [] };
  const cartonesPorCaja = Math.max(1, Number(cat.equivalencias?.cartonesPorCaja) || 12);
  const tasa = Number(cat.tasaBCV) || 0;
  const items = [];
  const overStock = [];
  let totalCartones = 0;
  let totalUsd = 0;

  for (const tipo of EGG_TYPES) {
    const row = orderState.cart[tipo];
    const qty = Math.max(0, Number(row.cantidad) || 0);
    if (qty <= 0) continue;
    const price = Number(cat.precios?.[tipo]?.[row.unidad]) || 0;
    const cart = row.unidad === 'caja' ? qty * cartonesPorCaja : qty;
    const disp = Number(cat.stock?.[tipo]?.disponibleCartones) || 0;
    if (cart > disp) {
      overStock.push({ tipo, solicitado: cart, disponible: disp });
    }
    const subtotal = qty * price;
    items.push({
      tipoHuevo: tipo,
      unidad: row.unidad,
      cantidad: qty,
      totalCartones: cart,
      precioUnitario: price,
      subtotal
    });
    totalCartones += cart;
    totalUsd += subtotal;
  }

  return {
    items,
    totalCartones: Math.round(totalCartones * 100) / 100,
    totalUsd: Math.round(totalUsd * 100) / 100,
    totalBs: tasa > 0 ? Math.round(totalUsd * tasa * 100) / 100 : 0,
    overStock
  };
}

function renderCatalog() {
  const main = document.getElementById('order-main');
  const nameEl = document.getElementById('order-farm-name');
  const subEl = document.getElementById('order-farm-sub');
  if (!main) return;

  if (orderState.loading) {
    main.innerHTML = `<section class="card"><p class="empty-state">Cargando disponibilidad en tiempo real...</p></section>`;
    return;
  }

  if (orderState.error || !orderState.catalog) {
    main.innerHTML = `
      <section class="card">
        <h2>⚠️ No se pudo cargar el catálogo</h2>
        <p class="muted">${escapeHtml(orderState.error || 'Verifica tu conexión a internet e intenta de nuevo.')}</p>
        <button type="button" class="btn btn-primary btn-block mt-sm" id="btn-retry-catalog">🔄 Reintentar</button>
      </section>
    `;
    main.querySelector('#btn-retry-catalog')?.addEventListener('click', loadCatalog);
    return;
  }

  const cat = orderState.catalog;
  const settingsLike = { moneda: cat.moneda || '$' };
  if (nameEl) nameEl.textContent = cat.nombreGranja || 'Granja Avícola La Costa';
  if (subEl) {
    subEl.textContent = 'Disponibilidad en vivo · Precios en Dólares ($)';
  }

  if (orderState.submittedOrder) {
    const ord = orderState.submittedOrder;
    const pm = getActivePagoMovil(cat);
    const summaryLines = (ord.items || [])
      .map((it) => `• ${it.cantidad} ${it.unidad}(s) Tipo ${it.tipoHuevo}: ${formatMoney(it.subtotal, settingsLike)}`)
      .join('\n');
    const pmWaLines = pm
      ? [
          ``,
          `💳 *Pago Móvil:*`,
          pm.banco ? `• Banco: ${pm.banco}` : '',
          pm.cedula ? `• Cédula: ${pm.cedula}` : '',
          pm.telefono ? `• Teléfono: ${pm.telefono}` : ''
        ].filter(Boolean)
      : [];
    const waText = [
      `🥚 *Pedido #${ord.id.slice(-5).toUpperCase()} — ${cat.nombreGranja || 'Granja Avícola La Costa'}*`,
      `Cliente: ${ord.clienteNombre}`,
      ord.clienteTelefono ? `Tel: ${ord.clienteTelefono}` : '',
      summaryLines,
      `Total: *${formatMoney(ord.totalVenta, settingsLike)}*`,
      ord.notas ? `Nota: ${ord.notas}` : '',
      ...pmWaLines
    ].filter(Boolean).join('\n');
    const waHref = ownerWa
      ? `https://wa.me/${ownerWa}?text=${encodeURIComponent(waText)}`
      : `https://wa.me/?text=${encodeURIComponent(waText)}`;

    main.innerHTML = `
      <section class="card">
        <div class="card-head">
          <div>
            <h2>✅ ¡Pedido Enviado a la Granja!</h2>
            <p class="muted">Código: #${escapeHtml(ord.id.slice(-5).toUpperCase())} · Recibido en tiempo real</p>
          </div>
          <span class="badge badge-green">Recibido</span>
        </div>
        <div class="list-stack">
          ${(ord.items || []).map((it) => `
            <div class="list-item">
              <div class="list-item-main">
                <div class="list-title"><strong>Tipo ${escapeHtml(it.tipoHuevo)}</strong> · ${it.cantidad} ${it.unidad}(s)</div>
                <div class="list-sub">${formatNumber(it.totalCartones, 1)} cart.</div>
              </div>
              <strong>${formatMoney(it.subtotal, settingsLike)}</strong>
            </div>
          `).join('')}
        </div>
        <div class="live-summary-bar mt-sm">
          <div>
            <span class="muted small">Total del pedido</span>
            <strong>${formatMoney(ord.totalVenta, settingsLike)}</strong>
          </div>
          <div class="text-right">
            <span class="muted small">Moneda</span>
            <strong>Dólares (USD)</strong>
          </div>
        </div>
        ${renderPagoMovilBox(cat)}
        <div class="form-row-2 mt-sm">
          <a class="btn btn-secondary btn-block" target="_blank" rel="noopener" href="${escapeHtml(waHref)}">📲 Avisar por WhatsApp</a>
          <button type="button" class="btn btn-primary btn-block" id="btn-new-order">🥚 Hacer otro pedido</button>
        </div>
      </section>
    `;
    main.querySelectorAll('[data-copy-pub-pm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pmCopy = [pm?.banco ? `Banco: ${pm.banco}` : '', pm?.cedula ? `Cédula: ${pm.cedula}` : '', pm?.telefono ? `Teléfono: ${pm.telefono}` : ''].filter(Boolean).join('\n');
        try {
          await navigator.clipboard.writeText(pmCopy);
          showToast('Datos de Pago Móvil copiados');
        } catch {
          showToast('Copia los datos manualmente', 'warning');
        }
      });
    });
    main.querySelector('#btn-new-order')?.addEventListener('click', () => {
      orderState.submittedOrder = null;
      for (const t of EGG_TYPES) {
        orderState.cart[t].cantidad = 0;
      }
      loadCatalog();
    });
    return;
  }

  const cartonesPorCaja = Math.max(1, Number(cat.equivalencias?.cartonesPorCaja) || 12);
  const totals = computeOrderTotals();

  main.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>🥚 Huevos Disponibles Hoy</h2>
          <p class="muted">1 cartón = ${cat.equivalencias?.huevosPorCarton || 30} huevos · 1 caja = ${cartonesPorCaja} cartones</p>
        </div>
      </div>

      <div class="egg-input-grid">
        ${EGG_TYPES.map((tipo) => {
          const st = cat.stock?.[tipo] || { disponibleCartones: 0, disponibleHuevos: 0 };
          const pCart = Number(cat.precios?.[tipo]?.carton) || 0;
          const pCaja = Number(cat.precios?.[tipo]?.caja) || 0;
          const row = orderState.cart[tipo];
          const isOut = st.disponibleCartones <= 0;
          return `
            <div class="egg-input-card" style="${isOut ? 'opacity:0.65;' : ''}">
              <div class="egg-input-header">
                <span class="egg-badge egg-${tipo.toLowerCase()}">Tipo ${tipo}</span>
                <span class="badge ${isOut ? 'badge-red' : 'badge-green'}">
                  ${isOut ? 'Agotado' : `${formatNumber(st.disponibleCartones, 1)} cart. disp.`}
                </span>
              </div>
              <div class="small muted mb-xs">
                Cartón: <strong>${formatMoney(pCart, settingsLike)}</strong>
                · Caja: <strong>${formatMoney(pCaja, settingsLike)}</strong>
              </div>
              <div class="segmented-pills two-cols mb-xs">
                <button type="button" class="seg-btn ${row.unidad === 'carton' ? 'active' : ''}" data-ord-unit="carton" data-ord-tipo="${tipo}" ${isOut ? 'disabled' : ''}>
                  <strong>Cartón</strong>
                </button>
                <button type="button" class="seg-btn ${row.unidad === 'caja' ? 'active' : ''}" data-ord-unit="caja" data-ord-tipo="${tipo}" ${isOut ? 'disabled' : ''}>
                  <strong>Caja</strong>
                </button>
              </div>
              <div class="stepper">
                <button type="button" class="step-btn" data-ord-step="-1" data-ord-tipo="${tipo}" ${isOut ? 'disabled' : ''}>−</button>
                <input type="number" min="0" step="0.5" inputmode="decimal" data-ord-qty="${tipo}" value="${row.cantidad}" ${isOut ? 'disabled' : ''} />
                <button type="button" class="step-btn" data-ord-step="1" data-ord-tipo="${tipo}" ${isOut ? 'disabled' : ''}>+</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </section>

    <section class="card form-card">
      <div class="card-head">
        <div>
          <h2>📝 Tus Datos para Enviar el Pedido</h2>
          <p class="muted">Obligatorio llenar tu nombre y teléfono para que la granja reciba tu solicitud</p>
        </div>
      </div>

      <form id="form-public-order" novalidate>
        <div class="form-row-2">
          <label class="field">
            <span>Tu Nombre o Negocio * (Obligatorio)</span>
            <input type="text" id="pub-nombre" minlength="2" maxlength="80" value="${escapeHtml(orderState.nombre)}" placeholder="Ej: Abasto El Sol" required />
          </label>
          <label class="field">
            <span>Tu WhatsApp / Teléfono * (Obligatorio)</span>
            <input type="tel" id="pub-tel" minlength="7" maxlength="20" inputmode="tel" value="${escapeHtml(orderState.telefono)}" placeholder="Ej: 04141234567" required />
          </label>
        </div>
        <label class="field">
          <span>Dirección o nota de entrega (opcional)</span>
          <input type="text" id="pub-notas" maxlength="240" value="${escapeHtml(orderState.notas)}" placeholder="Ej: Retiro en la tarde / Entrega en calle principal" />
        </label>

        <div id="pub-form-error" class="stock-guard guard-warn mt-xs" style="display:none;"></div>

        <div class="live-summary-bar mt-sm" id="pub-order-summary">
          <div>
            <span class="muted small">Total solicitado (${formatNumber(totals.totalCartones, 1)} cart.)</span>
            <strong id="pub-total-usd">${formatMoney(totals.totalUsd, settingsLike)}</strong>
          </div>
          <div class="text-right">
            <span class="muted small">Moneda</span>
            <strong>Dólares (USD)</strong>
          </div>
        </div>

        ${renderPagoMovilBox(cat)}

        <div id="pub-overstock-warn" class="stock-guard guard-warn mt-xs" style="${totals.overStock.length > 0 ? '' : 'display:none;'}">
          <div>
            ⚠️ Solicitas más de lo disponible actualmente en:
            ${totals.overStock.map((o) => `Tipo ${o.tipo} (disp. ${formatNumber(o.disponible, 1)} cart.)`).join(', ')}.
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-lg btn-block mt-sm" ${orderState.submitting ? 'disabled' : ''}>
          ${orderState.submitting ? '⏳ Enviando pedido...' : '✅ Enviar Pedido a la Granja'}
        </button>
      </form>
    </section>
  `;

  main.querySelectorAll('[data-copy-pub-pm]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pm = getActivePagoMovil(cat);
      if (!pm) return;
      const pmCopy = [pm.banco ? `Banco: ${pm.banco}` : '', pm.cedula ? `Cédula: ${pm.cedula}` : '', pm.telefono ? `Teléfono: ${pm.telefono}` : ''].filter(Boolean).join('\n');
      try {
        await navigator.clipboard.writeText(pmCopy);
        showToast('Datos de Pago Móvil copiados');
      } catch {
        showToast('Copia los datos manualmente', 'warning');
      }
    });
  });

  const updateTotalsDOM = () => {
    const t = computeOrderTotals();
    const usdEl = main.querySelector('#pub-total-usd');
    const sumLabel = main.querySelector('#pub-order-summary .small');
    const warnEl = main.querySelector('#pub-overstock-warn');
    if (sumLabel) sumLabel.textContent = `Total solicitado (${formatNumber(t.totalCartones, 1)} cart.)`;
    if (usdEl) usdEl.textContent = formatMoney(t.totalUsd, settingsLike);
    if (warnEl) {
      warnEl.style.display = t.overStock.length > 0 ? '' : 'none';
      warnEl.innerHTML = `<div>⚠️ Solicitas más de lo disponible actualmente en: ${t.overStock.map((o) => `Tipo ${o.tipo} (disp. ${formatNumber(o.disponible, 1)} cart.)`).join(', ')}.</div>`;
    }
  };

  main.querySelectorAll('[data-ord-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      orderState.cart[btn.dataset.ordTipo].unidad = btn.dataset.ordUnit;
      renderCatalog();
    });
  });

  main.querySelectorAll('[data-ord-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tipo = btn.dataset.ordTipo;
      const step = Number(btn.dataset.ordStep);
      const next = Math.max(0, Math.round(((Number(orderState.cart[tipo].cantidad) || 0) + step) * 10) / 10);
      orderState.cart[tipo].cantidad = next;
      const inp = main.querySelector(`[data-ord-qty="${tipo}"]`);
      if (inp) inp.value = next;
      updateTotalsDOM();
    });
  });

  main.querySelectorAll('[data-ord-qty]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const tipo = inp.dataset.ordQty;
      orderState.cart[tipo].cantidad = Math.max(0, Number(inp.value) || 0);
      updateTotalsDOM();
    });
  });

  main.querySelector('#pub-nombre')?.addEventListener('input', (e) => { orderState.nombre = e.target.value; });
  main.querySelector('#pub-tel')?.addEventListener('input', (e) => { orderState.telefono = e.target.value; });
  main.querySelector('#pub-notas')?.addEventListener('input', (e) => { orderState.notas = e.target.value; });

  main.querySelector('#form-public-order')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = main.querySelector('#pub-form-error');
    const showErr = (msg, focusSel = '') => {
      if (errBox) {
        errBox.style.display = '';
        errBox.textContent = `⚠️ ${msg}`;
      }
      showToast(msg, 'warning');
      if (focusSel) main.querySelector(focusSel)?.focus();
    };
    if (errBox) errBox.style.display = 'none';

    const totalsNow = computeOrderTotals();
    if (totalsNow.items.length === 0) {
      showErr('Selecciona al menos 1 cartón o caja para enviar tu pedido');
      return;
    }
    const clienteNombre = orderState.nombre.trim();
    const clienteTelefono = orderState.telefono.trim();
    const telDigits = clienteTelefono.replace(/\D/g, '');
    if (clienteNombre.length < 2) {
      showErr('Ingresa tu nombre o el nombre de tu negocio (mínimo 2 letras)', '#pub-nombre');
      return;
    }
    if (telDigits.length < 7) {
      showErr('Ingresa un número de WhatsApp o teléfono válido (mínimo 7 dígitos)', '#pub-tel');
      return;
    }

    orderState.submitting = true;
    renderCatalog();

    try {
      const res = await fetch(`/api/sync?farm=${encodeURIComponent(farmId)}&mode=order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha: getTodayLocalISO(),
          clienteNombre,
          clienteTelefono,
          notas: orderState.notas.trim(),
          items: totalsNow.items.map((it) => ({
            tipoHuevo: it.tipoHuevo,
            unidad: it.unidad,
            cantidad: it.cantidad
          }))
        })
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error || 'No se pudo enviar el pedido');
      }
      orderState.submittedOrder = json.order;
      orderState.submitting = false;
      showToast('¡Pedido enviado correctamente!');
      renderCatalog();
    } catch (err) {
      orderState.submitting = false;
      showToast('Error al enviar pedido: ' + (err.message || err), 'error');
      renderCatalog();
    }
  });
}

async function loadCatalog() {
  orderState.loading = true;
  orderState.error = null;
  renderCatalog();
  try {
    const res = await fetch(`/api/sync?farm=${encodeURIComponent(farmId)}&mode=catalog`, {
      cache: 'no-store'
    });
    const json = await res.json();
    if (!res.ok || !json.ok || !json.catalog) {
      throw new Error(json?.error || 'Catálogo no disponible');
    }
    orderState.catalog = json.catalog;
  } catch (err) {
    orderState.error = err.message || 'No se pudo conectar';
  } finally {
    orderState.loading = false;
    renderCatalog();
  }
}

document.getElementById('btn-reload-catalog')?.addEventListener('click', loadCatalog);
loadCatalog();
