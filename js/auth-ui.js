import { store } from './store.js';
import {
  getStoredAuth,
  createPasswordCredentials,
  verifyPasswordWithRole,
  isSessionUnlocked,
  setSessionUnlocked,
  checkBiometricCapability,
  getRegisteredBiometricId,
  registerBiometric,
  verifyBiometric
} from './auth.js';
import { escapeHtml, showToast } from './ui-helpers.js';

let cachedBioCap = null;

async function getBioCap() {
  if (!cachedBioCap) {
    cachedBioCap = await checkBiometricCapability();
  }
  return cachedBioCap;
}

export function lockApp() {
  setSessionUnlocked(false);
  document.body.classList.add('is-locked');
  renderAuthScreen(store.getSnapshot());
}

export function unlockApp(onUnlocked, role = null) {
  setSessionUnlocked(true, role || 'admin');
  document.body.classList.remove('is-locked');
  const root = document.getElementById('auth-screen');
  if (root) {
    root.hidden = true;
    root.innerHTML = '';
  }
  if (typeof onUnlocked === 'function') onUnlocked();
}

export async function renderAuthScreen(state, onUnlocked, errorMsg = '') {
  const root = document.getElementById('auth-screen');
  if (!root) return;

  if (isSessionUnlocked()) {
    document.body.classList.remove('is-locked');
    root.hidden = true;
    root.innerHTML = '';
    return;
  }

  document.body.classList.add('is-locked');
  root.hidden = false;

  const settings = state?.settings || {};
  const farmName = settings.nombreGranja || 'Granja Avícola La Costa';
  const auth = getStoredAuth(settings);
  const bioCap = await getBioCap();
  const hasBio = Boolean(getRegisteredBiometricId()) && bioCap.supported;

  if (!auth) {
    // Primera vez: configurar contraseña
    root.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-card">
          <div class="auth-hero">
            <img src="./assets/farm-hero.jpg" alt="${escapeHtml(farmName)}" class="auth-hero-img" />
            <div class="auth-hero-scrim" aria-hidden="true"></div>
            <span class="auth-hero-pill">Configuración inicial</span>
          </div>
          <div class="auth-card-body">
            <div class="auth-brand">
              <div class="auth-logo-badge" aria-hidden="true">
                <svg viewBox="0 0 512 512" width="100%" height="100%">
                  <defs>
                    <linearGradient id="authEggGrad1" x1="0" y1="0" x2="0.4" y2="1">
                      <stop offset="0%" stop-color="#FFFDF7"/>
                      <stop offset="100%" stop-color="#FDE68A"/>
                    </linearGradient>
                  </defs>
                  <path d="M256 98c-58 0-112 96-112 184 0 74 48 124 112 124s112-50 112-124c0-88-54-184-112-184z" fill="url(#authEggGrad1)" stroke="#FBBF24" stroke-width="14"/>
                  <ellipse cx="220" cy="205" rx="22" ry="38" transform="rotate(-18 220 205)" fill="#FFFFFF" opacity="0.78"/>
                </svg>
              </div>
              <h1>${escapeHtml(farmName)}</h1>
              <p class="muted">Configura tu contraseña de acceso (primera vez)</p>
            </div>

            ${errorMsg ? `<div class="auth-error">${escapeHtml(errorMsg)}</div>` : ''}

            <form id="auth-setup-form" class="auth-form">
              <label class="field">
                <span>Crea una contraseña (mínimo 4 caracteres)</span>
                <div class="pass-input-wrap">
                  <input type="password" id="auth-new-pass" minlength="4" autocomplete="new-password" placeholder="Escribe tu contraseña" required />
                  <button type="button" class="btn-eye" data-toggle-pass="auth-new-pass" aria-label="Ver contraseña">👁️</button>
                </div>
              </label>

              <label class="field">
                <span>Confirma la contraseña</span>
                <div class="pass-input-wrap">
                  <input type="password" id="auth-confirm-pass" minlength="4" autocomplete="new-password" placeholder="Repite tu contraseña" required />
                  <button type="button" class="btn-eye" data-toggle-pass="auth-confirm-pass" aria-label="Ver contraseña">👁️</button>
                </div>
              </label>

              ${bioCap.supported ? `
                <label class="auth-check">
                  <input type="checkbox" id="auth-enable-bio" checked />
                  <span>👆 Activar también ingreso con <strong>huella dactilar</strong> en este teléfono</span>
                </label>
              ` : `
                <p class="muted small">ℹ️ Ingreso biométrico disponible al abrir el enlace seguro HTTPS en tu celular.</p>
              `}

              <button type="submit" class="btn btn-primary btn-lg btn-block">
                🔐 Guardar Contraseña y Entrar
              </button>
            </form>
          </div>
        </div>
      </div>
    `;

    bindPasswordToggles(root);

    root.querySelector('#auth-setup-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pass = root.querySelector('#auth-new-pass').value;
      const confirm = root.querySelector('#auth-confirm-pass').value;

      if (pass.length < 4) {
        renderAuthScreen(store.getSnapshot(), onUnlocked, 'La contraseña debe tener al menos 4 caracteres.');
        return;
      }
      if (pass !== confirm) {
        renderAuthScreen(store.getSnapshot(), onUnlocked, 'Las contraseñas no coinciden.');
        return;
      }

      const secObj = await createPasswordCredentials(pass);
      const currentSettings = store.getSnapshot().settings;
      await store.saveSettings({
        ...currentSettings,
        security: secObj
      });

      const wantBio = Boolean(root.querySelector('#auth-enable-bio')?.checked);
      if (wantBio && bioCap.supported) {
        try {
          await registerBiometric();
          showToast('Contraseña y huella dactilar configuradas');
        } catch (err) {
          showToast('Contraseña guardada. Puedes activar la huella luego en Ajustes.', 'warning');
        }
      } else {
        showToast('Contraseña configurada correctamente');
      }

      unlockApp(onUnlocked);
    });
    return;
  }

  // Login normal (contraseña ya configurada)
  root.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-hero">
          <img src="./assets/farm-hero.jpg" alt="${escapeHtml(farmName)}" class="auth-hero-img" />
          <div class="auth-hero-scrim" aria-hidden="true"></div>
          <span class="auth-hero-pill">🔒 Acceso privado</span>
        </div>
        <div class="auth-card-body">
          <div class="auth-brand">
            <div class="auth-logo-badge" aria-hidden="true">
              <svg viewBox="0 0 512 512" width="100%" height="100%">
                <defs>
                  <linearGradient id="authEggGrad2" x1="0" y1="0" x2="0.4" y2="1">
                    <stop offset="0%" stop-color="#FFFDF7"/>
                    <stop offset="100%" stop-color="#FDE68A"/>
                  </linearGradient>
                </defs>
                <path d="M256 98c-58 0-112 96-112 184 0 74 48 124 112 124s112-50 112-124c0-88-54-184-112-184z" fill="url(#authEggGrad2)" stroke="#FBBF24" stroke-width="14"/>
                <ellipse cx="220" cy="205" rx="22" ry="38" transform="rotate(-18 220 205)" fill="#FFFFFF" opacity="0.78"/>
              </svg>
            </div>
            <h1>${escapeHtml(farmName)}</h1>
            <p class="muted">Gestión avícola en tiempo real</p>
          </div>

          ${errorMsg ? `<div class="auth-error">${escapeHtml(errorMsg)}</div>` : ''}

          ${hasBio ? `
            <button type="button" id="btn-auth-biometric" class="btn btn-bio btn-lg btn-block">
              👆 Ingresar con Huella Dactilar
            </button>
            <div class="auth-divider"><span>o con tu contraseña</span></div>
          ` : ''}

          <form id="auth-login-form" class="auth-form">
            <label class="field">
              <span>Contraseña</span>
              <div class="pass-input-wrap">
                <input type="password" id="auth-pass" autocomplete="current-password" placeholder="Ingresa tu contraseña" required />
                <button type="button" class="btn-eye" data-toggle-pass="auth-pass" aria-label="Ver contraseña">👁️</button>
              </div>
            </label>

            ${bioCap.supported && !hasBio ? `
              <label class="auth-check">
                <input type="checkbox" id="auth-enroll-bio-login" />
                <span>👆 Activar <strong>huella dactilar</strong> en este teléfono para futuros ingresos</span>
              </label>
            ` : ''}

            <button type="submit" class="btn btn-primary btn-lg btn-block">
              🔓 Ingresar
            </button>
          </form>
        </div>
      </div>
    </div>
  `;

  bindPasswordToggles(root);

  root.querySelector('#btn-auth-biometric')?.addEventListener('click', async () => {
    try {
      await verifyBiometric();
      unlockApp(onUnlocked);
      showToast('Acceso verificado con huella');
    } catch (err) {
      renderAuthScreen(
        store.getSnapshot(),
        onUnlocked,
        'Verificación con huella cancelada o no reconocida. Puedes intentar de nuevo o usar tu contraseña.'
      );
    }
  });

  root.querySelector('#auth-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pass = root.querySelector('#auth-pass').value;
    const role = await verifyPasswordWithRole(pass, store.getSnapshot().settings);
    if (!role) {
      renderAuthScreen(store.getSnapshot(), onUnlocked, 'Contraseña incorrecta. Verifica e intenta nuevamente.');
      return;
    }

    const enrollBio = Boolean(root.querySelector('#auth-enroll-bio-login')?.checked);
    if (enrollBio && bioCap.supported && role === 'admin') {
      try {
        await registerBiometric();
        showToast('Huella activada para próximos ingresos');
      } catch {
        showToast('Ingresaste correctamente. Puedes activar la huella en Ajustes.', 'warning');
      }
    }

    unlockApp(onUnlocked, role);
  });
}

function bindPasswordToggles(root) {
  root.querySelectorAll('[data-toggle-pass]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inp = root.querySelector(`#${btn.dataset.togglePass}`);
      if (!inp) return;
      const isHidden = inp.type === 'password';
      inp.type = isHidden ? 'text' : 'password';
      btn.textContent = isHidden ? '🙈' : '👁️';
    });
  });
}
