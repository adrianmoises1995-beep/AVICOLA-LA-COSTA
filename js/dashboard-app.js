import { store } from './store.js';
import { getTotalAves } from './calculations.js';
import { exportToExcel } from './excel-export.js';
import { syncAuthFromSettings, isSessionUnlocked, getStoredAuth, isCampoSession } from './auth.js';
import { renderAuthScreen, unlockApp } from './auth-ui.js';
import { showToast } from './ui-helpers.js';
import {
  getPendingNotifications,
  checkAndNotifyNewIncoming,
  openNotificationsModal
} from './notifications-ui.js';
import { renderDashboardView } from './views-dashboard.js';

const dashState = {
  tasaSimulada: null,
  rentGranularity: 'mes', // 'dia' | 'semana' | 'mes'
  rateTableMode: 'fecha', // 'fecha' | 'tasa'
  selectedEggType: null,
  selectedRateIdx: null,
  selectedProfitIdx: null,
  lastRenderedAuthState: null
};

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
      text = syncStatus.pendingWrites ? '⏳ Pendiente' : '📡 Offline';
    } else {
      cls = 'sync-ok';
      text = '☁️ En vivo';
    }
  }
  syncBadge.className = `sync-badge ${cls}`;
  syncBadge.textContent = text;
}

function renderDashboardApp(state) {
  syncAuthFromSettings(state.settings);

  if (!isSessionUnlocked()) {
    const hasAuth = Boolean(getStoredAuth(state.settings));
    const authEl = document.getElementById('auth-screen');
    const needsRender = !authEl || authEl.innerHTML.trim() === '' || dashState.lastRenderedAuthState !== hasAuth;
    if (needsRender) {
      dashState.lastRenderedAuthState = hasAuth;
      renderAuthScreen(state, () => {
        if (store.syncStatus.mode === 'cloud') {
          store.syncNow({ force: true }).then(() => store.refreshBcvRate({ silent: true }));
        } else {
          store.refreshBcvRate({ silent: true });
        }
        renderDashboardApp(store.getSnapshot());
      }, state.syncStatus?.error || '');
    }
    return;
  }

  if (isCampoSession()) {
    window.location.replace('./index.html');
    return;
  }

  document.body.classList.remove('is-locked');
  checkAndNotifyNewIncoming(state);
  renderSyncBadge(state);

  const nameEl = document.getElementById('dash-farm-name');
  const subEl = document.getElementById('dash-farm-sub');
  const totalAves = getTotalAves(state.settings, state.mortalities || []);
  if (nameEl) nameEl.textContent = `Tablero — ${state.settings?.nombreGranja || 'Granja Avícola La Costa'}`;
  if (subEl) subEl.textContent = `${totalAves} aves activas · Panel ejecutivo interactivo`;

  const { totalCount } = getPendingNotifications(state);
  const badge = document.getElementById('dash-notif-badge');
  const bell = document.getElementById('btn-dash-notifications');
  if (badge) {
    badge.textContent = String(totalCount);
    badge.hidden = totalCount <= 0;
  }
  if (bell) bell.classList.toggle('has-alerts', totalCount > 0);

  const main = document.getElementById('dashboard-main');
  if (!main) return;
  const active = document.activeElement;
  if (active && main.contains(active) && active.id === 'dash-tasa-input') {
    return;
  }
  renderDashboardView(main, state, dashState, () => renderDashboardView(main, store.getSnapshot(), dashState, rerender));
}

function rerender() {
  const main = document.getElementById('dashboard-main');
  if (main) {
    renderDashboardView(main, store.getSnapshot(), dashState, rerender);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('btn-dash-excel')?.addEventListener('click', () => {
    exportToExcel(store.getSnapshot());
  });
  document.getElementById('btn-dash-notifications')?.addEventListener('click', () => {
    openNotificationsModal(store.getSnapshot(), {
      onGoVentas: () => {
        window.location.href = './index.html';
      }
    });
  });
  document.getElementById('sync-status-badge')?.addEventListener('click', async () => {
    if (store.syncStatus.mode !== 'cloud') return;
    const ok = await store.syncNow({ force: true });
    showToast(ok ? 'Tablero actualizado en vivo' : (store.syncStatus.error || 'Sin conexión'), ok ? 'success' : 'warning');
  });

  if (isSessionUnlocked()) {
    unlockApp();
  }
  store.subscribe((state) => renderDashboardApp(state));
  store.subscribeStatus((state) => renderSyncBadge(state));
  await store.init();
  if (isSessionUnlocked()) {
    store.refreshBcvRate({ silent: true });
  }
});
