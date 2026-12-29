import {
  store,
  DEFAULT_SETTINGS,
  EGG_TYPES,
  generateId,
  getSavedDeviceName,
  setSavedDeviceName,
  getCurrentActorInfo,
  getCaracasTodayISO
} from './store.js';
import { getSortedAuditLogs, renderAuditListHtml, openAuditModal } from './audit-ui.js';
import { FARM_ID, isFirebaseConfigured } from './firebase-config.js';
import { getTotalAves, getGalponStats, getGalponMortalities, getEquivalencias } from './calculations.js';
import { openCreateGalponModal, openEditGalponModal, unifyGalpones } from './galpon-modals.js';
import { exportToExcel, exportSummaryCSV, exportJsonBackup } from './excel-export.js';
import { escapeHtml, formatBs, showToast, openModal } from './ui-helpers.js';
import {
  getStoredAuth,
  createPasswordCredentials,
  createCampoPinCredentials,
  clearCampoPin,
  verifyPassword,
  isCampoSession,
  checkBiometricCapability,
  getRegisteredBiometricId,
  registerBiometric,
  removeRegisteredBiometric
} from './auth.js';
import { lockApp } from './auth-ui.js';

export function renderConfigView(container, state) {
  const { settings, syncStatus, mortalities = [] } = state;
  const galponesRaw = settings.galpones || [];
  const galpones = galponesRaw.map((g) => getGalponStats(g, mortalities));
  const eq = getEquivalencias(settings);
  const totalAves = getTotalAves(settings, mortalities);
  const fbReady = isFirebaseConfigured();

  const isCloudSynced = syncStatus.mode === 'firebase' || syncStatus.mode === 'cloud';
  const syncBadgeText = syncStatus.mode === 'firebase'
    ? '☁️ Firebase Activo'
    : syncStatus.mode === 'cloud'
      ? '☁️ Nube Vercel Activa'
      : '📱 Modo Local';
  const lastSyncStr = syncStatus.lastSyncedAt
    ? new Date(syncStatus.lastSyncedAt).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Pendiente';

  container.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>🔄 Sincronización y Respaldos</h2>
          <p class="muted">Sincronización en la nube entre ambos teléfonos (Campo Producción y Admin)</p>
        </div>
        <span class="badge ${isCloudSynced ? 'badge-green' : 'badge-amber'}">
          ${syncBadgeText}
        </span>
      </div>

      <div class="sync-info-box">
        <div><strong>Granja compartida (FARM_ID):</strong> <code>${escapeHtml(FARM_ID)}</code></div>
        <div><strong>Estado red:</strong> ${syncStatus.online ? '🟢 Con Internet' : '🔴 Sin señal (Modo Offline activo)'}</div>
        ${isCloudSynced ? `<div><strong>Última sincronización:</strong> ${escapeHtml(lastSyncStr)}</div>` : ''}
        ${syncStatus.pendingWrites ? `<div class="text-amber"><strong>⏳ Cambios pendientes:</strong> Se subirán automáticamente al recuperar señal.</div>` : ''}
        ${syncStatus.error ? `<div class="text-red"><strong>⚠️ Aviso:</strong> ${escapeHtml(syncStatus.error)}</div>` : ''}
        ${!fbReady && syncStatus.mode !== 'cloud' ? `
          <div class="small muted mt-xs">
            Para sincronizar ambos teléfonos en tiempo real, abre la app publicada en Vercel o configura Firebase.
          </div>
        ` : ''}
      </div>

      <div class="btn-grid-2 mt-sm">
        <button type="button" class="btn btn-primary" id="btn-export-xlsx">📊 Descargar Excel (.xlsx)</button>
        <button type="button" class="btn btn-secondary" id="btn-export-csv">📄 Exportar CSV</button>
        <button type="button" class="btn btn-secondary" id="btn-export-json">💾 Respaldo JSON</button>
        <label class="btn btn-secondary btn-file">
          📥 Restaurar JSON
          <input type="file" id="input-restore-json" accept=".json,application/json" hidden />
        </label>
      </div>

      <div class="btn-grid-2 mt-xs">
        ${syncStatus.mode === 'cloud' ? `
          <button type="button" class="btn btn-primary" id="btn-cloud-sync-now">🔄 Sincronizar Ahora</button>
          ${!isCampoSession() ? `<button type="button" class="btn btn-secondary" id="btn-cloud-backups">☁️ Respaldos Diarios</button>` : ''}
        ` : ''}
        <button type="button" class="btn btn-secondary" id="btn-refresh-app">📲 Actualizar App (v1.22.0)</button>
        <button type="button" class="btn btn-secondary" id="btn-fb-guide">📖 Guía Firebase (Opcional)</button>
        ${syncStatus.mode === 'firebase' && store.hasLocalOnlyData() ? `
          <button type="button" class="btn btn-secondary" id="btn-push-local">☁️ Subir datos locales a Firebase</button>
        ` : ''}
      </div>
    </section>

    <section class="card" id="audit-history-card">
      <div class="card-head">
        <div>
          <h3>📜 Histórico de Modificaciones (En Vivo)</h3>
          <p class="muted">Registro en tiempo real de quién modificó y a qué hora en ambos teléfonos</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-full-audit">Ver todo (${(state.auditLogs || []).length})</button>
      </div>

      <div class="sync-info-box mb-sm">
        <div><strong>Identificador de este teléfono:</strong> <span class="badge badge-amber">${escapeHtml(getCurrentActorInfo().actor)}</span></div>
        <form id="form-cfg-device-actor" class="actor-inline-form mt-xs">
          <input type="text" id="input-cfg-actor-name" maxlength="28" placeholder="Nombre en este teléfono (Ej: Papá, Sobrino)" value="${escapeHtml(getSavedDeviceName())}" />
          <button type="submit" class="btn btn-secondary btn-sm">💾 Guardar nombre</button>
        </form>
      </div>

      ${renderAuditListHtml(getSortedAuditLogs(state).slice(0, 8), 'Aún no hay modificaciones registradas.')}
    </section>

    <section class="card" id="security-settings-card">
      <div class="card-head">
        <div>
          <h3>🔐 Seguridad, Contraseña y Huella Dactilar</h3>
          <p class="muted">Protege el ingreso a Granja Avícola La Costa</p>
        </div>
        <span class="badge ${getStoredAuth(settings) ? 'badge-green' : 'badge-amber'}">
          ${getStoredAuth(settings) ? '🔒 Activa' : '⚠️ Sin clave'}
        </span>
      </div>

      <div id="bio-status-box" class="sync-info-box mb-sm">
        <div><strong>Huella dactilar en este teléfono:</strong> <span id="bio-status-label">Verificando...</span></div>
      </div>

      <div class="btn-grid-2 mb-sm">
        <button type="button" class="btn btn-primary" id="btn-cfg-toggle-bio">👆 Configurar Huella</button>
        <button type="button" class="btn btn-secondary" id="btn-cfg-lock-now">🔒 Bloquear App Ahora</button>
      </div>

      ${!isCampoSession() ? `
      <form id="form-change-password" class="mt-xs">
        <div class="form-row-3">
          ${getStoredAuth(settings) ? `
            <label class="field">
              <span>Contraseña actual</span>
              <input type="password" id="sec-curr-pass" autocomplete="current-password" placeholder="Actual" required />
            </label>
          ` : ''}
          <label class="field">
            <span>Nueva contraseña</span>
            <input type="password" id="sec-new-pass" minlength="4" autocomplete="new-password" placeholder="Mín. 4 caracteres" required />
          </label>
          <label class="field">
            <span>Confirmar nueva</span>
            <input type="password" id="sec-conf-pass" minlength="4" autocomplete="new-password" placeholder="Repite clave" required />
          </label>
        </div>
        <button type="submit" class="btn btn-secondary btn-block">🔑 Actualizar Contraseña Admin</button>
      </form>

      ${getStoredAuth(settings) ? `
        <div class="sync-info-box mt-sm">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>👷 PIN de Campo (opcional)</strong>
            <span class="badge ${getStoredAuth(settings)?.pinCampoHash ? 'badge-green' : 'badge-neutral'}">
              ${getStoredAuth(settings)?.pinCampoHash ? 'Activo' : 'No configurado'}
            </span>
          </div>
          <p class="small muted mt-xs">Quien entre con este PIN solo verá <strong>Producción, Insumos y Ajustes básicos</strong> (no podrá ver Ventas, Finanzas, Estadísticas ni Tablero).</p>
          <form id="form-campo-pin" class="mt-xs">
            <div class="form-row-2">
              <label class="field">
                <span>PIN o clave de Campo</span>
                <input type="password" id="sec-campo-pin" minlength="4" autocomplete="new-password" placeholder="Mín. 4 caracteres" required />
              </label>
              <div class="inline-mini-actions" style="align-items:flex-end;">
                <button type="submit" class="btn btn-secondary btn-sm">💾 Guardar PIN Campo</button>
                ${getStoredAuth(settings)?.pinCampoHash ? `<button type="button" class="btn btn-ghost-danger btn-sm" id="btn-clear-campo-pin">Quitar</button>` : ''}
              </div>
            </div>
          </form>
        </div>
      ` : ''}
      ` : `
        <p class="small muted mt-xs">Sesión en <strong>Modo Campo</strong>: para editar contraseñas o roles ingresa con la clave Admin.</p>
      `}
    </section>

    <form id="form-config-granja">
      <section class="card">
        <div class="card-head">
          <div>
            <h3>🐔 Inventario de Aves y Galpones</h3>
            <p class="muted">Total activas: <strong>${totalAves} aves</strong></p>
          </div>
          <div class="inline-mini-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-add-galpon">+ Crear Galpón</button>
            ${galpones.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-unify-galpones">🔗 Unificar</button>` : ''}
          </div>
        </div>

        <div id="galpones-list" class="list-stack">
          ${galpones.map((g, idx) => `
            <div class="galpon-row" data-galpon-idx="${idx}">
              <input type="text" class="g-nombre" value="${escapeHtml(g.nombre)}" placeholder="Nombre galpón" required />
              <input type="number" class="g-aves" min="0" step="1" value="${g.avesActivas}" placeholder="Activas" required title="Gallinas activas (${g.muertas} bajas)" />
              <input type="text" class="g-raza" value="${escapeHtml(g.raza || '')}" placeholder="Línea / Ciclo" />
              <div class="inline-mini-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-cfg-galpon="${escapeHtml(g.id)}" title="Editar detalle">✏️</button>
                ${galpones.length > 1 ? `<button type="button" class="btn btn-ghost-danger btn-sm" data-remove-galpon="${idx}">✕</button>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
        <p class="muted small mt-xs">Las cantidades muestran las gallinas vivas activas (descontando mortalidad registrada).</p>
      </section>

      <section class="card">
        <div class="card-head">
          <h3>📐 Equivalencias, Referencias y Moneda</h3>
        </div>

        <div class="form-row-2">
          <label class="field">
            <span>Huevos por cartón</span>
            <input type="number" id="cfg-huevos-carton" min="1" step="1" value="${eq.huevosPorCarton}" required />
          </label>
          <label class="field">
            <span>Cartones por caja (${eq.huevosPorCaja} huevos/caja)</span>
            <input type="number" id="cfg-cartones-caja" min="1" step="1" value="${eq.cartonesPorCaja}" required />
          </label>
        </div>

        <div class="form-row-2">
          <label class="field">
            <span>Ref. sacos alimento / semana</span>
            <input type="number" id="cfg-ref-sacos" min="0" step="0.1" value="${settings.referenciaSemanal?.sacosAlimentoSemana ?? 3.5}" />
          </label>
          <label class="field">
            <span>Ref. cajas huevo / semana</span>
            <input type="number" id="cfg-ref-cajas" min="0" step="0.1" value="${settings.referenciaSemanal?.cajasHuevoSemana ?? 3.5}" />
          </label>
        </div>

        <div class="form-row-2">
          <label class="field">
            <span>Nombre de la granja</span>
            <input type="text" id="cfg-nombre-granja" value="${escapeHtml(settings.nombreGranja || 'Granja Avícola La Costa')}" />
          </label>
          <div class="field">
            <div class="field-head-inline">
              <span>Tasa Dólar BCV (Bs. / USD)</span>
              <button type="button" class="btn btn-secondary btn-xs" id="btn-cfg-refresh-bcv">🔄 Actualizar BCV</button>
            </div>
            <input type="number" id="cfg-tasa-bcv" min="0.01" step="any" inputmode="decimal" value="${Number(settings.tasaBCV) || 939.32}" required />
            <label class="small muted mt-xs" style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="cfg-tasa-bcv-auto" ${settings.tasaBCVAuto !== false ? 'checked' : ''} />
              <span>Actualizar tasa BCV automáticamente cada día${settings.tasaBCVDate || settings.tasaBCVUpdatedAt ? ` (${escapeHtml(settings.tasaBCVDate || settings.tasaBCVUpdatedAt)}${settings.tasaBCVSource ? ` · ${escapeHtml(settings.tasaBCVSource)}` : ''})` : ''}</span>
            </label>
          </div>
        </div>

        <div class="form-row-2">
          <label class="field">
            <span>Símbolo moneda base</span>
            <input type="text" id="cfg-moneda" maxlength="6" value="${escapeHtml(settings.moneda || '$')}" />
          </label>
          <label class="field">
            <span>Decimales moneda</span>
            <select id="cfg-decimales">
              <option value="2" ${(settings.decimales || '2') === '2' ? 'selected' : ''}>2 decimales ($5,50)</option>
              <option value="auto" ${settings.decimales === 'auto' ? 'selected' : ''}>Automático</option>
              <option value="0" ${settings.decimales === '0' ? 'selected' : ''}>Sin decimales (0)</option>
            </select>
          </label>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <h3>💳 Cuenta Pago Móvil (para cobros y pedidos)</h3>
            <p class="muted">Aparece en cobros, WhatsApp y catálogo web. Puedes modificarlo o quitarlo cuando quieras.</p>
          </div>
          <button type="button" class="btn btn-ghost-danger btn-sm" id="btn-clear-pagomovil">🗑️ Quitar datos</button>
        </div>

        <label class="checkbox-field mb-sm" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" id="cfg-pm-activo" ${settings.pagoMovil?.activo !== false ? 'checked' : ''} />
          <span><strong>Mostrar cuenta Pago Móvil</strong> en cobros y pedidos</span>
        </label>

        <div class="form-row-3">
          <label class="field">
            <span>Banco (código y nombre)</span>
            <input type="text" id="cfg-pm-banco" value="${escapeHtml(settings.pagoMovil?.banco ?? '0114 - Banco del Caribe')}" placeholder="Ej: 0114 - Banco del Caribe" />
          </label>
          <label class="field">
            <span>Cédula / RIF</span>
            <input type="text" id="cfg-pm-cedula" value="${escapeHtml(settings.pagoMovil?.cedula ?? '24201758')}" placeholder="Ej: 24201758" />
          </label>
          <label class="field">
            <span>Teléfono Pago Móvil</span>
            <input type="tel" id="cfg-pm-telefono" value="${escapeHtml(settings.pagoMovil?.telefono ?? '04145586243')}" placeholder="Ej: 04145586243" />
          </label>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <h3>🏷️ Precios de Venta (USD BCV) y Stock Inicial</h3>
            <p class="muted">Precios en dólares ($) modificables según mercado · Tasa BCV actual: <strong>${formatBs(1, settings.tasaBCV || 939.32)}</strong></p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-reset-usd-prices" title="Cargar tabla estándar de mercado USD">🔄 Estándar USD</button>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Cartón (USD)</th>
                <th>Caja ${eq.cartonesPorCaja}c (USD)</th>
                <th>Stock Ini. (Cart.)</th>
              </tr>
            </thead>
            <tbody>
              ${EGG_TYPES.map((t) => {
                const pCart = settings.precios?.[t]?.carton ?? 0;
                const pCaja = settings.precios?.[t]?.caja ?? 0;
                const bcv = Number(settings.tasaBCV) || 939.32;
                return `
                  <tr>
                    <td><span class="egg-badge egg-${t.toLowerCase()}">${t}</span></td>
                    <td>
                      <input type="number" step="0.01" min="0" inputmode="decimal" class="cfg-p-carton" data-tipo="${t}" value="${pCart}" />
                      <small class="muted">${formatBs(pCart, bcv)}</small>
                    </td>
                    <td>
                      <input type="number" step="0.01" min="0" inputmode="decimal" class="cfg-p-caja" data-tipo="${t}" value="${pCaja}" />
                      <small class="muted">${formatBs(pCaja, bcv)}</small>
                    </td>
                    <td><input type="number" step="0.5" min="0" inputmode="decimal" class="cfg-stock-ini" data-tipo="${t}" value="${settings.stockInicial?.[t] ?? 0}" /></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        <p class="muted small mt-xs">Referencia estándar: Extra $5.50–$6.00 | A $5.00 | B $4.50 | C $3.80 · Cartones vacíos: 100 u. = $10 ($0.10/cartón en Finanzas).</p>

        <button type="submit" class="btn btn-primary btn-lg btn-block mt-sm">
          💾 Guardar Toda la Configuración
        </button>
      </section>
    </form>
  `;

  container.querySelector('#btn-export-xlsx')?.addEventListener('click', () => exportToExcel(store.getSnapshot()));
  container.querySelector('#btn-export-csv')?.addEventListener('click', () => exportSummaryCSV(store.getSnapshot()));
  container.querySelector('#btn-export-json')?.addEventListener('click', () => exportJsonBackup(store.getSnapshot()));

  container.querySelector('#input-restore-json')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!confirm('¿Restaurar este respaldo JSON? Reemplazará los datos actuales.')) return;
      await store.restoreFromJson(parsed);
      showToast('Respaldo restaurado correctamente');
    } catch (err) {
      showToast('Archivo JSON inválido: ' + err.message, 'error');
    }
  });

  container.querySelector('#btn-cloud-sync-now')?.addEventListener('click', async () => {
    const ok = await store.syncNow({ force: true });
    if (ok) {
      showToast('Sincronizado con la nube correctamente');
    } else {
      showToast(store.syncStatus.error || 'No se pudo conectar con la nube ahora mismo', 'warning');
    }
  });

  container.querySelector('#btn-refresh-app')?.addEventListener('click', async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // ignore
    }
    const url = new URL(window.location.href);
    url.searchParams.set('v', '1.22.0');
    url.searchParams.set('t', String(Date.now()));
    window.location.replace(url.toString());
  });

  container.querySelector('#btn-cloud-backups')?.addEventListener('click', async () => {
    openModal('☁️ Respaldos Automáticos Diarios', '<p class="muted small">Cargando copias de seguridad...</p>');
    try {
      const backups = await store.listCloudBackups();
      if (!backups.length) {
        openModal('☁️ Respaldos Automáticos Diarios', `
          <p class="empty-state">Aún no hay respaldos diarios guardados.<br><span class="small muted">A partir de hoy, cada vez que sincronices se guardará una copia automática diaria (sin que hagas nada manual).</span></p>
        `);
        return;
      }
      openModal('☁️ Respaldos Automáticos Diarios', `
        <div class="list-stack">
          <p class="small muted">La app guarda automáticamente una copia diaria en la nube (últimos 30 días).</p>
          ${backups.map((b) => `
            <div class="list-item">
              <div class="list-item-main">
                <strong>📅 ${escapeHtml(b.date)}</strong>
                <div class="small muted">${Math.max(1, Math.round((b.size || 0) / 1024))} KB</div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-restore-backup-date="${escapeHtml(b.date)}">♻️ Restaurar</button>
            </div>
          `).join('')}
        </div>
      `, (sheet) => {
        sheet.querySelectorAll('[data-restore-backup-date]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const dt = btn.dataset.restoreBackupDate;
            if (!confirm(`¿Restaurar el respaldo automático del ${dt}? Esto reemplazará los datos actuales por esa copia.`)) return;
            try {
              const data = await store.fetchCloudBackup(dt);
              if (!data) throw new Error('Respaldo vacío');
              await store.restoreFromJson(data);
              showToast(`Respaldo del ${dt} restaurado correctamente`);
            } catch (err) {
              showToast('Error restaurando respaldo: ' + err.message, 'error');
            }
          });
        });
      });
    } catch (err) {
      openModal('☁️ Respaldos Automáticos Diarios', `<p class="empty-state text-red">No se pudieron cargar los respaldos: ${escapeHtml(err.message)}</p>`);
    }
  });

  container.querySelector('#btn-open-full-audit')?.addEventListener('click', () => {
    openAuditModal(store.getSnapshot());
  });

  container.querySelector('#form-cfg-device-actor')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = container.querySelector('#input-cfg-actor-name')?.value || '';
    setSavedDeviceName(val);
    showToast(`Este teléfono ahora reporta como: ${getCurrentActorInfo().actor}`);
    renderConfigView(container, store.getSnapshot());
  });

  container.querySelector('#btn-push-local')?.addEventListener('click', async () => {
    try {
      await store.uploadLocalBackupToFirestore();
      showToast('Datos locales subidos y sincronizados con Firebase');
    } catch (err) {
      showToast('Error subiendo a Firebase: ' + err.message, 'error');
    }
  });

  container.querySelector('#btn-fb-guide')?.addEventListener('click', () => {
    openModal('Guía Rápida: Firebase + Teléfonos', `
      <div class="guide-steps">
        <p><strong>1. Crear base gratis en Firebase:</strong></p>
        <ol>
          <li>Entra a <strong>console.firebase.google.com</strong> con tu cuenta Google y crea un proyecto (Plan Spark gratis).</li>
          <li>En el menú izquierdo abre <strong>Compilación → Firestore Database → Crear base de datos</strong>.</li>
          <li>Elige ubicación cercana y selecciona <em>Comenzar en modo de prueba</em> (o configura reglas para la colección <code>farms</code>).</li>
          <li>Ve a <strong>Configuración del proyecto (⚙️) → Tus apps → ícono Web (&lt;/&gt;)</strong>, registra la app y copia el bloque <code>firebaseConfig</code>.</li>
        </ol>
        <p><strong>2. Pegar credenciales:</strong></p>
        <p>Abre el archivo <code>js/firebase-config.js</code> y pega tus valores de <code>apiKey</code>, <code>authDomain</code>, <code>projectId</code>, etc.</p>
        <p><strong>3. Publicar gratis en Netlify o Vercel:</strong></p>
        <p>Arrastra la carpeta completa a <strong>app.netlify.com/drop</strong> (o conéctala a Vercel) para obtener tu enlace HTTPS.</p>
        <p><strong>4. Instalar en ambos teléfonos:</strong></p>
        <p>Abre el enlace en Chrome (Android) o Safari (iPhone) y toca <strong>"Agregar a pantalla de inicio"</strong>. Un teléfono queda en <em>Campo Producción</em> y el otro en <em>Admin</em>.</p>
      </div>
    `);
  });

  const readGalponRows = () => {
    const rows = Array.from(container.querySelectorAll('.galpon-row'));
    return rows.map((row, idx) => {
      const id = galponesRaw[idx]?.id || generateId('galp');
      const activas = Math.max(0, Math.round(Number(row.querySelector('.g-aves').value) || 0));
      const muertas = getGalponMortalities(id, mortalities);
      const prev = galponesRaw[idx] || {};
      return {
        ...prev,
        id,
        nombre: row.querySelector('.g-nombre').value.trim() || `Galpón ${idx + 1}`,
        aves: activas,
        avesIniciales: activas + muertas,
        raza: row.querySelector('.g-raza').value.trim()
      };
    });
  };

  container.querySelector('#btn-add-galpon')?.addEventListener('click', () => {
    openCreateGalponModal(state);
  });

  container.querySelector('#btn-unify-galpones')?.addEventListener('click', () => {
    unifyGalpones(state);
  });

  container.querySelectorAll('[data-edit-cfg-galpon]').forEach((btn) => {
    btn.addEventListener('click', () => openEditGalponModal(state, btn.dataset.editCfgGalpon));
  });

  container.querySelectorAll('[data-remove-galpon]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.removeGalpon);
      const current = readGalponRows().filter((_, i) => i !== idx);
      await store.saveSettings({ ...settings, galpones: current });
    });
  });

  container.querySelector('#form-config-granja')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const precios = {};
    const stockInicial = {};
    for (const t of EGG_TYPES) {
      precios[t] = {
        carton: Number(container.querySelector(`.cfg-p-carton[data-tipo="${t}"]`).value) || 0,
        caja: Number(container.querySelector(`.cfg-p-caja[data-tipo="${t}"]`).value) || 0
      };
      stockInicial[t] = Number(container.querySelector(`.cfg-stock-ini[data-tipo="${t}"]`).value) || 0;
    }

    const latestSettings = store.getSnapshot().settings;
    const nextTasaBCV = Math.round(
      Math.max(0.01, Number(String(container.querySelector('#cfg-tasa-bcv').value).replace(',', '.')) || DEFAULT_SETTINGS.tasaBCV) * 100
    ) / 100;
    const prevTasaBCV = Math.round((Number(latestSettings.tasaBCV) || 0) * 100) / 100;
    const tasaChangedManually = Math.abs(nextTasaBCV - prevTasaBCV) >= 0.01;
    const todayVE = getCaracasTodayISO();
    const updated = {
      ...latestSettings,
      nombreGranja: container.querySelector('#cfg-nombre-granja').value.trim() || 'Granja Avícola La Costa',
      moneda: container.querySelector('#cfg-moneda').value.trim() || '$',
      decimales: container.querySelector('#cfg-decimales').value,
      tasaBCV: nextTasaBCV,
      tasaBCVAuto: Boolean(container.querySelector('#cfg-tasa-bcv-auto')?.checked),
      ...(tasaChangedManually
        ? {
            tasaBCVUpdatedAt: todayVE,
            tasaBCVDate: todayVE,
            tasaBCVCheckedAt: new Date().toISOString(),
            tasaBCVSource: 'Manual'
          }
        : {}),
      galpones: readGalponRows(),
      equivalencias: {
        huevosPorCarton: Math.max(1, Number(container.querySelector('#cfg-huevos-carton').value) || 30),
        cartonesPorCaja: Math.max(1, Number(container.querySelector('#cfg-cartones-caja').value) || 12)
      },
      referenciaSemanal: {
        sacosAlimentoSemana: Number(container.querySelector('#cfg-ref-sacos').value) || 3.5,
        cajasHuevoSemana: Number(container.querySelector('#cfg-ref-cajas').value) || 3.5
      },
      pagoMovil: {
        activo: Boolean(container.querySelector('#cfg-pm-activo')?.checked),
        banco: (container.querySelector('#cfg-pm-banco')?.value || '').trim(),
        cedula: (container.querySelector('#cfg-pm-cedula')?.value || '').trim(),
        telefono: (container.querySelector('#cfg-pm-telefono')?.value || '').trim()
      },
      precios,
      stockInicial
    };

    await store.saveSettings(updated, { immediate: true });
    showToast('Configuración guardada y sincronizada');
  });

  container.querySelector('#btn-clear-pagomovil')?.addEventListener('click', () => {
    const chk = container.querySelector('#cfg-pm-activo');
    const b = container.querySelector('#cfg-pm-banco');
    const c = container.querySelector('#cfg-pm-cedula');
    const t = container.querySelector('#cfg-pm-telefono');
    if (chk) chk.checked = false;
    if (b) b.value = '';
    if (c) c.value = '';
    if (t) t.value = '';
    showToast('Pago Móvil quitado. Toca "Guardar Toda la Configuración" para confirmar.', 'warning');
  });

  container.querySelector('#btn-cfg-refresh-bcv')?.addEventListener('click', async () => {
    const res = await store.refreshBcvRate({ force: true, silent: false });
    if (res.ok) {
      const inp = container.querySelector('#cfg-tasa-bcv');
      if (inp) inp.value = res.rate;
      showToast(`Tasa BCV oficial actualizada: Bs. ${res.rate.toFixed(2)} (${res.source})`);
    } else {
      showToast(res.error || 'No se pudo consultar la tasa BCV', 'warning');
    }
  });

  container.querySelector('#btn-reset-usd-prices')?.addEventListener('click', () => {
    for (const t of EGG_TYPES) {
      const cInp = container.querySelector(`.cfg-p-carton[data-tipo="${t}"]`);
      const bInp = container.querySelector(`.cfg-p-caja[data-tipo="${t}"]`);
      if (cInp) cInp.value = DEFAULT_SETTINGS.precios[t].carton;
      if (bInp) bInp.value = DEFAULT_SETTINGS.precios[t].caja;
    }
    showToast('Precios estándar USD cargados. Toca "Guardar" para aplicar.');
  });

  // Seguridad: huella dactilar y cambio de contraseña
  const refreshBioUI = async () => {
    const labelEl = container.querySelector('#bio-status-label');
    const btnEl = container.querySelector('#btn-cfg-toggle-bio');
    if (!labelEl || !btnEl) return;

    const cap = await checkBiometricCapability();
    const registered = Boolean(getRegisteredBiometricId());

    if (!cap.supported) {
      labelEl.textContent = `No disponible (${cap.reason})`;
      btnEl.disabled = true;
      btnEl.textContent = '👆 Huella No Disponible';
      return;
    }

    btnEl.disabled = false;
    if (registered) {
      labelEl.textContent = '✅ Activa en este dispositivo';
      btnEl.textContent = '🗑️ Quitar Huella de este teléfono';
      btnEl.className = 'btn btn-secondary';
    } else {
      labelEl.textContent = '⚪ No activada';
      btnEl.textContent = '👆 Activar Huella Dactilar';
      btnEl.className = 'btn btn-primary';
    }
  };
  refreshBioUI();

  container.querySelector('#btn-cfg-toggle-bio')?.addEventListener('click', async () => {
    if (getRegisteredBiometricId()) {
      removeRegisteredBiometric();
      showToast('Huella dactilar desactivada en este teléfono');
      refreshBioUI();
    } else {
      try {
        await registerBiometric();
        showToast('Huella dactilar activada correctamente');
        refreshBioUI();
      } catch (err) {
        showToast('No se pudo activar la huella: ' + err.message, 'error');
      }
    }
  });

  container.querySelector('#btn-cfg-lock-now')?.addEventListener('click', () => {
    lockApp();
  });

  container.querySelector('#form-change-password')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currEl = container.querySelector('#sec-curr-pass');
    const newPass = container.querySelector('#sec-new-pass').value;
    const confPass = container.querySelector('#sec-conf-pass').value;

    if (currEl) {
      const ok = await verifyPassword(currEl.value, store.getSnapshot().settings);
      if (!ok) {
        showToast('La contraseña actual es incorrecta.', 'error');
        return;
      }
    }
    if (newPass.length < 4) {
      showToast('La nueva contraseña debe tener mínimo 4 caracteres.', 'error');
      return;
    }
    if (newPass !== confPass) {
      showToast('La nueva contraseña y su confirmación no coinciden.', 'error');
      return;
    }

    const latest = store.getSnapshot().settings;
    const secObj = await createPasswordCredentials(newPass, latest.security);
    await store.saveSettings({ ...latest, security: secObj });
    e.target.reset();
    showToast('Contraseña Admin actualizada correctamente');
  });

  container.querySelector('#form-campo-pin')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = container.querySelector('#sec-campo-pin')?.value || '';
    if (pin.length < 4) {
      showToast('El PIN de Campo debe tener al menos 4 caracteres.', 'warning');
      return;
    }
    const latest = store.getSnapshot().settings;
    const secObj = await createCampoPinCredentials(pin, latest.security || getStoredAuth(latest) || {});
    if (secObj.pinCampoHash === secObj.passwordHash) {
      showToast('El PIN de Campo debe ser distinto a la contraseña Admin.', 'warning');
      return;
    }
    await store.saveSettings({ ...latest, security: secObj }, { immediate: true });
    showToast('PIN de Campo activado y sincronizado');
  });

  container.querySelector('#btn-clear-campo-pin')?.addEventListener('click', async () => {
    if (!confirm('¿Quitar el PIN de Campo? Solo quedará la contraseña Admin.')) return;
    const latest = store.getSnapshot().settings;
    const secObj = clearCampoPin(latest.security || getStoredAuth(latest) || {});
    await store.saveSettings({ ...latest, security: secObj }, { immediate: true });
    showToast('PIN de Campo eliminado');
  });
}
