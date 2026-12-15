import { FIREBASE_CONFIG, FARM_ID, isFirebaseConfigured } from './firebase-config.js';

export const EGG_TYPES = ['Extra', 'A', 'B', 'C'];

export const DEFAULT_SETTINGS = {
  nombreGranja: 'Granja Avícola La Costa',
  moneda: '$',
  decimales: '2', // 'auto' | '0' | '2'
  tasaBCV: 939.32,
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
  referenciaSemanal: {
    sacosAlimentoSemana: 3.5,
    cajasHuevoSemana: 3.5
  },
  estructuraCostos: {
    sacosPorSemana: 3.5,
    precioSaco: 32.00,
    costoSeparadorPorCarton: 0.10,
    manoObraMensual: 150.00,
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
    referenciaSemanal: { ...base.referenciaSemanal, ...(incoming.referenciaSemanal || {}) },
    estructuraCostos: isLegacyCopDefaults
      ? base.estructuraCostos
      : { ...base.estructuraCostos, ...(incoming.estructuraCostos || {}) },
    security: { ...base.security, ...(incoming.security || {}) },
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
      mortalities: []
    };
    this.syncStatus = {
      mode: 'local', // 'local' | 'firebase'
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      pendingWrites: false,
      fromCache: false,
      lastSyncedAt: null,
      error: null
    };
    this.listeners = new Set();
    this.fb = null; // Holds Firestore handles when active
    this.pendingFlags = {
      settings: false,
      productions: false,
      sales: false,
      clients: false,
      expenses: false,
      mortalities: false
    };
    this.unsubscribers = [];
  }

  subscribe(fn) {
    this.listeners.add(fn);
    fn(this.getSnapshot());
    return () => this.listeners.delete(fn);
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
      }
    } catch (err) {
      console.warn('No se pudo leer almacenamiento local:', err);
    }
  }

  saveLocal() {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(this.state));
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
      });
      window.addEventListener('offline', () => {
        this.syncStatus.online = false;
        this.notify();
      });
    }

    if (!isFirebaseConfigured()) {
      this.syncStatus.mode = 'local';
      this.notify();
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
    const cols = ['productions', 'sales', 'clients', 'expenses', 'mortalities'];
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

  handleFirestoreError(err) {
    console.error('Error en sincronización Firestore:', err);
    this.syncStatus.error = err.code === 'permission-denied'
      ? 'Permiso denegado en Firestore. Revisa las reglas de seguridad en Firebase Console.'
      : `Error de sincronización: ${err.message}`;
    this.notify();
  }

  // ---------------- CRUD OPERATIONS ----------------

  async saveSettings(newSettings) {
    const merged = mergeSettings(newSettings);
    this.state.settings = merged;
    this.saveLocal();
    this.notify();

    if (this.fb) {
      const { db, fsMod } = this.fb;
      const ref = fsMod.doc(db, 'farms', FARM_ID, 'meta', 'settings');
      await fsMod.setDoc(ref, merged, { merge: true });
    }
  }

  async saveDoc(colName, item) {
    const record = { ...item, id: item.id || generateId(colName.slice(0, 4)) };
    const idx = this.state[colName].findIndex((x) => x.id === record.id);
    if (idx >= 0) {
      this.state[colName][idx] = record;
    } else {
      this.state[colName].push(record);
    }
    this.saveLocal();
    this.notify();

    if (this.fb) {
      const { db, fsMod } = this.fb;
      const ref = fsMod.doc(db, 'farms', FARM_ID, colName, record.id);
      await fsMod.setDoc(ref, record, { merge: true });
    }
    return record;
  }

  async deleteDocItem(colName, id) {
    this.state[colName] = this.state[colName].filter((x) => x.id !== id);
    this.saveLocal();
    this.notify();

    if (this.fb) {
      const { db, fsMod } = this.fb;
      const ref = fsMod.doc(db, 'farms', FARM_ID, colName, id);
      await fsMod.deleteDoc(ref);
    }
  }

  addProduction(entry) {
    return this.saveDoc('productions', {
      ...entry,
      createdAt: entry.createdAt || new Date().toISOString()
    });
  }

  deleteProduction(id) {
    return this.deleteDocItem('productions', id);
  }

  addSale(sale) {
    return this.saveDoc('sales', {
      ...sale,
      createdAt: sale.createdAt || new Date().toISOString()
    });
  }

  async markSalePaid(id, fechaCobro) {
    const sale = this.state.sales.find((s) => s.id === id);
    if (!sale) return null;
    const updated = {
      ...sale,
      estado: 'Pagado',
      fechaCobro: fechaCobro || new Date().toISOString().slice(0, 10),
      cobradoAt: new Date().toISOString()
    };
    return this.saveDoc('sales', updated);
  }

  deleteSale(id) {
    return this.deleteDocItem('sales', id);
  }

  addOrUpdateClient(client) {
    return this.saveDoc('clients', {
      ...client,
      createdAt: client.createdAt || new Date().toISOString()
    });
  }

  deleteClient(id) {
    return this.deleteDocItem('clients', id);
  }

  addExpense(expense) {
    return this.saveDoc('expenses', {
      ...expense,
      createdAt: expense.createdAt || new Date().toISOString()
    });
  }

  deleteExpense(id) {
    return this.deleteDocItem('expenses', id);
  }

  addMortality(entry) {
    return this.saveDoc('mortalities', {
      ...entry,
      createdAt: entry.createdAt || new Date().toISOString()
    });
  }

  deleteMortality(id) {
    return this.deleteDocItem('mortalities', id);
  }

  hasLocalOnlyData() {
    return (
      this.state.productions.length > 0 ||
      this.state.sales.length > 0 ||
      this.state.clients.length > 0 ||
      this.state.expenses.length > 0 ||
      this.state.mortalities.length > 0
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

    for (const colName of ['productions', 'sales', 'clients', 'expenses', 'mortalities']) {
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
      mortalities: Array.isArray(backupData.mortalities) ? backupData.mortalities : []
    };

    this.state = clean;
    this.saveLocal();
    this.notify();

    if (this.fb) {
      await this.uploadLocalBackupToFirestore(clean);
    }
  }
}

export const store = new DataStore();
