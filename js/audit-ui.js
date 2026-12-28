import { store, getSavedDeviceName, setSavedDeviceName, getCurrentActorInfo } from './store.js';
import { escapeHtml, openModal, closeModal, showToast } from './ui-helpers.js';

const ACTION_META = {
  crear: { label: 'Creó', cls: 'badge-green' },
  editar: { label: 'Modificó', cls: 'badge-amber' },
  cobrar: { label: 'Cobró', cls: 'badge-green' },
  eliminar: { label: 'Eliminó', cls: 'badge-red' },
  config: { label: 'Ajustes', cls: 'badge-neutral' }
};

export function formatAuditTimestamp(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleString('es-VE', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

export function formatAuditTimeOnly(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

export function getSortedAuditLogs(state) {
  return [...(state?.auditLogs || [])].sort((a, b) =>
    String(b.timestamp || b.createdAt || '').localeCompare(String(a.timestamp || a.createdAt || ''))
  );
}

export function renderAuditListHtml(logs = [], emptyText = 'Aún no hay modificaciones registradas.') {
  if (!logs.length) {
    return `<p class="empty-state">${escapeHtml(emptyText)}</p>`;
  }
  return `
    <div class="list-stack">
      ${logs.map((item) => {
        const meta = ACTION_META[item.action] || { label: item.action || 'Cambio', cls: 'badge-neutral' };
        const roleIcon = item.role === 'campo' ? '🌾' : item.role === 'admin' ? '💼' : '📱';
        return `
          <div class="list-item audit-item">
            <div class="list-item-main">
              <div class="list-title">
                <span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span>
                <strong>${escapeHtml(item.entity || 'Registro')}</strong>
                <span class="badge badge-neutral">${roleIcon} ${escapeHtml(item.actor || 'Dispositivo')}</span>
              </div>
              <div class="list-sub">${escapeHtml(item.summary || '')}</div>
              <div class="list-note">🕒 ${escapeHtml(formatAuditTimestamp(item.timestamp || item.createdAt))}</div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

let activeAuditFilter = 'all';

function buildAuditModalBody(state) {
  const logs = getSortedAuditLogs(state);
  const filtered = activeAuditFilter === 'all'
    ? logs
    : logs.filter((l) => l.entity === activeAuditFilter);
  const actorInfo = getCurrentActorInfo();
  const savedName = getSavedDeviceName();

  const filters = ['all', 'Producción', 'Venta', 'Insumo / Gasto', 'Mortalidad', 'Cliente', 'Configuración'];

  return `
    <div id="audit-modal-container">
      <div class="sync-info-box mb-sm">
        <div><strong>Este teléfono reporta como:</strong> <span class="badge badge-amber">${escapeHtml(actorInfo.actor)}</span></div>
        <form id="form-device-actor-modal" class="actor-inline-form mt-xs">
          <input type="text" id="input-actor-name-modal" maxlength="28" placeholder="Ej: Sobrino, Papá, Leo..." value="${escapeHtml(savedName)}" />
          <button type="submit" class="btn btn-secondary btn-sm">💾 Guardar nombre</button>
          ${store.syncStatus.mode === 'cloud' ? `<button type="button" class="btn btn-primary btn-sm" id="btn-audit-sync-now">🔄 Actualizar</button>` : ''}
        </form>
      </div>

      <div class="segmented-pills mb-sm" id="audit-filter-pills">
        ${filters.map((f) => `
          <button type="button" class="seg-btn ${activeAuditFilter === f ? 'active' : ''}" data-audit-filter="${escapeHtml(f)}">
            <strong>${f === 'all' ? `Todos (${logs.length})` : escapeHtml(f)}</strong>
          </button>
        `).join('')}
      </div>

      <div class="audit-scroll-list">
        ${renderAuditListHtml(filtered, 'Sin modificaciones en esta categoría todavía.')}
      </div>

      <button type="button" class="btn btn-secondary btn-block mt-sm" id="btn-audit-close-bottom">✕ Salir del Histórico</button>
    </div>
  `;
}

function bindAuditModalEvents(root) {
  const container = root?.querySelector('#audit-modal-container') || root;
  if (!container) return;

  container.querySelector('#form-device-actor-modal')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = container.querySelector('#input-actor-name-modal')?.value || '';
    setSavedDeviceName(val);
    showToast(`Identificador guardado: ${getCurrentActorInfo().actor}`);
    refreshAuditModalIfOpen(store.getSnapshot());
  });

  container.querySelector('#btn-audit-sync-now')?.addEventListener('click', async () => {
    const ok = await store.syncNow({ force: true });
    showToast(ok ? 'Histórico actualizado desde la nube' : (store.syncStatus.error || 'Sin conexión'), ok ? 'success' : 'warning');
  });

  container.querySelectorAll('[data-audit-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeAuditFilter = btn.dataset.auditFilter || 'all';
      refreshAuditModalIfOpen(store.getSnapshot());
    });
  });

  container.querySelector('#btn-audit-close-bottom')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeModal();
  });
}

export function openAuditModal(state) {
  activeAuditFilter = 'all';
  openModal('📜 Histórico de Modificaciones (En Vivo)', buildAuditModalBody(state), (sheet) => {
    bindAuditModalEvents(sheet);
  });
}

export function refreshAuditModalIfOpen(state) {
  const container = document.getElementById('audit-modal-container');
  if (!container) return;
  const body = container.parentElement;
  if (!body) return;
  body.innerHTML = buildAuditModalBody(state);
  bindAuditModalEvents(body);
}
