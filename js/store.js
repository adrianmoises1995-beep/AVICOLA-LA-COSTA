import { FIREBASE_CONFIG, FARM_ID, isFirebaseConfigured } from './firebase-config.js';
import {
  getStoredAuth,
  isSessionUnlocked,
  setSessionUnlocked,
  forceAdoptRemoteAuth
} from './auth.js';

const SYNC_API_URL = `/api/sync?farm=${encodeURIComponent(FARM_ID)}`;
const CLOUD_POLL_INTERVAL_MS = 25000;
const CLOUD_MIN_PULL_GAP_MS = 6000;
const MAX_AUDIT_LOGS = 200;
const DEVICE_ACTOR_KEY = 'avicola_costa_actor_v1';
const ROLE_STORAGE_KEY = 'avicola_leo_role_v1';

export function normalizeClientName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePhoneKey(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('0') && d.length === 11) d = `58${d.slice(1)}`;
  if (d.length === 10 && d.startsWith('4')) d = `58${d}`;
  return d;
}

export function getSavedDeviceName() {
  try {
    return (localStorage.getItem(DEVICE_ACTOR_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setSavedDeviceName(name) {
  try {
    const clean = String(name || '').trim();
    if (clean) {
      localStorage.setItem(DEVICE_ACTOR_KEY, clean);
    } else {
      localStorage.removeItem(DEVICE_ACTOR_KEY);
    }
  } catch {
    // ignore
  }
}

export function getCurrentActorInfo() {
  let role = 'all';
  try {
    role = localStorage.getItem(ROLE_STORAGE_KEY) || 'all';
  } catch {
    role = 'all';
  }
  const roleLabel = role === 'campo'
    ? 'Campo Producción'
    : role === 'admin'
      ? 'Admin'
      : 'Vista Completa';
  const customName = getSavedDeviceName();
  return {
    role,
    roleLabel,
    customName,
    actor: customName ? `${customName} · ${roleLabel}` : roleLabel
  };
}

function summarizeEggDiff(prev, next) {
  const parts = [];
  for (const t of EGG_TYPES) {
    const oldVal = Number(prev?.totalCartonesPorTipo?.[t]) || 0;
    const newVal = Number(next?.totalCartonesPorTipo?.[t]) || 0;
    if (oldVal !== newVal) {
      parts.push(`${t}: ${oldVal}→${newVal}c`);
    }
  }
  return parts;
}

function summarizeEggCounts(entry) {
  return EGG_TYPES
    .filter((t) => (Number(entry?.totalCartonesPorTipo?.[t]) || 0) > 0)
    .map((t) => `${t}: ${entry.totalCartonesPorTipo[t]}c`)
    .join(', ');
}

export const EGG_TYPES = ['Extra', 'A', 'B', 'C'];

export const DEFAULT_SETTINGS = {
  nombreGranja: 'Granja Avícola La Costa',
  moneda: '$',
  decimales: '2', // 'auto' | '0' | '2'
  tasaBCV: 939.32,
  tasaBCVAuto: true,
  tasaBCVUpdatedAt: null,
  tasaBCVSource: null,
  galpones: [
    { id: 'galpon-1', nombre: 'Galpón Principal', aves: 220, avesIniciales: 220, raza: 'Ponedoras Rojas (Ciclo Alto)' }
  ],
  equivalencias: {
    huevosPorCarton: 30,
    cartonesPorCaja: 12
  },
  precios: {
    Extra: { carton: 5.50, caja: 66.00 },
    A: { carton: 5.00, caja: 60.00 },
    B: { carton: 4.50, caja: 54.00 },
    C: { carton: 3.80, caja: 45.60 }
  },
  stockInicial: {
    Extra: 0,
    A: 0,
    B: 0,
    C: 0
  },
  stockInicialInsumos: {
    sacosAlimento: 0,
    separadores: 0,
    consumoAlimentoAuto: false,
    consumoAlimentoAutoDesde: null
  },
  referenciaSemanal: {
    sacosAlimentoSemana: 3.5,
    cajasHuevoSemana: 3.5
  },
  estructuraCostos: {
    sacosPorSemana: 3.5,
    precioSaco: 32.00,
    costoSeparadorPorCarton: 0.10,
    manoObraMensual: 150.00,
    manoObraModo: 'auto', // 'auto' | 'fijo'
    gastosOperativosMensuales: 45.00,
    valorInfraestructura: 3000.00,
    vidaUtilInfraMeses: 60,
    costoLoteAves: 1540.00,
    valorRescateLote: 330.00,
    cicloLoteMeses: 16,
    tratarAlimentoComoFijoLote: true
  },
  security: {
    passwordSalt: null,
    passwordHash: null,
    updatedAt: null
  },
  pagoMovil: {
    activo: true,
    banco: '0114 - Banco del Caribe',
    cedula: '24201758',
    telefono: '04145586243'
  }
};

const LOCAL_STORAGE_KEY = `avicola_leo_data_v1_${FARM_ID}`;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function mergeSettings(incoming) {
  const base = clone(DEFAULT_SETTINGS);
  if (!incoming || typeof incoming !== 'object') return base;
  const normalizedName = incoming.nombreGranja === 'Granja Avícola Leo'
    ? 'Granja Avícola La Costa'
    : incoming.nombreGranja;

  // Migrar configuración inicial antigua (COP) a USD estándares si no fue editada a dólares
  const isLegacyCopDefaults =
    incoming.precios?.Extra?.carton === 18000 &&
    incoming.precios?.A?.carton === 16500 &&
    incoming.estructuraCostos?.costoSeparadorPorCarton === 350;

  return {
    ...base,
    ...incoming,
    nombreGranja: normalizedName || base.nombreGranja,
    decimales: isLegacyCopDefaults ? base.decimales : (incoming.decimales || base.decimales),
    tasaBCV: Number(incoming.tasaBCV) > 0 ? Number(incoming.tasaBCV) : base.tasaBCV,
    equivalencias: { ...base.equivalencias, ...(incoming.equivalencias || {}) },
    precios: isLegacyCopDefaults
      ? base.precios
      : {
          Extra: { ...base.precios.Extra, ...(incoming.precios?.Extra || {}) },
          A: { ...base.precios.A, ...(incoming.precios?.A || {}) },
          B: { ...base.precios.B, ...(incoming.precios?.B || {}) },
          C: { ...base.precios.C, ...(incoming.precios?.C || {}) }
        },
    stockInicial: { ...base.stockInicial, ...(incoming.stockInicial || {}) },
    stockInicialInsumos: { ...base.stockInicialInsumos, ...(incoming.stockInicialInsumos || {}) },
    referenciaSemanal: { ...base.referenciaSemanal, ...(incoming.referenciaSemanal || {}) },
    estructuraCostos: isLegacyCopDefaults
      ? base.estructuraCostos
      : { ...base.estructuraCostos, ...(incoming.estructuraCostos || {}) },
    security: { ...base.security, ...(incoming.security || {}) },
    pagoMovil: incoming.pagoMovil && typeof incoming.pagoMovil === 'object'
      ? {
          activo: incoming.pagoMovil.activo !== false,
          banco: incoming.pagoMovil.banco !== undefined ? String(incoming.pagoMovil.banco) : base.pagoMovil.banco,
          cedula: incoming.pagoMovil.cedula !== undefined ? String(incoming.pagoMovil.cedula) : base.pagoMovil.cedula,
          telefono: incoming.pagoMovil.telefono !== undefined ? String(incoming.pagoMovil.telefono) : base.pagoMovil.telefono
        }
      : { ...base.pagoMovil },
    galpones: Array.isArray(incoming.galpones) && incoming.galpones.length > 0
      ? incoming.galpones
      : base.galpones
  };
}

export function generateId(prefix = 'rec') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

class DataStore {
  constructor() {
    this.state = {
      settings: clone(DEFAULT_SETTINGS),
      productions: [],
      sales: [],
      clients: [],
      expenses: [],
      mortalities: [],
      feedConsumptions: [],
      losses: [],
      orders: [],
      paymentReports: [],
      rateHistory: [],
      auditLogs: []
    };
    this.syncStatus = {
      mode: 'local', // 'local' | 'cloud' | 'firebase'
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      pendingWrites: false,
      fromCache: false,
      lastSyncedAt: null,
      error: null
    };
    this.listeners = new Set();
    this.statusListeners = new Set();
    this.fb = null; // Holds Firestore handles when active
    this.cloudMeta = {
      pendingCloudSync: false,
      settingsUpdatedAt: '',
      etag: null,
      prevAuthHash: '',
      deleted: {
        productions: {},
        sales: {},
        clients: {},
        expenses: {},
        mortalities: {},
        feedConsumptions: {},
        losses: {},
        orders: {},
        paymentReports: {},
        rateHistory: {},
        auditLogs: {}
      }
    };
    this.cloudSyncTimer = null;
    this.cloudPushTimer = null;
    this.cloudSyncInFlight = null;
    this.lastCloudPullAt = 0;
    this.pendingFlags = {
      settings: false,
      productions: false,
      sales: false,
      clients: false,
      expenses: false,
      mortalities: false,
      feedConsumptions: false,
      losses: false,
      orders: false,
      paymentReports: false,
      rateHistory: false,
      auditLogs: false
    };
    this.unsubscribers = [];
  }

  subscribe(fn) {
    this.listeners.add(fn);
    fn(this.getSnapshot());
    return () => this.listeners.delete(fn);
  }

  subscribeStatus(fn) {
    this.statusListeners.add(fn);
    fn(this.getSnapshot());
    return () => this.statusListeners.delete(fn);
  }

  notifyStatus() {
    const snap = this.getSnapshot();
    this.statusListeners.forEach((fn) => {
      try {
        fn(snap);
      } catch (err) {
        console.error('Error in status listener:', err);
      }
    });
  }

  notify() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch (err) {
        console.error('Error in store listener:', err);
      }
    });
  }

  getSnapshot() {
    return {
      ...this.state,
      syncStatus: { ...this.syncStatus }
    };
  }

  loadLocal() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.state.settings = mergeSettings(parsed.settings);
        this.state.productions = Array.isArray(parsed.productions) ? parsed.productions : [];
        this.state.sales = Array.isArray(parsed.sales) ? parsed.sales : [];
        this.state.clients = Array.isArray(parsed.clients) ? parsed.clients : [];
        this.state.expenses = Array.isArray(parsed.expenses) ? parsed.expenses : [];
        this.state.mortalities = Array.isArray(parsed.mortalities) ? parsed.mortalities : [];
        this.state.feedConsumptions = Array.isArray(parsed.feedConsumptions) ? parsed.feedConsumptions : [];
        this.state.losses = Array.isArray(parsed.losses) ? parsed.losses : [];
        this.state.orders = Array.isArray(parsed.orders) ? parsed.orders : [];
        this.state.paymentReports = Array.isArray(parsed.paymentReports) ? parsed.paymentReports : [];
        this.state.rateHistory = Array.isArray(parsed.rateHistory) ? parsed.rateHistory : [];
        this.state.auditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [];
        if (parsed._cloudMeta && typeof parsed._cloudMeta === 'object') {
          this.cloudMeta = {
            ...this.cloudMeta,
            ...parsed._cloudMeta,
            deleted: {
              ...this.cloudMeta.deleted,
              ...(parsed._cloudMeta.deleted || {})
            }
          };
          this.syncStatus.pendingWrites = Boolean(this.cloudMeta.pendingCloudSync);
        }
      }
    } catch (err) {
      console.warn('No se pudo leer almacenamiento local:', err);
    }
  }

  saveLocal() {
    try {
      localStorage.setItem(
        LOCAL_STORAGE_KEY,
        JSON.stringify({ ...this.state, _cloudMeta: this.cloudMeta })
      );
    } catch (err) {
      console.warn('No se pudo guardar en almacenamiento local:', err);
    }
  }

  async init() {
    this.loadLocal();

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.syncStatus.online = true;
        this.notify();
        if (this.syncStatus.mode === 'cloud') {
          this.syncNow({ force: true });
        }
      });
      window.addEventListener('offline', () => {
        this.syncStatus.online = false;
        this.notify();
      });
    }

    if (!isFirebaseConfigured()) {
      await this.initCloudSync();
      return;
    }

    try {
      const [appMod, fsMod] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')
      ]);

      const app = appMod.getApps().length
        ? appMod.getApp()
        : appMod.initializeApp(FIREBASE_CONFIG);

      const db = fsMod.getFirestore(app);

      // Activar persistencia offline en IndexedDB para el galpón sin señal
      try {
        await fsMod.enableIndexedDbPersistence(db);
      } catch (err) {
        if (err.code === 'failed-precondition') {
          console.warn('Persistencia offline limitada: hay otra pestaña abierta.');
        } else if (err.code === 'unimplemented') {
          console.warn('Este navegador no soporta persistencia offline en IndexedDB.');
        } else {
          console.warn('Aviso al activar IndexedDB persistence:', err);
        }
      }

      this.fb = { db, fsMod };
      this.syncStatus.mode = 'firebase';
      this.syncStatus.error = null;
      this.attachFirestoreListeners();
      this.notify();
    } catch (err) {
      console.error('Error al inicializar Firebase:', err);
      this.syncStatus.mode = 'local';
      this.syncStatus.error = `Error conectando Firebase (${err.message}). Usando modo local.`;
      this.notify();
    }
  }

  attachFirestoreListeners() {
    const { db, fsMod } = this.fb;
    const { doc, collection, onSnapshot, setDoc } = fsMod;

    // 1. Settings document
    const settingsRef = doc(db, 'farms', FARM_ID, 'meta', 'settings');
    const unsubSettings = onSnapshot(
      settingsRef,
      { includeMetadataChanges: true },
      async (snap) => {
        this.updateSyncMeta('settings', snap.metadata);
        if (snap.exists()) {
          this.state.settings = mergeSettings(snap.data());
          this.saveLocal();
          this.notify();
        } else {
          // Sembrar configuración inicial si la base de datos está nueva
          try {
            await setDoc(settingsRef, this.state.settings, { merge: true });
          } catch (e) {
            console.warn('Esperando conexión para sembrar configuración inicial:', e);
          }
        }
      },
      (err) => this.handleFirestoreError(err)
    );
    this.unsubscribers.push(unsubSettings);

    // 2. Collections
    const cols = ['productions', 'sales', 'clients', 'expenses', 'mortalities', 'feedConsumptions', 'losses', 'orders', 'paymentReports', 'rateHistory', 'auditLogs'];
    for (const colName of cols) {
      const colRef = collection(db, 'farms', FARM_ID, colName);
      const unsub = onSnapshot(
        colRef,
        { includeMetadataChanges: true },
        (querySnap) => {
          this.updateSyncMeta(colName, querySnap.metadata);
          const items = [];
          querySnap.forEach((docSnap) => {
            items.push({ id: docSnap.id, ...docSnap.data() });
          });
          this.state[colName] = items;
          this.saveLocal();
          this.notify();
        },
        (err) => this.handleFirestoreError(err)
      );
      this.unsubscribers.push(unsub);
    }
  }

  updateSyncMeta(key, metadata) {
    this.pendingFlags[key] = Boolean(metadata?.hasPendingWrites);
    this.syncStatus.pendingWrites = Object.values(this.pendingFlags).some(Boolean);
    this.syncStatus.fromCache = Boolean(metadata?.fromCache);
    if (!this.syncStatus.pendingWrites && !metadata?.fromCache) {
      this.syncStatus.lastSyncedAt = new Date().toISOString();
    }
  }

  getCloudAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    const auth = getStoredAuth(this.state.settings);
    if (auth?.passwordHash) {
      headers['x-farm-auth'] = auth.passwordHash;
    }
    return headers;
  }

  reconcileCloudSecurity(cloudSec, nombreGranja = null) {
    if (!cloudSec || !cloudSec.passwordHash || !cloudSec.passwordSalt) return false;
    const localAuth = getStoredAuth(null);
    if (localAuth?.passwordHash === cloudSec.passwordHash) return false;

    // Si este dispositivo acaba de cambiar la clave intencionalmente, conservar prevAuthHash para autorizar POST
    if (this.cloudMeta.prevAuthHash && this.cloudMeta.prevAuthHash === cloudSec.passwordHash) {
      return false;
    }

    forceAdoptRemoteAuth(cloudSec);
    this.state.settings = mergeSettings({
      ...this.state.settings,
      ...(nombreGranja ? { nombreGranja } : {}),
      security: cloudSec
    });
    if (this.hasLocalOnlyData()) {
      this.cloudMeta.pendingCloudSync = true;
      this.syncStatus.pendingWrites = true;
    }
    setSessionUnlocked(false);
    this.syncStatus.error = 'Ingresa la contraseña de la granja para sincronizar con el otro teléfono.';
    this.saveLocal();
    return true;
  }

  async initCloudSync() {
    try {
      const res = await fetch(`${SYNC_API_URL}&mode=auth`, { cache: 'no-store' });
      if (res.status === 404 || res.status === 503) {
        this.syncStatus.mode = 'local';
        this.notify();
        return;
      }
      this.syncStatus.mode = 'cloud';
      if (res.ok) {
        const authMeta = await res.json();
        if (authMeta.security?.passwordHash) {
          this.reconcileCloudSecurity(authMeta.security, authMeta.nombreGranja);
        }
        if (!authMeta.exists && (this.hasLocalOnlyData() || getStoredAuth(this.state.settings))) {
          this.cloudMeta.pendingCloudSync = true;
          this.syncStatus.pendingWrites = true;
        } else if (authMeta.exists && !this.cloudMeta.etag && this.hasLocalOnlyData()) {
          // Primer contacto con la nube teniendo datos locales previos: fusionar en POST tras validar clave
          this.cloudMeta.pendingCloudSync = true;
          this.syncStatus.pendingWrites = true;
        }
      }
    } catch (err) {
      // Si el dispositivo abre offline, mantener modo nube en espera de señal
      if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
        this.syncStatus.mode = 'cloud';
        this.syncStatus.fromCache = true;
      } else {
        this.syncStatus.mode = 'local';
      }
      console.warn('Sincronización en espera de red:', err?.message || err);
    }

    if (this.syncStatus.mode === 'cloud') {
      this.attachCloudListeners();
      this.notify();
      if (isSessionUnlocked() || !getStoredAuth(this.state.settings)) {
        await this.syncNow({ force: true });
      }
    } else {
      this.notify();
    }
  }

  attachCloudListeners() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.syncStatus.mode === 'cloud') {
          this.syncNow({ force: false });
        }
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', () => {
        if (this.syncStatus.mode === 'cloud') {
          this.syncNow({ force: false });
        }
      });
      if (this.cloudSyncTimer) clearInterval(this.cloudSyncTimer);
      this.cloudSyncTimer = setInterval(() => {
        if (
          this.syncStatus.mode === 'cloud' &&
          this.syncStatus.online &&
          document.visibilityState === 'visible' &&
          (isSessionUnlocked() || !getStoredAuth(this.state.settings))
        ) {
          this.syncNow({ force: false });
        }
      }, CLOUD_POLL_INTERVAL_MS);
    }
  }

  applyCloudDocument(doc, etag = null) {
    if (!doc || !doc.state) return;
    this.state = {
      settings: mergeSettings(doc.state.settings),
      productions: Array.isArray(doc.state.productions) ? doc.state.productions : [],
      sales: Array.isArray(doc.state.sales) ? doc.state.sales : [],
      clients: Array.isArray(doc.state.clients) ? doc.state.clients : [],
      expenses: Array.isArray(doc.state.expenses) ? doc.state.expenses : [],
      mortalities: Array.isArray(doc.state.mortalities) ? doc.state.mortalities : [],
      feedConsumptions: Array.isArray(doc.state.feedConsumptions) ? doc.state.feedConsumptions : [],
      losses: Array.isArray(doc.state.losses) ? doc.state.losses : [],
      orders: Array.isArray(doc.state.orders) ? doc.state.orders : [],
      paymentReports: Array.isArray(doc.state.paymentReports) ? doc.state.paymentReports : [],
      rateHistory: Array.isArray(doc.state.rateHistory) ? doc.state.rateHistory : [],
      auditLogs: Array.isArray(doc.state.auditLogs) ? doc.state.auditLogs : []
    };
    this.cloudMeta.settingsUpdatedAt = doc.settingsUpdatedAt || this.cloudMeta.settingsUpdatedAt;
    if (doc.deleted) {
      this.cloudMeta.deleted = {
        ...this.cloudMeta.deleted,
        ...doc.deleted
      };
    }
    if (etag) this.cloudMeta.etag = etag;
    this.cloudMeta.pendingCloudSync = false;
    this.cloudMeta.prevAuthHash = '';
    this.syncStatus.pendingWrites = false;
    this.syncStatus.fromCache = false;
    this.syncStatus.error = null;
    this.syncStatus.lastSyncedAt = new Date().toISOString();
    this.saveLocal();
    this.notify();
  }

  queueCloudPush() {
    this.cloudMeta.pendingCloudSync = true;
    this.syncStatus.pendingWrites = true;
    this.saveLocal();
    this.notify();

    if (this.syncStatus.mode !== 'cloud') return;
    if (this.cloudPushTimer) clearTimeout(this.cloudPushTimer);
    this.cloudPushTimer = setTimeout(() => {
      this.syncNow({ force: true });
    }, 250);
  }

  async syncNow({ force = false } = {}) {
    if (this.syncStatus.mode !== 'cloud') return false;
    if (!this.syncStatus.online) {
      this.syncStatus.fromCache = true;
      this.notifyStatus();
      return false;
    }
    if (this.cloudSyncInFlight) {
      return this.cloudSyncInFlight;
    }

    const now = Date.now();
    if (!force && !this.cloudMeta.pendingCloudSync && now - this.lastCloudPullAt < CLOUD_MIN_PULL_GAP_MS) {
      return true;
    }

    const runSync = async () => {
      try {
        if (this.cloudMeta.pendingCloudSync) {
          const res = await fetch(SYNC_API_URL, {
            method: 'POST',
            headers: this.getCloudAuthHeaders(),
            body: JSON.stringify({
              state: this.state,
              deleted: this.cloudMeta.deleted,
              settingsUpdatedAt: this.cloudMeta.settingsUpdatedAt || new Date().toISOString(),
              prevAuthHash: this.cloudMeta.prevAuthHash || ''
            })
          });
          if (res.status === 401) {
            const errJson = await res.json().catch(() => ({}));
            if (errJson.security) {
              this.reconcileCloudSecurity(errJson.security);
            } else {
              this.syncStatus.error = 'Desbloquea la app con la contraseña de la granja para sincronizar.';
            }
            this.notify();
            return false;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = await res.json();
          this.lastCloudPullAt = Date.now();
          this.applyCloudDocument(json.data, json.etag);
          return true;
        }

        const headers = this.getCloudAuthHeaders();
        if (this.cloudMeta.etag) {
          headers['x-sync-etag'] = this.cloudMeta.etag;
        }
        const res = await fetch(SYNC_API_URL, { headers, cache: 'no-store' });
        if (res.status === 401) {
          const errJson = await res.json().catch(() => ({}));
          if (errJson.security) {
            this.reconcileCloudSecurity(errJson.security);
          } else {
            this.syncStatus.error = 'Contraseña requerida para sincronizar.';
          }
          this.notify();
          return false;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        this.lastCloudPullAt = Date.now();

        if (json.unchanged) {
          this.syncStatus.fromCache = false;
          this.syncStatus.error = null;
          this.syncStatus.lastSyncedAt = new Date().toISOString();
          this.notifyStatus();
          return true;
        }

        if (json.exists && json.data) {
          this.applyCloudDocument(json.data, json.etag);
        } else if (!json.exists && (this.hasLocalOnlyData() || getStoredAuth(this.state.settings))) {
          this.cloudMeta.pendingCloudSync = true;
          return await this.syncNow({ force: true });
        } else {
          this.syncStatus.fromCache = false;
          this.syncStatus.error = null;
          this.syncStatus.lastSyncedAt = new Date().toISOString();
          this.notifyStatus();
        }
        return true;
      } catch (err) {
        console.warn('Error sincronizando con la nube:', err);
        this.syncStatus.fromCache = true;
        this.syncStatus.error = 'Sin conexión con la nube. Tus cambios están seguros en el teléfono.';
        this.notifyStatus();
        return false;
      } finally {
        this.cloudSyncInFlight = null;
      }
    };

    this.cloudSyncInFlight = runSync();
    return this.cloudSyncInFlight;
  }

  handleFirestoreError(err) {
    console.error('Error en sincronización Firestore:', err);
    this.syncStatus.error = err.code === 'permission-denied'
      ? 'Permiso denegado en Firestore. Revisa las reglas de seguridad en Firebase Console.'
      : `Error de sincronización: ${err.message}`;
    this.notify();
  }

  // ---------------- CRUD OPERATIONS ----------------

  async recordAudit(action, entity, summary) {
    const nowIso = new Date().toISOString();
    const actorInfo = getCurrentActorInfo();
    const auditRecord = {
      id: generateId('aud'),
      timestamp: nowIso,
      actor: actorInfo.actor,
      role: actorInfo.role,
      roleLabel: actorInfo.roleLabel,
      action,
      entity,
      summary,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const nextLogs = [auditRecord, ...(this.state.auditLogs || [])]
      .sort((a, b) => String(b.timestamp || b.createdAt || '').localeCompare(String(a.timestamp || a.createdAt || '')))
      .slice(0, MAX_AUDIT_LOGS);
    this.state.auditLogs = nextLogs;
    this.saveLocal();
    this.notify();

    if (this.fb) {
      const { db, fsMod } = this.fb;
      const ref = fsMod.doc(db, 'farms', FARM_ID, 'auditLogs', auditRecord.id);
      await fsMod.setDoc(ref, auditRecord, { merge: true });
    } else if (this.syncStatus.mode === 'cloud') {
      this.queueCloudPush();
    }
    return auditRecord;
  }

  async recordRateSnapshot(fecha, tasa, source = 'Manual') {
    const rate = Math.round((Number(tasa) || 0) * 100) / 100;
    if (!rate || rate <= 0) return null;
    const day = String(fecha || new Date().toISOString().slice(0, 10)).slice(0, 10);
    if (!Array.isArray(this.state.rateHistory)) this.state.rateHistory = [];
    const existing = this.state.rateHistory.find(
      (r) => r.fecha === day && Math.abs((Number(r.tasa) || 0) - rate) < 0.01
    );
    if (existing) return existing;
    const nowIso = new Date().toISOString();
    const record = {
      id: generateId('rate'),
      fecha: day,
      tasa: rate,
      source: String(source || 'Manual'),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    return this.saveDoc('rateHistory', record);
  }

  async saveSettings(newSettings, opts = {}) {
    const prevHash = this.state.settings?.security?.passwordHash || '';
    const prevRate = Number(this.state.settings?.tasaBCV) || 0;
    const merged = mergeSettings(newSettings);
    if (prevHash && merged.security?.passwordHash && prevHash !== merged.security.passwordHash) {
      this.cloudMeta.prevAuthHash = prevHash;
    }
    this.cloudMeta.settingsUpdatedAt = new Date().toISOString();
    this.state.settings = merged;
    this.saveLocal();
    this.notify();

    if (this.fb) {
      const { db, fsMod } = this.fb;
      const ref = fsMod.doc(db, 'farms', FARM_ID, 'meta', 'settings');
      await fsMod.setDoc(ref, merged, { merge: true });
    } else if (this.syncStatus.mode === 'cloud') {
      this.queueCloudPush();
    }

    const nextRate = Number(merged.tasaBCV) || 0;
    if (nextRate > 0 && Math.abs(nextRate - prevRate) >= 0.01 && !opts.skipRateSnapshot) {
      const rateDate = merged.tasaBCVUpdatedAt || new Date().toISOString().slice(0, 10);
      await this.recordRateSnapshot(rateDate, nextRate, merged.tasaBCVSource || 'Manual');
    }

    if (!opts.skipAudit) {
      const desc = opts.auditSummary || 'Actualizó configuración de granja, precios o galpones';
      await this.recordAudit('config', 'Configuración', desc);
    }

    if (opts.immediate && this.syncStatus.mode === 'cloud') {
      if (this.cloudPushTimer) {
        clearTimeout(this.cloudPushTimer);
        this.cloudPushTimer = null;
      }
      await this.syncNow({ force: true });
    }
  }

  async refreshBcvRate({ force = false, silent = false } = {}) {
    if (typeof window === 'undefined' || !this.syncStatus.online) {
      return { ok: false, error: 'Sin conexión a internet' };
    }
    const today = new Date().toISOString().slice(0, 10);
    if (!force && this.state.settings?.tasaBCVAuto === false) {
      return { ok: false, skipped: true };
    }
    if (!force && this.state.settings?.tasaBCVUpdatedAt === today) {
      return { ok: true, rate: this.state.settings.tasaBCV, cached: true };
    }
    try {
      const url = force ? '/api/bcv?force=1' : '/api/bcv';
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const rate = Math.round((Number(json?.rate) || 0) * 100) / 100;
      if (!rate || rate <= 0) throw new Error('Tasa inválida');

      const prevRate = Number(this.state.settings?.tasaBCV) || 0;
      const changed = Math.abs(rate - prevRate) >= 0.01;
      await this.saveSettings(
        {
          ...this.state.settings,
          tasaBCV: rate,
          tasaBCVUpdatedAt: today,
          tasaBCVSource: json.source || 'BCV'
        },
        {
          skipRateSnapshot: true,
          skipAudit: silent && !changed,
          auditSummary: `Tasa BCV actualizada automáticamente: Bs. ${rate.toFixed(2)} (${json.source || 'BCV'})`
        }
      );
      await this.recordRateSnapshot(json.date || today, rate, json.source || 'BCV');
      return { ok: true, rate, source: json.source || 'BCV', date: json.date || today, changed };
    } catch (err) {
      if (!silent) console.warn('No se pudo actualizar tasa BCV:', err);
      return { ok: false, error: err?.message || 'Error consultando BCV' };
    }
  }

  async saveDoc(colName, item) {
    const nowIso = new Date().toISOString();
    const record = {
      ...item,
      id: item.id || generateId(colName.slice(0, 4)),
      updatedAt: nowIso
    };
    const idx = this.state[colName].findIndex((x) => x.id === record.id);
    if (idx >= 0) {
      this.state[colName][idx] = record;
    } else {
      this.state[colName].push(record);
    }
    if (this.cloudMeta.deleted[colName]?.[record.id]) {
      delete this.cloudMeta.deleted[colName][record.id];
    }
    this.saveLocal();
    this.notify();

    if (this.fb) {
      const { db, fsMod } = this.fb;
      const ref = fsMod.doc(db, 'farms', FARM_ID, colName, record.id);
      await fsMod.setDoc(ref, record, { merge: true });
    } else if (this.syncStatus.mode === 'cloud') {
      this.queueCloudPush();
    }
    return record;
  }

  async deleteDocItem(colName, id) {
    this.state[colName] = this.state[colName].filter((x) => x.id !== id);
    if (!this.cloudMeta.deleted[colName]) {
      this.cloudMeta.deleted[colName] = {};
    }
    this.cloudMeta.deleted[colName][id] = new Date().toISOString();
    this.saveLocal();
    this.notify();

    if (this.fb) {
      const { db, fsMod } = this.fb;
      const ref = fsMod.doc(db, 'farms', FARM_ID, colName, id);
      await fsMod.deleteDoc(ref);
    } else if (this.syncStatus.mode === 'cloud') {
      this.queueCloudPush();
    }
  }

  async addProduction(entry) {
    const saved = await this.saveDoc('productions', {
      ...entry,
      createdAt: entry.createdAt || new Date().toISOString()
    });
    const per = entry.tipoPeriodo === 'semanal' ? 'Semanal (7d)' : 'Diaria';
    const tot = EGG_TYPES.reduce((s, t) => s + (Number(saved?.totalCartonesPorTipo?.[t]) || 0), 0);
    const desglose = summarizeEggCounts(saved);
    await this.recordAudit(
      'crear',
      'Producción',
      `Registró producción ${per} (${saved.fecha} · ${saved.galponNombre || saved.galponId}): ${tot} cart.${desglose ? ` [${desglose}]` : ''}`
    );
    return saved;
  }

  async updateProduction(id, entry) {
    const prev = this.state.productions.find((x) => x.id === id) || {};
    const saved = await this.saveDoc('productions', {
      ...prev,
      ...entry,
      id,
      createdAt: prev.createdAt || entry.createdAt || new Date().toISOString()
    });
    const diffs = summarizeEggDiff(prev, saved);
    const per = saved.tipoPeriodo === 'semanal' ? 'Semanal (7d)' : 'Diaria';
    const tot = EGG_TYPES.reduce((s, t) => s + (Number(saved?.totalCartonesPorTipo?.[t]) || 0), 0);
    const diffText = diffs.length > 0 ? diffs.join(', ') : `Total ${tot} cart.`;
    await this.recordAudit(
      'editar',
      'Producción',
      `Modificó producción ${per} (${saved.fecha} · ${saved.galponNombre || saved.galponId}): ${diffText}`
    );
    return saved;
  }

  async deleteProduction(id) {
    const prev = this.state.productions.find((x) => x.id === id);
    await this.deleteDocItem('productions', id);
    if (prev) {
      const tot = EGG_TYPES.reduce((s, t) => s + (Number(prev?.totalCartonesPorTipo?.[t]) || 0), 0);
      await this.recordAudit(
        'eliminar',
        'Producción',
        `Eliminó producción (${prev.fecha} · ${prev.galponNombre || prev.galponId}): ${tot} cart.`
      );
    }
  }

  async addSale(sale) {
    const defaultRate = Math.round((Number(this.state.settings?.tasaBCV) || 0) * 100) / 100;
    const tasaBCV = Math.round((Number(sale.tasaBCV) || defaultRate) * 100) / 100;
    const totalVenta = Math.round((Number(sale.totalVenta) || 0) * 100) / 100;
    const totalBs = sale.totalBs !== undefined && Number(sale.totalBs) > 0
      ? Math.round(Number(sale.totalBs) * 100) / 100
      : (tasaBCV > 0 ? Math.round(totalVenta * tasaBCV * 100) / 100 : 0);
    const isPaid = sale.estado === 'Pagado';
    const tasaCobro = isPaid ? Math.round((Number(sale.tasaCobro) || tasaBCV) * 100) / 100 : 0;
    const totalBsCobrado = isPaid
      ? (Number(sale.totalBsCobrado) > 0 ? Math.round(Number(sale.totalBsCobrado) * 100) / 100 : (tasaCobro > 0 ? Math.round(totalVenta * tasaCobro * 100) / 100 : 0))
      : 0;
    const fecha = sale.fecha || new Date().toISOString().slice(0, 10);

    const saved = await this.saveDoc('sales', {
      ...sale,
      fecha,
      totalVenta,
      tasaBCV,
      tasaVenta: tasaBCV,
      totalBs,
      tasaCobro: isPaid ? tasaCobro : null,
      totalBsCobrado: isPaid ? totalBsCobrado : null,
      referenciaPago: sale.referenciaPago ? String(sale.referenciaPago).trim().slice(0, 60) : '',
      comprobantePago: sale.comprobantePago || '',
      createdAt: sale.createdAt || new Date().toISOString()
    });
    if (tasaBCV > 0) {
      await this.recordRateSnapshot(fecha, tasaBCV, 'Venta');
    }
    const monto = Number(saved.totalVenta || 0).toFixed(2);
    const tasaTxt = tasaBCV > 0 ? ` · Tasa Bs. ${tasaBCV.toFixed(2)} = Bs. ${totalBs.toFixed(2)}` : '';
    await this.recordAudit(
      'crear',
      'Venta',
      `Venta a ${saved.clienteNombre || 'Cliente'}: ${saved.cantidad} ${saved.unidad}(s) Tipo ${saved.tipoHuevo} ($${monto}${tasaTxt} · ${saved.estado})`
    );
    return saved;
  }

  async markSalePaid(id, fechaCobro, extra = {}) {
    const sale = this.state.sales.find((s) => s.id === id);
    if (!sale) return null;
    const payDate = fechaCobro || new Date().toISOString().slice(0, 10);
    const defaultRate = Math.round((Number(this.state.settings?.tasaBCV) || 0) * 100) / 100;
    const tasaCobro = Math.round((Number(extra.tasaCobro) || defaultRate || Number(sale.tasaBCV) || 0) * 100) / 100;
    const totalVenta = Math.round((Number(sale.totalVenta) || 0) * 100) / 100;
    const totalBsCobrado = tasaCobro > 0 ? Math.round(totalVenta * tasaCobro * 100) / 100 : 0;
    const referenciaPago = extra.referenciaPago !== undefined
      ? String(extra.referenciaPago || '').trim().slice(0, 60)
      : (sale.referenciaPago || '');
    const comprobantePago = extra.comprobantePago !== undefined && extra.comprobantePago !== ''
      ? extra.comprobantePago
      : (sale.comprobantePago || '');
    const origRate = Number(sale.tasaBCV) || tasaCobro;
    const origBs = Number(sale.totalBs) > 0
      ? Number(sale.totalBs)
      : (origRate > 0 ? Math.round(totalVenta * origRate * 100) / 100 : 0);

    const updated = {
      ...sale,
      estado: 'Pagado',
      fechaCobro: payDate,
      cobradoAt: new Date().toISOString(),
      tasaBCV: origRate,
      tasaVenta: Number(sale.tasaVenta) || origRate,
      totalBs: origBs,
      tasaCobro,
      totalBsCobrado,
      referenciaPago,
      comprobantePago,
      notasPago: extra.notasPago ? String(extra.notasPago).trim().slice(0, 240) : (sale.notasPago || '')
    };
    const saved = await this.saveDoc('sales', updated);
    if (tasaCobro > 0) {
      await this.recordRateSnapshot(payDate, tasaCobro, 'Cobro');
    }
    const monto = Number(saved.totalVenta || 0).toFixed(2);
    const rateTxt = tasaCobro > 0 ? ` · Tasa Bs. ${tasaCobro.toFixed(2)} = Bs. ${totalBsCobrado.toFixed(2)}` : '';
    const refTxt = referenciaPago ? ` · Ref: ${referenciaPago}` : '';
    await this.recordAudit(
      'cobrar',
      'Venta',
      `Cobró venta de ${saved.clienteNombre || 'Cliente'} ($${monto}${rateTxt}${refTxt})`
    );
    return saved;
  }

  async deleteSale(id) {
    const prev = this.state.sales.find((x) => x.id === id);
    await this.deleteDocItem('sales', id);
    if (prev) {
      const monto = Number(prev.totalVenta || 0).toFixed(2);
      await this.recordAudit(
        'eliminar',
        'Venta',
        `Eliminó venta de ${prev.clienteNombre || 'Cliente'} ($${monto} · ${prev.cantidad} ${prev.unidad}(s))`
      );
    }
  }

  findExistingClient({ nombre = '', telefono = '', excludeId = null } = {}) {
    const nameKey = normalizeClientName(nombre);
    const phoneKey = normalizePhoneKey(telefono);
    for (const c of this.state.clients || []) {
      if (excludeId && c.id === excludeId) continue;
      if (phoneKey && normalizePhoneKey(c.telefono) === phoneKey) {
        return { client: c, matchedBy: 'telefono' };
      }
      if (nameKey && normalizeClientName(c.nombre) === nameKey) {
        return { client: c, matchedBy: 'nombre' };
      }
    }
    return null;
  }

  async addOrUpdateClient(client) {
    const isEdit = Boolean(client?.id && this.state.clients.some((c) => c.id === client.id));
    const allowMerge = Boolean(client?._allowMergeExisting);
    const cleanPayload = { ...client };
    delete cleanPayload._allowMergeExisting;

    const dup = this.findExistingClient({
      nombre: cleanPayload.nombre,
      telefono: cleanPayload.telefono,
      excludeId: isEdit ? cleanPayload.id : null
    });

    if (dup) {
      if (!isEdit && allowMerge) {
        const existing = dup.client;
        const needsPhone = !String(existing.telefono || '').trim() && String(cleanPayload.telefono || '').trim();
        const needsNotes = !String(existing.notas || '').trim() && String(cleanPayload.notas || '').trim();
        if (needsPhone || needsNotes) {
          return this.saveDoc('clients', {
            ...existing,
            telefono: needsPhone ? cleanPayload.telefono.trim() : existing.telefono,
            notas: needsNotes ? cleanPayload.notas.trim() : existing.notas
          });
        }
        return existing;
      }
      throw new Error(
        `El cliente "${dup.client.nombre}" ya existe (${dup.matchedBy === 'telefono' ? 'mismo teléfono' : 'mismo nombre'}).`
      );
    }

    const saved = await this.saveDoc('clients', {
      ...cleanPayload,
      createdAt: cleanPayload.createdAt || new Date().toISOString()
    });
    await this.recordAudit(
      isEdit ? 'editar' : 'crear',
      'Cliente',
      `${isEdit ? 'Actualizó' : 'Registró'} cliente: ${saved.nombre}`
    );
    return saved;
  }

  async deleteClient(id) {
    const prev = this.state.clients.find((x) => x.id === id);
    await this.deleteDocItem('clients', id);
    if (prev) {
      await this.recordAudit('eliminar', 'Cliente', `Eliminó cliente: ${prev.nombre}`);
    }
  }

  async addExpense(expense) {
    const defaultRate = Math.round((Number(this.state.settings?.tasaBCV) || 0) * 100) / 100;
    const tasaBCV = Math.round((Number(expense.tasaBCV) || defaultRate) * 100) / 100;
    const total = Math.round((Number(expense.total) || 0) * 100) / 100;
    const totalBs = expense.totalBs !== undefined && Number(expense.totalBs) > 0
      ? Math.round(Number(expense.totalBs) * 100) / 100
      : (tasaBCV > 0 ? Math.round(total * tasaBCV * 100) / 100 : 0);
    const fecha = expense.fecha || new Date().toISOString().slice(0, 10);

    const saved = await this.saveDoc('expenses', {
      ...expense,
      fecha,
      total,
      tasaBCV,
      totalBs,
      createdAt: expense.createdAt || new Date().toISOString()
    });
    if (tasaBCV > 0) {
      await this.recordRateSnapshot(fecha, tasaBCV, 'Gasto');
    }
    const monto = Number(saved.total || 0).toFixed(2);
    const covLabel = saved.categoria === 'Mano de obra' && saved.diasCobertura ? ` (${saved.diasCobertura}d)` : '';
    const rateTxt = tasaBCV > 0 ? ` · Bs. ${totalBs.toFixed(2)} @ ${tasaBCV.toFixed(2)}` : '';
    await this.recordAudit(
      'crear',
      'Insumo / Gasto',
      `${saved.categoria}${covLabel}: ${saved.descripcion || saved.categoria} ($${monto}${rateTxt})`
    );
    return saved;
  }

  async updateExpense(id, expense) {
    const prev = this.state.expenses.find((x) => x.id === id) || {};
    const defaultRate = Math.round((Number(this.state.settings?.tasaBCV) || 0) * 100) / 100;
    const tasaBCV = Math.round((Number(expense.tasaBCV) || Number(prev.tasaBCV) || defaultRate) * 100) / 100;
    const total = Math.round((Number(expense.total) || 0) * 100) / 100;
    const totalBs = tasaBCV > 0 ? Math.round(total * tasaBCV * 100) / 100 : 0;
    const fecha = expense.fecha || prev.fecha || new Date().toISOString().slice(0, 10);

    const saved = await this.saveDoc('expenses', {
      ...prev,
      ...expense,
      id,
      fecha,
      total,
      tasaBCV,
      totalBs,
      createdAt: prev.createdAt || expense.createdAt || new Date().toISOString()
    });
    if (tasaBCV > 0) {
      await this.recordRateSnapshot(fecha, tasaBCV, 'Gasto');
    }
    const oldQty = Number(prev.cantidad) || 0;
    const newQty = Number(saved.cantidad) || 0;
    const oldTot = Number(prev.total || 0).toFixed(2);
    const newTot = Number(saved.total || 0).toFixed(2);
    const covLabel = saved.categoria === 'Mano de obra' && saved.diasCobertura ? ` · ${saved.diasCobertura}d` : '';
    await this.recordAudit(
      'editar',
      'Insumo / Gasto',
      `Modificó ${saved.categoria} (${saved.fecha}${covLabel}): ${oldQty}→${newQty} u. · $${oldTot}→$${newTot}`
    );
    return saved;
  }

  async deleteExpense(id) {
    const prev = this.state.expenses.find((x) => x.id === id);
    await this.deleteDocItem('expenses', id);
    if (prev) {
      const monto = Number(prev.total || 0).toFixed(2);
      await this.recordAudit(
        'eliminar',
        'Insumo / Gasto',
        `Eliminó gasto ${prev.categoria}: ${prev.descripcion || ''} ($${monto})`
      );
    }
  }

  async addFeedConsumption(entry) {
    const saved = await this.saveDoc('feedConsumptions', {
      ...entry,
      createdAt: entry.createdAt || new Date().toISOString()
    });
    await this.recordAudit(
      'crear',
      'Insumo / Gasto',
      `Consumo de Alimento (${saved.fecha}): -${saved.cantidad} saco(s)${saved.notas ? ` · ${saved.notas}` : ''}`
    );
    return saved;
  }

  async deleteFeedConsumption(id) {
    const prev = this.state.feedConsumptions.find((x) => x.id === id);
    await this.deleteDocItem('feedConsumptions', id);
    if (prev) {
      await this.recordAudit(
        'eliminar',
        'Insumo / Gasto',
        `Anuló consumo de Alimento (${prev.fecha}): ${prev.cantidad} saco(s)`
      );
    }
  }

  async addMortality(entry) {
    const saved = await this.saveDoc('mortalities', {
      ...entry,
      createdAt: entry.createdAt || new Date().toISOString()
    });
    await this.recordAudit(
      'crear',
      'Mortalidad',
      `Registró baja en ${saved.galponNombre || saved.galponId}: -${saved.cantidad} ave(s) (${saved.fecha})`
    );
    return saved;
  }

  async deleteMortality(id) {
    const prev = this.state.mortalities.find((x) => x.id === id);
    await this.deleteDocItem('mortalities', id);
    if (prev) {
      await this.recordAudit(
        'eliminar',
        'Mortalidad',
        `Anuló baja en ${prev.galponNombre || prev.galponId}: ${prev.cantidad} ave(s)`
      );
    }
  }

  async addLoss(entry) {
    const saved = await this.saveDoc('losses', {
      ...entry,
      createdAt: entry.createdAt || new Date().toISOString()
    });
    await this.recordAudit(
      'crear',
      'Merma / Autoconsumo',
      `Merma (${saved.motivo || 'Rotos'}): -${saved.totalCartones} cart. Tipo ${saved.tipoHuevo} (${saved.fecha})`
    );
    return saved;
  }

  async deleteLoss(id) {
    const prev = this.state.losses.find((x) => x.id === id);
    await this.deleteDocItem('losses', id);
    if (prev) {
      await this.recordAudit(
        'eliminar',
        'Merma / Autoconsumo',
        `Anuló merma Tipo ${prev.tipoHuevo}: ${prev.totalCartones} cart. (${prev.fecha})`
      );
    }
  }

  async markOrderDispatched(orderId, note = '') {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return null;
    const saved = await this.saveDoc('orders', {
      ...order,
      estado: 'Despachado',
      despachadoAt: new Date().toISOString()
    });
    await this.recordAudit(
      'editar',
      'Pedido Cliente',
      `Despachó pedido de ${saved.clienteNombre}${note ? ` (${note})` : ''}`
    );
    return saved;
  }

  async cancelOrder(orderId) {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return null;
    const saved = await this.saveDoc('orders', {
      ...order,
      estado: 'Cancelado'
    });
    await this.recordAudit(
      'editar',
      'Pedido Cliente',
      `Canceló pedido de ${saved.clienteNombre}`
    );
    return saved;
  }

  async deleteOrder(orderId) {
    const prev = this.state.orders.find((x) => x.id === orderId);
    await this.deleteDocItem('orders', orderId);
    if (prev) {
      await this.recordAudit(
        'eliminar',
        'Pedido Cliente',
        `Eliminó pedido de ${prev.clienteNombre}`
      );
    }
  }

  async confirmPaymentReport(reportId, opts = {}) {
    const report = (this.state.paymentReports || []).find((r) => r.id === reportId);
    if (!report) return null;
    const payDate = opts.fechaCobro || report.fecha || new Date().toISOString().slice(0, 10);
    const tasaCobro = Number(opts.tasaCobro) || Number(report.tasaBCV) || Number(this.state.settings?.tasaBCV) || 0;

    if (report.saleId) {
      await this.markSalePaid(report.saleId, payDate, {
        tasaCobro,
        referenciaPago: report.referenciaPago || '',
        comprobantePago: report.comprobantePago || '',
        notasPago: report.notas ? `Pago reportado: ${report.notas}` : 'Pago confirmado desde link de cobro'
      });
    } else if (opts.saleId) {
      await this.markSalePaid(opts.saleId, payDate, {
        tasaCobro,
        referenciaPago: report.referenciaPago || '',
        comprobantePago: report.comprobantePago || '',
        notasPago: report.notas ? `Pago reportado: ${report.notas}` : 'Pago confirmado desde link de cobro'
      });
    }

    const saved = await this.saveDoc('paymentReports', {
      ...report,
      estado: 'Confirmado',
      confirmadoAt: new Date().toISOString()
    });
    await this.recordAudit(
      'cobrar',
      'Pago Cliente',
      `Confirmó pago reportado de ${saved.clienteNombre} ($${Number(saved.montoUsd || 0).toFixed(2)}${saved.referenciaPago ? ` · Ref: ${saved.referenciaPago}` : ''})`
    );
    return saved;
  }

  async dismissPaymentReport(reportId) {
    const report = (this.state.paymentReports || []).find((r) => r.id === reportId);
    if (!report) return null;
    const saved = await this.saveDoc('paymentReports', {
      ...report,
      estado: 'Rechazado',
      rechazadoAt: new Date().toISOString()
    });
    await this.recordAudit(
      'editar',
      'Pago Cliente',
      `Descartó pago reportado de ${saved.clienteNombre} ($${Number(saved.montoUsd || 0).toFixed(2)})`
    );
    return saved;
  }

  async deletePaymentReport(reportId) {
    const prev = (this.state.paymentReports || []).find((x) => x.id === reportId);
    await this.deleteDocItem('paymentReports', reportId);
    if (prev) {
      await this.recordAudit(
        'eliminar',
        'Pago Cliente',
        `Eliminó reporte de pago de ${prev.clienteNombre}`
      );
    }
  }

  hasLocalOnlyData() {
    return (
      this.state.productions.length > 0 ||
      this.state.sales.length > 0 ||
      this.state.clients.length > 0 ||
      this.state.expenses.length > 0 ||
      this.state.mortalities.length > 0 ||
      this.state.losses.length > 0 ||
      this.state.orders.length > 0 ||
      (this.state.paymentReports || []).length > 0 ||
      (this.state.rateHistory || []).length > 0
    );
  }

  async uploadLocalBackupToFirestore(data = this.state) {
    if (!this.fb) {
      throw new Error('Firebase no está configurado todavía.');
    }
    const { db, fsMod } = this.fb;
    const batch = fsMod.writeBatch(db);

    if (data.settings) {
      const settingsRef = fsMod.doc(db, 'farms', FARM_ID, 'meta', 'settings');
      batch.set(settingsRef, mergeSettings(data.settings), { merge: true });
    }

    for (const colName of ['productions', 'sales', 'clients', 'expenses', 'mortalities', 'feedConsumptions', 'losses', 'orders', 'paymentReports', 'rateHistory', 'auditLogs']) {
      const list = Array.isArray(data[colName]) ? data[colName] : [];
      for (const item of list) {
        const id = item.id || generateId(colName.slice(0, 4));
        const ref = fsMod.doc(db, 'farms', FARM_ID, colName, id);
        batch.set(ref, { ...item, id }, { merge: true });
      }
    }

    await batch.commit();
  }

  async restoreFromJson(backupData) {
    const clean = {
      settings: mergeSettings(backupData.settings),
      productions: Array.isArray(backupData.productions) ? backupData.productions : [],
      sales: Array.isArray(backupData.sales) ? backupData.sales : [],
      clients: Array.isArray(backupData.clients) ? backupData.clients : [],
      expenses: Array.isArray(backupData.expenses) ? backupData.expenses : [],
      mortalities: Array.isArray(backupData.mortalities) ? backupData.mortalities : [],
      feedConsumptions: Array.isArray(backupData.feedConsumptions) ? backupData.feedConsumptions : [],
      losses: Array.isArray(backupData.losses) ? backupData.losses : [],
      orders: Array.isArray(backupData.orders) ? backupData.orders : [],
      paymentReports: Array.isArray(backupData.paymentReports) ? backupData.paymentReports : [],
      rateHistory: Array.isArray(backupData.rateHistory) ? backupData.rateHistory : [],
      auditLogs: Array.isArray(backupData.auditLogs) ? backupData.auditLogs : []
    };

    this.cloudMeta.settingsUpdatedAt = new Date().toISOString();
    this.state = clean;
    this.saveLocal();
    this.notify();

    if (this.fb) {
      await this.uploadLocalBackupToFirestore(clean);
    } else if (this.syncStatus.mode === 'cloud') {
      this.cloudMeta.pendingCloudSync = true;
      await this.syncNow({ force: true });
    }
  }
}

export const store = new DataStore();
