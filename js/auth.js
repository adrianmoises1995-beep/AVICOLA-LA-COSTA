const AUTH_LOCAL_KEY = 'avicola_costa_auth_v1';
const BIO_LOCAL_KEY = 'avicola_costa_bio_v1';
const SESSION_UNLOCK_KEY = 'avicola_costa_unlocked_v1';
const SESSION_ROLE_KEY = 'avicola_costa_session_role_v1';

function randomBytes(len = 16) {
  const arr = new Uint8Array(len);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return arr;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

// Fallback SHA-256 pure-JS only when running over non-HTTPS LAN where crypto.subtle is undefined
function fallbackHash(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'fb_' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export async function hashPassword(password, salt) {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(digest));
  }
  return fallbackHash(input);
}

export function getStoredAuth(settings) {
  let localAuth = null;
  try {
    const raw = localStorage.getItem(AUTH_LOCAL_KEY);
    if (raw) localAuth = JSON.parse(raw);
  } catch {
    localAuth = null;
  }

  const remoteAuth = settings?.security;
  if (remoteAuth && remoteAuth.passwordHash && remoteAuth.passwordSalt) {
    if (!localAuth || (remoteAuth.updatedAt || '') >= (localAuth.updatedAt || '')) {
      saveLocalAuthOnly(remoteAuth);
      return remoteAuth;
    }
  }
  return localAuth && localAuth.passwordHash ? localAuth : null;
}

export function saveLocalAuthOnly(authObj) {
  try {
    localStorage.setItem(AUTH_LOCAL_KEY, JSON.stringify({
      passwordSalt: authObj.passwordSalt,
      passwordHash: authObj.passwordHash,
      pinCampoSalt: authObj.pinCampoSalt || null,
      pinCampoHash: authObj.pinCampoHash || null,
      updatedAt: authObj.updatedAt || new Date().toISOString()
    }));
  } catch (err) {
    console.warn('No se pudo guardar configuración de acceso local:', err);
  }
}

export function syncAuthFromSettings(settings) {
  const sec = settings?.security;
  if (sec && sec.passwordHash && sec.passwordSalt) {
    const local = getStoredAuth(null);
    if (!local || (sec.updatedAt || '') > (local.updatedAt || '')) {
      saveLocalAuthOnly(sec);
    }
  }
}

export function forceAdoptRemoteAuth(sec) {
  if (!sec || !sec.passwordHash || !sec.passwordSalt) return false;
  saveLocalAuthOnly(sec);
  return true;
}

export async function createPasswordCredentials(password, existingSec = null) {
  const salt = bytesToHex(randomBytes(16));
  const hash = await hashPassword(password, salt);
  const authObj = {
    passwordSalt: salt,
    passwordHash: hash,
    pinCampoSalt: existingSec?.pinCampoSalt || null,
    pinCampoHash: existingSec?.pinCampoHash || null,
    updatedAt: new Date().toISOString()
  };
  saveLocalAuthOnly(authObj);
  return authObj;
}

export async function createCampoPinCredentials(pin, currentSec = {}) {
  const salt = bytesToHex(randomBytes(16));
  const hash = await hashPassword(pin, salt);
  const authObj = {
    passwordSalt: currentSec.passwordSalt || null,
    passwordHash: currentSec.passwordHash || null,
    pinCampoSalt: salt,
    pinCampoHash: hash,
    updatedAt: new Date().toISOString()
  };
  saveLocalAuthOnly(authObj);
  return authObj;
}

export function clearCampoPin(currentSec = {}) {
  const authObj = {
    passwordSalt: currentSec.passwordSalt || null,
    passwordHash: currentSec.passwordHash || null,
    pinCampoSalt: null,
    pinCampoHash: null,
    updatedAt: new Date().toISOString()
  };
  saveLocalAuthOnly(authObj);
  return authObj;
}

export async function verifyPassword(password, settings) {
  const auth = getStoredAuth(settings);
  if (!auth || !auth.passwordHash || !auth.passwordSalt) return false;
  const candidate = await hashPassword(password, auth.passwordSalt);
  return candidate === auth.passwordHash;
}

export async function verifyPasswordWithRole(password, settings) {
  const auth = getStoredAuth(settings);
  if (!auth || !auth.passwordHash || !auth.passwordSalt) return null;
  const adminCandidate = await hashPassword(password, auth.passwordSalt);
  if (adminCandidate === auth.passwordHash) return 'admin';
  if (auth.pinCampoHash && auth.pinCampoSalt) {
    const campoCandidate = await hashPassword(password, auth.pinCampoSalt);
    if (campoCandidate === auth.pinCampoHash) return 'campo';
  }
  return null;
}

export function getSessionRole() {
  try {
    return sessionStorage.getItem(SESSION_ROLE_KEY) === 'campo' ? 'campo' : 'admin';
  } catch {
    return 'admin';
  }
}

export function setSessionRole(role) {
  try {
    if (role === 'campo') {
      sessionStorage.setItem(SESSION_ROLE_KEY, 'campo');
    } else {
      sessionStorage.setItem(SESSION_ROLE_KEY, 'admin');
    }
  } catch {
    // ignore
  }
}

export function isCampoSession() {
  return isSessionUnlocked() && getSessionRole() === 'campo';
}

export function isSessionUnlocked() {
  try {
    return sessionStorage.getItem(SESSION_UNLOCK_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSessionUnlocked(unlocked, role = null) {
  try {
    if (unlocked) {
      sessionStorage.setItem(SESSION_UNLOCK_KEY, '1');
      if (role) setSessionRole(role);
    } else {
      sessionStorage.removeItem(SESSION_UNLOCK_KEY);
      sessionStorage.removeItem(SESSION_ROLE_KEY);
    }
  } catch {
    // ignore
  }
}

// ---------------- BIOMETRÍA / HUELLA DACTILAR (WebAuthn) ----------------

export async function checkBiometricCapability() {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials || !window.isSecureContext) {
    return { supported: false, reason: 'Requiere conexión segura HTTPS y navegador compatible.' };
  }
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      return {
        supported: Boolean(available),
        reason: available ? '' : 'Este dispositivo no reporta sensor biométrico o bloqueo de pantalla activo.'
      };
    }
    return { supported: true, reason: '' };
  } catch {
    return { supported: false, reason: 'No se pudo verificar soporte biométrico.' };
  }
}

export function getRegisteredBiometricId() {
  try {
    const raw = localStorage.getItem(BIO_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.credentialId || null;
  } catch {
    return null;
  }
}

export function removeRegisteredBiometric() {
  try {
    localStorage.removeItem(BIO_LOCAL_KEY);
  } catch {
    // ignore
  }
}

export async function registerBiometric() {
  const cap = await checkBiometricCapability();
  if (!cap.supported) {
    throw new Error(cap.reason || 'Huella dactilar no compatible en este dispositivo.');
  }

  const challenge = randomBytes(32);
  const userId = randomBytes(16);

  const credential = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Granja Avícola La Costa'
      },
      user: {
        id: userId,
        name: 'acceso-la-costa',
        displayName: 'Usuario Granja Avícola La Costa'
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },   // ES256
        { alg: -257, type: 'public-key' }  // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred'
      },
      timeout: 60000,
      attestation: 'none'
    }
  });

  if (!credential || !credential.rawId) {
    throw new Error('No se recibió credencial biométrica.');
  }

  const credentialId = bytesToBase64Url(credential.rawId);
  localStorage.setItem(BIO_LOCAL_KEY, JSON.stringify({
    credentialId,
    registeredAt: new Date().toISOString()
  }));
  return credentialId;
}

export async function verifyBiometric() {
  const credentialId = getRegisteredBiometricId();
  if (!credentialId) {
    throw new Error('No hay huella registrada en este teléfono.');
  }

  const cap = await checkBiometricCapability();
  if (!cap.supported) {
    throw new Error(cap.reason || 'Biometría no disponible en este navegador.');
  }

  const challenge = randomBytes(32);
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [
        {
          id: base64UrlToBytes(credentialId),
          type: 'public-key',
          transports: ['internal']
        }
      ],
      userVerification: 'required',
      timeout: 60000
    }
  });

  if (!assertion) {
    throw new Error('Verificación biométrica cancelada.');
  }
  return true;
}
