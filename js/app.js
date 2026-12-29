import { store } from './store.js';
import { getTotalAves } from './calculations.js';
import { exportToExcel } from './excel-export.js';
import { renderProduccionView, renderInsumosView } from './views-campo.js';
import { renderVentasView, renderFinanzasView } from './views-admin.js';
import { renderEstadisticasView } from './views-stats.js';
import { renderConfigView } from './views-config.js';
import { escapeHtml, showToast } from './ui-helpers.js';
import { syncAuthFromSettings, isSessionUnlocked, getStoredAuth, isCampoSession } from './auth.js';
import { renderAuthScreen, lockApp, unlockApp } from './auth-ui.js';
import {
  getSortedAuditLogs,
  formatAuditTimeOnly,
  openAuditModal,
  refreshAuditModalIfOpen
} from './audit-ui.js';
import {
  getPendingNotifications,
  checkAndNotifyNewIncoming,
  openNotificationsModal
} from './notifications-ui.js';

const ROLE_STORAGE_KEY = 'avicola_costa_role_v1';
const LEGACY_ROLE_STORAGE_KEY = 'avicola_leo_role_v1';

const TABS = [
  { id: 'produccion', label: 'Producción', icon: '🥚', roles: ['campo', 'all'] },
  { id: 'insumos', label: 'Insumos', icon: '🌾', roles: ['campo', 'all'] },
  { id: 'ventas', label: 'Ventas', icon: '🚚', roles: ['admin', 'all'] },
  { id: 'finanzas', label: 'Finanzas', icon: '📈', roles: ['admin', 'all'] },
  { id: 'estadisticas', label: 'Estadísticas', icon: '📊', roles: ['admin', 'all'] },
  { id: 'config', label: 'Ajustes', icon: '⚙️', roles: ['campo', 'admin', 'all'] }
];

function readInitialRole() {
  try {
    const current = localStorage.getItem(ROLE_STORAGE_KEY);
    if (current) return current;
    const legacy = localStorage.getItem(LEGACY_ROLE_STORAGE_KEY);
    if (legacy) {
      localStorage.setItem(ROLE_STORAGE_KEY, legacy);
      return legacy;
    }
  } catch {
    // ignore storage errors
  }
  return 'all';
}

const uiState = {
  role: readInitialRole(), // 'campo' | 'admin' | 'all'
  activeTab: 'produccion',
  deferredInstallPrompt: null,
  lastRenderedAuthState: null
};

if (uiState.role === 'admin') uiState.activeTab = 'ventas';

function getVisibleTabs() {
  const effectiveRole = isCampoSession() ? 'campo' : uiState.role;
  return TABS.filter((t) => t.roles.includes(effectiveRole));
}

function renderSyncBadge(state) {
  const { syncStatus } = state;
  const syncBadge = document.getElementById('sync-status-badge');
  if (!syncBadge) return;
  let cls = 'sync-local';
  let text = '📱 Modo Local';
  if (syncStatus.mode === 'firebase' || syncStatus.mode === 'cloud') {
    if (syncStatus.error) {
      cls = 'sync-pending';
      text = '⚠️ Sin sincronizar';
    } else if (!syncStatus.online || syncStatus.pendingWrites) {
      cls = 'sync-pending';
      text = syncStatus.pendingWrites ? '⏳ Offline (Pendiente)' : '📡 Offline (Caché)';
    } else {
      cls = 'sync-ok';
      text = '☁️ Sincronizado';
    }
    syncBadge.title = syncStatus.error || 'Toca para sincronizar ahora';
    syncBadge.style.cursor = 'pointer';
  } else {
    syncBadge.title = '';
    syncBadge.style.cursor = '';
  }
  syncBadge.className = `sync-badge ${cls}`;
  syncBadge.textContent = text;
}

function renderHeaderAndNav(state) {
  const { settings, mortalities = [] } = state;
  const totalAves = getTotalAves(settings, mortalities);
  const campoLocked = isCampoSession();

  const titleEl = document.getElementById('app-farm-name');
  const subtitleEl = document.getElementById('app-farm-sub');
  if (titleEl) titleEl.textContent = settings.nombreGranja || 'Granja Avícola La Costa';
  if (subtitleEl) subtitleEl.textContent = `${totalAves} aves activas · ${(settings.galpones || []).length} galpón(es)${campoLocked ? ' · Modo Campo' : ''}`;

  renderSyncBadge(state);

  // Role selector
  document.querySelectorAll('[data-role-btn]').forEach((btn) => {
    btn.classList.toggle('active', campoLocked ? btn.dataset.roleBtn === 'campo' : btn.dataset.roleBtn === uiState.role);
    btn.hidden = campoLocked && btn.dataset.roleBtn !== 'campo';
  });
  const dashLink = document.querySelector('a.btn-header-dashboard');
  if (dashLink) dashLink.hidden = campoLocked;

  // Live audit bar (latest modification in real time)
  const auditBar = document.getElementById('live-audit-bar');
  if (auditBar) {
    const logs = getSortedAuditLogs(state);
    const latest = logs[0];
    auditBar.hidden = false;
    if (latest) {
      const hora = formatAuditTimeOnly(latest.timestamp || latest.createdAt);
      auditBar.innerHTML = `
        <span class="live-audit-text">
          🕒 <strong>${escapeHtml(latest.actor)}</strong>: ${escapeHtml(latest.summary)} · <strong>${escapeHtml(hora)}</strong>
        </span>
        <span class="live-audit-btn">📜 Histórico (${logs.length})</span>
      `;
    } else {
      auditBar.innerHTML = `
        <span class="live-audit-text">🕒 Sin modificaciones registradas aún · Registra o edita para ver el histórico</span>
        <span class="live-audit-btn">📜 Histórico</span>
      `;
    }
  }

  // Visible tabs
  const visibleTabs = getVisibleTabs();
  if (!visibleTabs.some((t) => t.id === uiState.activeTab)) {
    uiState.activeTab = visibleTabs[0].id;
  }

  const navEl = document.getElementById('bottom-nav');
  const { totalCount: pendingNotifCount } = getPendingNotifications(state);
  const notifBadge = document.getElementById('notif-count-badge');
  const notifBtn = document.getElementById('btn-header-notifications');
  if (notifBadge) {
    notifBadge.textContent = String(pendingNotifCount);
    notifBadge.hidden = pendingNotifCount <= 0;
  }
  if (notifBtn) {
    notifBtn.classList.toggle('has-alerts', pendingNotifCount > 0);
  }
  if (navEl) {
    navEl.innerHTML = visibleTabs.map((t) => `
      <button type="button" class="nav-tab ${t.id === uiState.activeTab ? 'active' : ''}" data-tab-id="${escapeHtml(t.id)}">
        <span class="nav-icon">${t.icon}</span>
        <span class="nav-label">${escapeHtml(t.id === 'ventas' && pendingNotifCount > 0 ? `${t.label} (${pendingNotifCount})` : t.label)}</span>
      </button>
    `).join('');

    navEl.querySelectorAll('[data-tab-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.activeTab = btn.dataset.tabId;
        renderApp(store.getSnapshot());
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }
}

function renderMainContent(state) {
  const main = document.getElementById('main-content');
  if (!main) return;

  switch (uiState.activeTab) {
    case 'produccion':
      renderProduccionView(main, state, uiState);
      break;
    case 'insumos':
      renderInsumosView(main, state, uiState);
      break;
    case 'ventas':
      renderVentasView(main, state, uiState);
      break;
    case 'finanzas':
      renderFinanzasView(main, state, uiState);
      break;
    case 'estadisticas':
      renderEstadisticasView(main, state, uiState);
      break;
    case 'config':
      renderConfigView(main, state, uiState);
      break;
    default:
      renderProduccionView(main, state, uiState);
  }
}

function renderApp(state) {
  syncAuthFromSettings(state.settings);

  if (!isSessionUnlocked()) {
    const hasAuth = Boolean(getStoredAuth(state.settings));
    const authEl = document.getElementById('auth-screen');
    const needsRender = !authEl || authEl.innerHTML.trim() === '' || uiState.lastRenderedAuthState !== hasAuth;
    if (needsRender) {
      uiState.lastRenderedAuthState = hasAuth;
      renderAuthScreen(state, () => {
        if (store.syncStatus.mode === 'cloud') {
          store.syncNow({ force: true }).then(() => store.refreshBcvRate({ silent: true }));
        } else {
          store.refreshBcvRate({ silent: true });
        }
        renderApp(store.getSnapshot());
      }, state.syncStatus?.error || '');
    }
    return;
  }

  document.body.classList.remove('is-locked');
  checkAndNotifyNewIncoming(state);
  renderHeaderAndNav(state);

  const mainEl = document.getElementById('main-content');
  const activeEl = document.activeElement;
  const isTypingInMain = Boolean(
    mainEl &&
    activeEl &&
    mainEl.contains(activeEl) &&
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeEl.tagName)
  );

  if (isTypingInMain) {
    if (!uiState.deferredRenderBound) {
      uiState.deferredRenderBound = true;
      activeEl.addEventListener('blur', () => {
        uiState.deferredRenderBound = false;
        setTimeout(() => {
          const curActive = document.activeElement;
          if (!mainEl.contains(curActive) || !['INPUT', 'SELECT', 'TEXTAREA'].includes(curActive?.tagName)) {
            renderMainContent(store.getSnapshot());
          }
        }, 120);
      }, { once: true });
    }
  } else {
    renderMainContent(state);
  }
  refreshAuditModalIfOpen(state);
}

function setupGlobalEvents() {
  document.querySelectorAll('[data-role-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isCampoSession()) {
        showToast('Sesión limitada a Campo. Ingresa con contraseña Admin para cambiar.', 'warning');
        return;
      }
      uiState.role = btn.dataset.roleBtn;
      localStorage.setItem(ROLE_STORAGE_KEY, uiState.role);
      const visible = getVisibleTabs();
      if (!visible.some((t) => t.id === uiState.activeTab)) {
        uiState.activeTab = visible[0].id;
      }
      renderApp(store.getSnapshot());
    });
  });

  document.getElementById('btn-header-excel')?.addEventListener('click', () => {
    exportToExcel(store.getSnapshot());
  });

  document.getElementById('btn-header-notifications')?.addEventListener('click', () => {
    openNotificationsModal(store.getSnapshot(), {
      onGoVentas: () => {
        if (uiState.role === 'campo') {
          uiState.role = 'all';
          localStorage.setItem(ROLE_STORAGE_KEY, 'all');
        }
        uiState.activeTab = 'ventas';
        renderApp(store.getSnapshot());
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });

  document.getElementById('btn-lock-app')?.addEventListener('click', () => {
    uiState.lastRenderedAuthState = null;
    lockApp();
  });

  document.getElementById('sync-status-badge')?.addEventListener('click', async () => {
    if (store.syncStatus.mode !== 'cloud') return;
    const ok = await store.syncNow({ force: true });
    if (ok) {
      showToast('Datos sincronizados con la nube');
    } else {
      showToast(store.syncStatus.error || 'Sin conexión: cambios guardados localmente', 'warning');
    }
  });

  document.getElementById('live-audit-bar')?.addEventListener('click', () => {
    openAuditModal(store.getSnapshot());
  });

  document.querySelector('a.btn-header-dashboard')?.addEventListener('click', (e) => {
    const closedAt = Number(document.body.dataset.modalClosedAt) || 0;
    if (closedAt && Date.now() - closedAt < 450) {
      e.preventDefault();
      e.stopPropagation();
    }
  });

  // PWA Install Prompt
  const installBtn = document.getElementById('btn-install-pwa');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    uiState.deferredInstallPrompt = e;
    if (installBtn) installBtn.hidden = false;
  });

  installBtn?.addEventListener('click', async () => {
    if (!uiState.deferredInstallPrompt) return;
    uiState.deferredInstallPrompt.prompt();
    await uiState.deferredInstallPrompt.userChoice;
    uiState.deferredInstallPrompt = null;
    installBtn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    if (installBtn) installBtn.hidden = true;
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js').then((reg) => {
        reg.update().catch(() => {});
      }).catch((err) => {
        console.warn('No se pudo registrar el Service Worker:', err);
      });
    });
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  setupGlobalEvents();
  registerServiceWorker();
  if (isSessionUnlocked()) {
    unlockApp();
  }
  store.subscribe((state) => renderApp(state));
  store.subscribeStatus((state) => renderSyncBadge(state));
  await store.init();
  if (isSessionUnlocked()) {
    store.refreshBcvRate({ silent: true });
  }
});
