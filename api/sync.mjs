import { randomBytes, timingSafeEqual } from 'node:crypto';
import { del, get, list, put } from '@vercel/blob';

const COLLECTIONS = ['productions', 'sales', 'clients', 'expenses', 'mortalities', 'feedConsumptions', 'losses', 'sanidadLogs', 'orders', 'paymentReports', 'rateHistory', 'auditLogs'];
const EGG_TYPES = ['Extra', 'A', 'B', 'C'];
const MAX_AUDIT_LOGS = 200;
const MAX_PROOF_DATA_URL_LEN = 450000;
const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

function getCaracasTodayISO(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  } catch {
    const ve = new Date(date.getTime() - 4 * 60 * 60 * 1000);
    return ve.toISOString().slice(0, 10);
  }
}

async function offloadProofDataUrl(rawUrl, farmId) {
  const val = String(rawUrl || '').trim();
  if (!val) return '';
  if (val.startsWith('/api/sync?mode=proof&')) return val;
  const match = val.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match || val.length > MAX_PROOF_DATA_URL_LEN) return val;
  try {
    const rawMime = match[1];
    const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const buffer = Buffer.from(match[2], 'base64');
    const proofKey = randomBytes(18).toString('base64url');
    const proofPath = `proofs/${farmId}/${proofKey}`;
    await put(proofPath, buffer, {
      access: 'private',
      contentType: mime,
      allowOverwrite: false
    });
    return `/api/sync?mode=proof&farm=${encodeURIComponent(farmId)}&k=${proofKey}`;
  } catch (err) {
    console.warn('No se pudo separar comprobante en Blob, conservando inline:', err?.message || err);
    return val;
  }
}

async function offloadStateProofs(state, farmId) {
  if (!state || typeof state !== 'object') return;
  const cache = new Map();
  const convert = async (val) => {
    if (typeof val !== 'string' || !val.startsWith('data:image/')) return val;
    if (cache.has(val)) return cache.get(val);
    const out = await offloadProofDataUrl(val, farmId);
    cache.set(val, out);
    return out;
  };
  for (const col of ['sales', 'orders', 'paymentReports']) {
    const arr = Array.isArray(state[col]) ? state[col] : [];
    for (const item of arr) {
      if (item && typeof item.comprobantePago === 'string' && item.comprobantePago.startsWith('data:image/')) {
        item.comprobantePago = await convert(item.comprobantePago);
      }
      if (col === 'sales' && Array.isArray(item?.abonos)) {
        for (const ab of item.abonos) {
          if (ab && typeof ab.comprobantePago === 'string' && ab.comprobantePago.startsWith('data:image/')) {
            ab.comprobantePago = await convert(ab.comprobantePago);
          }
        }
      }
    }
  }
}

function generatePayToken(byteLen = 18) {
  return randomBytes(byteLen).toString('base64url');
}

function safeTokenEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  if (sA.length < 16 || sA.length !== sB.length) return false;
  return timingSafeEqual(Buffer.from(sA), Buffer.from(sB));
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 4) return '****';
  const prefix = digits.length >= 10 ? digits.slice(0, 4) : digits.slice(0, 2);
  const suffix = digits.slice(-4);
  return `${prefix}-***-${suffix}`;
}

function getSalePaymentSummary(sale) {
  const totalUsd = Math.round((Number(sale?.totalVenta) || 0) * 100) / 100;
  const abonos = Array.isArray(sale?.abonos) ? sale.abonos.filter((a) => a && (Number(a.montoUsd) || 0) > 0) : [];
  if (abonos.length > 0) {
    const pagadoRaw = abonos.reduce((sum, a) => sum + (Number(a.montoUsd) || 0), 0);
    const pagadoUsd = Math.round(Math.min(totalUsd, Math.max(0, pagadoRaw)) * 100) / 100;
    const saldoUsd = Math.round(Math.max(0, totalUsd - pagadoUsd) * 100) / 100;
    const isPaid = saldoUsd <= 0.009;
    const estado = isPaid ? 'Pagado' : (pagadoUsd > 0.009 ? 'Parcial' : 'Pendiente');
    const totalBsPagado = Math.round(
      abonos.reduce((sum, a) => {
        const usd = Number(a.montoUsd) || 0;
        const rate = Number(a.tasaBCV) || 0;
        const bs = Number(a.montoBs) > 0 ? Number(a.montoBs) : (rate > 0 ? usd * rate : 0);
        return sum + bs;
      }, 0) * 100
    ) / 100;
    return {
      totalUsd,
      pagadoUsd,
      saldoUsd,
      isPaid,
      isPartial: estado === 'Parcial',
      estado,
      abonos,
      totalBsPagado
    };
  }
  const isPaid = sale?.estado === 'Pagado';
  const pagadoUsd = isPaid ? totalUsd : 0;
  const saldoUsd = isPaid ? 0 : totalUsd;
  return {
    totalUsd,
    pagadoUsd,
    saldoUsd,
    isPaid,
    isPartial: false,
    estado: isPaid ? 'Pagado' : 'Pendiente',
    abonos: [],
    totalBsPagado: isPaid ? Math.round((Number(sale?.totalBsCobrado) || 0) * 100) / 100 : 0
  };
}

function sanitizeAbonosPublic(abonos = []) {
  return (Array.isArray(abonos) ? abonos : [])
    .filter((a) => a && (Number(a.montoUsd) || 0) > 0)
    .map((a) => ({
      fecha: String(a.fecha || '').slice(0, 10),
      montoUsd: Math.round((Number(a.montoUsd) || 0) * 100) / 100,
      tasaBCV: Math.round((Number(a.tasaBCV) || 0) * 100) / 100,
      montoBs: Math.round((Number(a.montoBs) || ((Number(a.montoUsd) || 0) * (Number(a.tasaBCV) || 0))) * 100) / 100,
      referenciaPago: sanitizeReferencia(a.referenciaPago)
    }));
}

function getSaleItems(sale, cartonesPorCaja = 12) {
  if (Array.isArray(sale?.items) && sale.items.length > 0) {
    return sale.items
      .filter((it) => it && it.tipoHuevo)
      .map((it) => {
        const cantidad = Number(it.cantidad) || 0;
        const unidad = it.unidad === 'caja' ? 'caja' : 'carton';
        const totalCartones = Number(it.totalCartones) || (unidad === 'caja' ? cantidad * cartonesPorCaja : cantidad);
        const precioUnitario = Number(it.precioUnitario) || 0;
        const subtotal = Math.round((Number(it.subtotal) || (cantidad * precioUnitario)) * 100) / 100;
        return {
          tipoHuevo: String(it.tipoHuevo),
          unidad,
          cantidad,
          totalCartones: Math.round(totalCartones * 100) / 100,
          precioUnitario,
          subtotal
        };
      });
  }
  const cantidad = Number(sale?.cantidad) || 0;
  const unidad = sale?.unidad === 'caja' ? 'caja' : 'carton';
  const totalCartones = Number(sale?.totalCartones) || (unidad === 'caja' ? cantidad * cartonesPorCaja : cantidad);
  const subtotal = Math.round((Number(sale?.totalVenta) || 0) * 100) / 100;
  return [
    {
      tipoHuevo: String(sale?.tipoHuevo || ''),
      unidad,
      cantidad,
      totalCartones: Math.round(totalCartones * 100) / 100,
      precioUnitario: Number(sale?.precioUnitario) || 0,
      subtotal
    }
  ];
}

function formatSaleItemsSummary(sale, cartonesPorCaja = 12) {
  return getSaleItems(sale, cartonesPorCaja)
    .map((it) => `${it.cantidad} ${it.unidad}(s) Tipo ${it.tipoHuevo}`)
    .join(' + ');
}

function sanitizeProofDataUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^\/api\/sync\?mode=proof&farm=[a-zA-Z0-9_-]+&k=[A-Za-z0-9_-]{18,48}$/.test(val)) return val;
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(val)) return '';
  if (val.length > MAX_PROOF_DATA_URL_LEN) return '';
  return val;
}

function sanitizeReferencia(raw) {
  return String(raw || '').trim().slice(0, 60);
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate'
    }
  });
}

function sanitizeFarmId(raw) {
  const clean = String(raw || 'avicola-leo').replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || 'avicola-leo';
}

function normalizeFarmName(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return 'Granja Avícola La Costa';
  const key = clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (key === 'avicola leo' || key === 'granja avicola leo' || key === 'avicola la costa') {
    return 'Granja Avícola La Costa';
  }
  return clean;
}

function normalizeClientName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePhoneKey(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('0') && d.length === 11) d = `58${d.slice(1)}`;
  if (d.length === 10 && d.startsWith('4')) d = `58${d}`;
  return d;
}

function getItemTimestamp(item) {
  if (!item || typeof item !== 'object') return '';
  return String(item.updatedAt || item.cobradoAt || item.createdAt || '');
}

function normalizeDeletedMap(deleted) {
  const cutoff = new Date(Date.now() - TOMBSTONE_MAX_AGE_MS).toISOString();
  const out = {};
  for (const col of COLLECTIONS) {
    out[col] = {};
    const src = deleted && typeof deleted === 'object' ? deleted[col] : null;
    if (src && typeof src === 'object') {
      for (const [id, ts] of Object.entries(src)) {
        if (typeof ts === 'string' && ts >= cutoff) {
          out[col][id] = ts;
        }
      }
    }
  }
  return out;
}

function mergeDeletedMaps(a, b) {
  const left = normalizeDeletedMap(a);
  const right = normalizeDeletedMap(b);
  const merged = {};
  for (const col of COLLECTIONS) {
    merged[col] = { ...left[col] };
    for (const [id, ts] of Object.entries(right[col])) {
      if (!merged[col][id] || ts > merged[col][id]) {
        merged[col][id] = ts;
      }
    }
  }
  return merged;
}

function mergeCollection(remoteItems = [], incomingItems = [], deletedMap = {}) {
  const byId = new Map();
  for (const item of Array.isArray(remoteItems) ? remoteItems : []) {
    if (item && item.id) byId.set(item.id, item);
  }
  for (const item of Array.isArray(incomingItems) ? incomingItems : []) {
    if (!item || !item.id) continue;
    const prev = byId.get(item.id);
    if (!prev || getItemTimestamp(item) >= getItemTimestamp(prev)) {
      byId.set(item.id, item);
    }
  }
  const result = [];
  for (const [id, item] of byId.entries()) {
    const delTs = deletedMap[id];
    if (delTs && delTs >= getItemTimestamp(item)) {
      continue;
    }
    result.push(item);
  }
  return result;
}

function pickNewerSecurity(remoteSec, incomingSec) {
  const rHash = remoteSec?.passwordHash ? remoteSec : null;
  const iHash = incomingSec?.passwordHash ? incomingSec : null;
  if (!rHash) return iHash || { passwordSalt: null, passwordHash: null, updatedAt: null };
  if (!iHash) return rHash;
  const chosen = (iHash.updatedAt || '') >= (rHash.updatedAt || '') ? iHash : rHash;
  return {
    ...chosen,
    pinCampoSalt: chosen.pinCampoSalt || null,
    pinCampoHash: chosen.pinCampoHash || null
  };
}

function mergeFarmDocuments(remoteDoc, incomingPayload) {
  const remoteState = remoteDoc?.state || {};
  const incomingState = incomingPayload?.state || {};
  const remoteSetTs = String(remoteDoc?.settingsUpdatedAt || '');
  const incomingSetTs = String(incomingPayload?.settingsUpdatedAt || '');

  const baseSettings =
    incomingState.settings && (!remoteState.settings || incomingSetTs >= remoteSetTs)
      ? incomingState.settings
      : remoteState.settings || incomingState.settings || {};

  const mergedSecurity = pickNewerSecurity(
    remoteState.settings?.security,
    incomingState.settings?.security
  );

  const mergedDeleted = mergeDeletedMaps(remoteDoc?.deleted, incomingPayload?.deleted);
  const mergedState = {
    settings: { ...baseSettings, security: mergedSecurity }
  };

  for (const col of COLLECTIONS) {
    mergedState[col] = mergeCollection(remoteState[col], incomingState[col], mergedDeleted[col]);
  }
  mergedState.auditLogs = mergedState.auditLogs
    .sort((a, b) => String(b.timestamp || b.createdAt || '').localeCompare(String(a.timestamp || a.createdAt || '')))
    .slice(0, MAX_AUDIT_LOGS);

  return {
    version: Date.now(),
    updatedAt: new Date().toISOString(),
    settingsUpdatedAt: incomingSetTs >= remoteSetTs ? incomingSetTs : remoteSetTs,
    lastBackupDate: String(remoteDoc?.lastBackupDate || ''),
    deleted: mergedDeleted,
    state: mergedState
  };
}

async function readRemoteDoc(pathname, ifNoneMatch) {
  const options = { access: 'private', useCache: false };
  if (ifNoneMatch) options.ifNoneMatch = ifNoneMatch;

  const res = await get(pathname, options);
  if (!res) {
    return { exists: false, notModified: false, etag: null, data: null };
  }
  if (res.statusCode === 304) {
    return { exists: true, notModified: true, etag: ifNoneMatch, data: null };
  }
  const text = await new Response(res.stream).text();
  const data = text ? JSON.parse(text) : null;
  return {
    exists: Boolean(data),
    notModified: false,
    etag: res.blob?.etag || null,
    data
  };
}

function isAuthorized(remoteDoc, request, prevAuthHash = '') {
  const sec = remoteDoc?.state?.settings?.security;
  const expectedHash = sec?.passwordHash;
  const campoHash = sec?.pinCampoHash;
  if (!expectedHash) return true;
  const provided = request.headers.get('x-farm-auth') || '';
  return (
    provided === expectedHash ||
    (campoHash && provided === campoHash) ||
    (prevAuthHash && prevAuthHash === expectedHash)
  );
}

function buildPublicCatalog(remoteData) {
  const state = remoteData?.state || {};
  const settings = state.settings || {};
  const eq = {
    huevosPorCarton: Math.max(1, Number(settings?.equivalencias?.huevosPorCarton) || 30),
    cartonesPorCaja: Math.max(1, Number(settings?.equivalencias?.cartonesPorCaja) || 12)
  };
  const productions = Array.isArray(state.productions) ? state.productions : [];
  const sales = Array.isArray(state.sales) ? state.sales : [];
  const losses = Array.isArray(state.losses) ? state.losses : [];

  const stock = {};
  for (const tipo of EGG_TYPES) {
    const inicial = Number(settings?.stockInicial?.[tipo]) || 0;
    let producido = 0;
    for (const p of productions) {
      const rawVal = p?.totalCartonesPorTipo?.[tipo];
      const hasRaw = rawVal !== undefined && rawVal !== null && rawVal !== '';
      const raw = hasRaw ? Number(rawVal) : NaN;
      if (!Number.isNaN(raw)) {
        producido += raw;
      } else {
        producido += (Number(p?.cajas?.[tipo]) || 0) * eq.cartonesPorCaja + (Number(p?.cartones?.[tipo]) || 0);
      }
    }
    let vendido = 0;
    for (const s of sales) {
      for (const it of getSaleItems(s, eq.cartonesPorCaja)) {
        if (it.tipoHuevo === tipo) vendido += Number(it.totalCartones) || 0;
      }
    }
    let merma = 0;
    for (const l of losses) {
      if (l?.tipoHuevo === tipo) merma += Number(l.totalCartones) || 0;
    }
    const dispCartones = Math.max(0, Math.round((inicial + producido - vendido - merma) * 100) / 100);
    stock[tipo] = {
      disponibleCartones: dispCartones,
      disponibleHuevos: Math.round(dispCartones * eq.huevosPorCarton)
    };
  }

  const pmRaw = settings?.pagoMovil;
  const pagoMovil = pmRaw && typeof pmRaw === 'object'
    ? {
        activo: pmRaw.activo !== false,
        banco: String(pmRaw.banco || ''),
        cedula: String(pmRaw.cedula || ''),
        telefono: String(pmRaw.telefono || '')
      }
    : {
        activo: true,
        banco: '0114 - Banco del Caribe',
        cedula: '24201758',
        telefono: '04145586243'
      };

  return {
    nombreGranja: normalizeFarmName(settings.nombreGranja),
    moneda: settings.moneda || '$',
    tasaBCV: Number(settings.tasaBCV) || 0,
    equivalencias: eq,
    precios: settings.precios || {},
    pagoMovil,
    stock,
    updatedAt: remoteData?.updatedAt || new Date().toISOString()
  };
}

function resolveInvoiceTargetByToken(state, token) {
  const cleanToken = String(token || '').trim();
  if (cleanToken.length < 16) return null;
  const sales = Array.isArray(state?.sales) ? state.sales : [];
  const clients = Array.isArray(state?.clients) ? state.clients : [];

  const matchedSale = sales.find((s) => s?.payToken && safeTokenEqual(s.payToken, cleanToken));
  if (matchedSale) {
    const matchedClient = clients.find((c) => c.id === matchedSale.clienteId) || null;
    return { scope: 'sale', sale: matchedSale, client: matchedClient };
  }
  const matchedClient = clients.find((c) => c?.payToken && safeTokenEqual(c.payToken, cleanToken));
  if (matchedClient) {
    return { scope: 'client', sale: null, client: matchedClient };
  }
  return null;
}

function buildPublicInvoice(remoteData, token = '') {
  const state = remoteData?.state || {};
  const settings = state.settings || {};
  const sales = Array.isArray(state.sales) ? state.sales : [];
  const paymentReports = Array.isArray(state.paymentReports) ? state.paymentReports : [];
  const tasaBCV = Number(settings.tasaBCV) || 0;
  const catalog = buildPublicCatalog(remoteData);

  const target = resolveInvoiceTargetByToken(state, token);
  if (!target) return null;

  if (target.scope === 'sale') {
    const sale = target.sale;
    const client = target.client;
    const pay = getSalePaymentSummary(sale);
    const pendingReps = paymentReports.filter((r) => r.estado === 'Pendiente' && r.saleId === sale.id);
    const pendingReportsUsd = Math.round(
      pendingReps.reduce((sum, r) => sum + (Number(r.montoUsd) || 0), 0) * 100
    ) / 100;
    const abonosPublic = sanitizeAbonosPublic(pay.abonos);

    return {
      scope: 'sale',
      nombreGranja: catalog.nombreGranja,
      moneda: catalog.moneda,
      tasaBCV,
      pagoMovil: catalog.pagoMovil,
      clienteNombre: sale.clienteNombre || client?.nombre || 'Cliente',
      clienteTelefonoMask: maskPhone(client?.telefono || ''),
      estado: pay.estado,
      fecha: sale.fecha || '',
      tasaVenta: Number(sale.tasaVenta) || Number(sale.tasaBCV) || 0,
      totalVentaUsd: pay.totalUsd,
      totalVentaBs: tasaBCV > 0 ? Math.round(pay.totalUsd * tasaBCV * 100) / 100 : 0,
      montoPagadoUsd: pay.pagadoUsd,
      montoPagadoBs: pay.totalBsPagado > 0
        ? pay.totalBsPagado
        : (tasaBCV > 0 ? Math.round(pay.pagadoUsd * tasaBCV * 100) / 100 : 0),
      montoUsd: pay.saldoUsd,
      montoBs: tasaBCV > 0 ? Math.round(pay.saldoUsd * tasaBCV * 100) / 100 : 0,
      abonos: abonosPublic,
      pendingReportsCount: pendingReps.length,
      pendingReportsUsd,
      items: getSaleItems(sale).map((it) => ({
        fecha: sale.fecha || '',
        resumen: `${it.cantidad} ${it.unidad}(s) Tipo ${it.tipoHuevo}`,
        montoUsd: it.subtotal,
        pagadoUsd: 0,
        saldoUsd: it.subtotal,
        estado: pay.estado
      }))
    };
  }

  const client = target.client;
  const normClientName = client ? normalizeClientName(client.nombre) : '';
  const pendingSales = sales.filter((s) => {
    const pay = getSalePaymentSummary(s);
    if (pay.isPaid) return false;
    if (s.clienteId && s.clienteId === client.id) return true;
    if (normClientName && normalizeClientName(s.clienteNombre) === normClientName) return true;
    return false;
  });

  let totalVentaUsd = 0;
  let montoPagadoUsd = 0;
  let montoPagadoBs = 0;
  let montoUsd = 0;
  const allAbonos = [];

  const items = pendingSales.map((s) => {
    const pay = getSalePaymentSummary(s);
    totalVentaUsd += pay.totalUsd;
    montoPagadoUsd += pay.pagadoUsd;
    montoPagadoBs += pay.totalBsPagado;
    montoUsd += pay.saldoUsd;
    for (const a of sanitizeAbonosPublic(pay.abonos)) {
      allAbonos.push(a);
    }
    return {
      fecha: s.fecha || '',
      resumen: formatSaleItemsSummary(s),
      montoUsd: pay.totalUsd,
      pagadoUsd: pay.pagadoUsd,
      saldoUsd: pay.saldoUsd,
      estado: pay.estado
    };
  });

  totalVentaUsd = Math.round(totalVentaUsd * 100) / 100;
  montoPagadoUsd = Math.round(montoPagadoUsd * 100) / 100;
  montoPagadoBs = Math.round(montoPagadoBs * 100) / 100;
  montoUsd = Math.round(montoUsd * 100) / 100;

  const pendingReps = paymentReports.filter((r) => r.estado === 'Pendiente' && r.clienteId === client.id);
  const pendingReportsUsd = Math.round(
    pendingReps.reduce((sum, r) => sum + (Number(r.montoUsd) || 0), 0) * 100
  ) / 100;

  const estado = montoUsd <= 0.009 ? 'Pagado' : (montoPagadoUsd > 0.009 ? 'Parcial' : 'Pendiente');

  return {
    scope: 'client',
    nombreGranja: catalog.nombreGranja,
    moneda: catalog.moneda,
    tasaBCV,
    pagoMovil: catalog.pagoMovil,
    clienteNombre: client?.nombre || pendingSales[0]?.clienteNombre || 'Cliente',
    clienteTelefonoMask: maskPhone(client?.telefono || ''),
    estado,
    totalVentaUsd,
    totalVentaBs: tasaBCV > 0 ? Math.round(totalVentaUsd * tasaBCV * 100) / 100 : 0,
    montoPagadoUsd,
    montoPagadoBs: montoPagadoBs > 0
      ? montoPagadoBs
      : (tasaBCV > 0 ? Math.round(montoPagadoUsd * tasaBCV * 100) / 100 : 0),
    montoUsd,
    montoBs: tasaBCV > 0 ? Math.round(montoUsd * tasaBCV * 100) / 100 : 0,
    abonos: allAbonos.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || ''))),
    pendingReportsCount: pendingReps.length,
    pendingReportsUsd,
    items
  };
}

export async function GET(request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.VERCEL_OIDC_TOKEN) {
    return jsonResponse({ ok: false, error: 'blob_not_configured' }, 503);
  }

  try {
    const url = new URL(request.url);
    const farmId = sanitizeFarmId(url.searchParams.get('farm'));
    const mode = url.searchParams.get('mode') || 'full';
    const pathname = `farms/${farmId}.json`;

    if (mode === 'proof') {
      const key = String(url.searchParams.get('k') || '').trim();
      if (!/^[A-Za-z0-9_-]{18,48}$/.test(key)) {
        return jsonResponse({ ok: false, error: 'invalid_proof_key' }, 400);
      }
      const res = await get(`proofs/${farmId}/${key}`, { access: 'private', useCache: true });
      if (!res) {
        return jsonResponse({ ok: false, error: 'proof_not_found' }, 404);
      }
      const mime = res.blob?.contentType || 'image/jpeg';
      return new Response(res.stream, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'private, max-age=86400'
        }
      });
    }

    const ifNoneMatch = (mode === 'auth' || mode === 'catalog' || mode === 'invoice' || mode === 'backups' || mode === 'backup')
      ? ''
      : (request.headers.get('x-sync-etag') || '');

    const remote = await readRemoteDoc(pathname, ifNoneMatch);

    if (mode === 'backups' || mode === 'backup') {
      if (!remote.exists) {
        return jsonResponse({ ok: false, error: 'farm_not_found' }, 404);
      }
      const sec = remote.data?.state?.settings?.security;
      const expectedAdminHash = sec?.passwordHash;
      const provided = request.headers.get('x-farm-auth') || '';
      if (expectedAdminHash && provided !== expectedAdminHash) {
        return jsonResponse({ ok: false, error: 'admin_auth_required' }, 401);
      }
      if (mode === 'backups') {
        const listed = await list({ prefix: `backups/${farmId}/`, limit: 60 });
        const backups = (listed.blobs || [])
          .map((b) => {
            const match = String(b.pathname || '').match(/(\d{4}-\d{2}-\d{2})\.json$/);
            return {
              date: match ? match[1] : '',
              size: Number(b.size) || 0,
              uploadedAt: b.uploadedAt || null
            };
          })
          .filter((b) => b.date)
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 30);
        return jsonResponse({ ok: true, backups });
      }
      const date = String(url.searchParams.get('date') || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return jsonResponse({ ok: false, error: 'invalid_backup_date' }, 400);
      }
      const bRes = await get(`backups/${farmId}/${date}.json`, { access: 'private', useCache: false });
      if (!bRes) {
        return jsonResponse({ ok: false, error: 'backup_not_found' }, 404);
      }
      const bText = await new Response(bRes.stream).text();
      const bData = bText ? JSON.parse(bText) : null;
      return jsonResponse({ ok: true, date, data: bData });
    }

    if (mode === 'auth') {
      const sec = remote.data?.state?.settings?.security || null;
      return jsonResponse({
        ok: true,
        exists: remote.exists,
        security: sec && sec.passwordHash ? sec : null,
        nombreGranja: remote.data?.state?.settings?.nombreGranja
          ? normalizeFarmName(remote.data.state.settings.nombreGranja)
          : null
      });
    }

    if (mode === 'catalog') {
      if (!remote.exists) {
        return jsonResponse({ ok: false, error: 'farm_not_found' }, 404);
      }
      return jsonResponse({
        ok: true,
        exists: true,
        catalog: buildPublicCatalog(remote.data)
      });
    }

    if (mode === 'invoice') {
      if (!remote.exists) {
        return jsonResponse({ ok: false, error: 'farm_not_found' }, 404);
      }
      const token = String(url.searchParams.get('p') || '').trim();
      if (!token || token.length < 16) {
        return jsonResponse(
          { ok: false, error: 'Enlace de pago inválido o antiguo. Solicita un nuevo enlace seguro a la granja.' },
          401
        );
      }
      const invoice = buildPublicInvoice(remote.data, token);
      if (!invoice) {
        return jsonResponse(
          { ok: false, error: 'Enlace de pago no encontrado o vencido. Solicita uno nuevo a la granja.' },
          404
        );
      }
      return jsonResponse({
        ok: true,
        exists: true,
        invoice
      });
    }

    if (remote.notModified) {
      return jsonResponse({ ok: true, exists: true, unchanged: true, etag: remote.etag });
    }

    if (remote.exists && !isAuthorized(remote.data, request)) {
      return jsonResponse(
        {
          ok: false,
          error: 'auth_required',
          security: remote.data?.state?.settings?.security || null
        },
        401
      );
    }

    return jsonResponse({
      ok: true,
      exists: remote.exists,
      etag: remote.etag,
      data: remote.data
    });
  } catch (err) {
    console.error('Error en GET /api/sync:', err);
    return jsonResponse({ ok: false, error: err.message || 'sync_read_failed' }, 500);
  }
}

export async function POST(request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.VERCEL_OIDC_TOKEN) {
    return jsonResponse({ ok: false, error: 'blob_not_configured' }, 503);
  }

  try {
    const url = new URL(request.url);
    const farmId = sanitizeFarmId(url.searchParams.get('farm'));
    const mode = url.searchParams.get('mode') || 'full';
    const pathname = `farms/${farmId}.json`;
    const payload = await request.json();

    if (mode === 'order') {
      const remote = await readRemoteDoc(pathname, '');
      if (!remote.exists || !remote.data?.state) {
        return jsonResponse({ ok: false, error: 'farm_not_found' }, 404);
      }

      const clienteNombre = String(payload?.clienteNombre || '').trim().slice(0, 80);
      const clienteTelefono = String(payload?.clienteTelefono || '').trim().slice(0, 30);
      const phoneKey = normalizePhoneKey(clienteTelefono);
      const nameKey = normalizeClientName(clienteNombre);
      const notas = String(payload?.notas || '').trim().slice(0, 240);
      const rawItems = Array.isArray(payload?.items) ? payload.items : [];

      if (clienteNombre.length < 2 || phoneKey.length < 7 || rawItems.length === 0) {
        return jsonResponse({ ok: false, error: 'missing_client_contact_or_items' }, 400);
      }

      const catalog = buildPublicCatalog(remote.data);
      const cartonesPorCaja = catalog.equivalencias.cartonesPorCaja;
      const tasaBCV = Number(catalog.tasaBCV) || 0;

      const cleanItems = [];
      let totalCartones = 0;
      let totalVenta = 0;

      for (const rawItem of rawItems) {
        const tipoHuevo = EGG_TYPES.includes(rawItem?.tipoHuevo) ? rawItem.tipoHuevo : null;
        const unidad = rawItem?.unidad === 'caja' ? 'caja' : 'carton';
        const cantidad = Math.round((Number(rawItem?.cantidad) || 0) * 100) / 100;
        if (!tipoHuevo || cantidad <= 0 || cantidad > 500) continue;

        const unitCartones = unidad === 'caja' ? cantidad * cartonesPorCaja : cantidad;
        const precioUnitario = Number(catalog.precios?.[tipoHuevo]?.[unidad]) || 0;
        const subtotal = Math.round(cantidad * precioUnitario * 100) / 100;

        cleanItems.push({
          tipoHuevo,
          unidad,
          cantidad,
          totalCartones: Math.round(unitCartones * 100) / 100,
          precioUnitario,
          subtotal
        });
        totalCartones += unitCartones;
        totalVenta += subtotal;
      }

      if (cleanItems.length === 0) {
        return jsonResponse({ ok: false, error: 'empty_order_items' }, 400);
      }

      totalCartones = Math.round(totalCartones * 100) / 100;
      totalVenta = Math.round(totalVenta * 100) / 100;
      const totalBs = tasaBCV > 0 ? Math.round(totalVenta * tasaBCV * 100) / 100 : 0;
      const nowISO = new Date().toISOString();
      const fecha = String(payload?.fecha || '').slice(0, 10) || nowISO.slice(0, 10);
      const referenciaPago = sanitizeReferencia(payload?.referenciaPago);
      const rawProofOrder = sanitizeProofDataUrl(payload?.comprobantePago);
      const comprobantePago = rawProofOrder ? await offloadProofDataUrl(rawProofOrder, farmId) : '';

      const newOrder = {
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fecha,
        clienteNombre,
        clienteTelefono,
        items: cleanItems,
        totalCartones,
        totalVenta,
        tasaBCV,
        totalBs,
        notas,
        referenciaPago,
        comprobantePago,
        estado: 'Nuevo',
        createdAt: nowISO,
        updatedAt: nowISO
      };

      const nextDoc = JSON.parse(JSON.stringify(remote.data));
      if (!Array.isArray(nextDoc.state.clients)) nextDoc.state.clients = [];
      let matchedClient = nextDoc.state.clients.find((c) => {
        const cPhone = normalizePhoneKey(c?.telefono);
        const cName = normalizeClientName(c?.nombre);
        return (phoneKey && cPhone && cPhone === phoneKey) || (nameKey && cName && cName === nameKey);
      });
      if (matchedClient) {
        if (!String(matchedClient.telefono || '').trim() && clienteTelefono) {
          matchedClient.telefono = clienteTelefono;
          matchedClient.updatedAt = nowISO;
        }
      } else {
        matchedClient = {
          id: `cli_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          nombre: clienteNombre,
          telefono: clienteTelefono,
          notas: notas || 'Registrado desde Portal Pedidos',
          payToken: generatePayToken(),
          createdAt: nowISO,
          updatedAt: nowISO
        };
        nextDoc.state.clients.push(matchedClient);
      }
      newOrder.clienteId = matchedClient.id;

      if (!Array.isArray(nextDoc.state.orders)) nextDoc.state.orders = [];
      nextDoc.state.orders.unshift(newOrder);

      if (!Array.isArray(nextDoc.state.auditLogs)) nextDoc.state.auditLogs = [];
      const itemSummary = cleanItems.map((it) => `${it.cantidad} ${it.unidad}(s) ${it.tipoHuevo}`).join(', ');
      const proofSuffix = [
        referenciaPago ? `Ref: ${referenciaPago}` : '',
        comprobantePago ? 'Con comprobante' : ''
      ].filter(Boolean).join(' · ');
      nextDoc.state.auditLogs.unshift({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowISO,
        createdAt: nowISO,
        actor: 'Portal Pedidos',
        action: 'crear',
        entity: 'Pedido Cliente',
        summary: `Nuevo pedido de ${clienteNombre}: ${itemSummary} ($${totalVenta.toFixed(2)})${proofSuffix ? ` · ${proofSuffix}` : ''}`
      });
      nextDoc.state.auditLogs = nextDoc.state.auditLogs.slice(0, MAX_AUDIT_LOGS);
      nextDoc.version = Date.now();
      nextDoc.updatedAt = nowISO;

      const blob = await put(pathname, JSON.stringify(nextDoc), {
        access: 'private',
        contentType: 'application/json',
        allowOverwrite: true
      });

      return jsonResponse({
        ok: true,
        etag: blob.etag || null,
        order: newOrder
      });
    }

    if (mode === 'payment') {
      const remote = await readRemoteDoc(pathname, '');
      if (!remote.exists || !remote.data?.state) {
        return jsonResponse({ ok: false, error: 'farm_not_found' }, 404);
      }

      const token = String(payload?.token || url.searchParams.get('p') || '').trim();
      if (!token || token.length < 16) {
        return jsonResponse(
          { ok: false, error: 'Enlace de pago inválido o vencido. Solicita un nuevo enlace seguro a la granja.' },
          401
        );
      }

      const nextDoc = JSON.parse(JSON.stringify(remote.data));
      const target = resolveInvoiceTargetByToken(nextDoc.state, token);
      if (!target) {
        return jsonResponse(
          { ok: false, error: 'Enlace de pago no encontrado o vencido. Solicita uno nuevo a la granja.' },
          404
        );
      }

      const matchedSale = target.sale;
      const matchedClient = target.client;
      const salesList = Array.isArray(nextDoc.state.sales) ? nextDoc.state.sales : [];

      let saldoPendiente = 0;
      let saleResumen = '';
      if (matchedSale) {
        const pay = getSalePaymentSummary(matchedSale);
        saldoPendiente = pay.saldoUsd;
        saleResumen = `${formatSaleItemsSummary(matchedSale)} (${matchedSale.fecha || ''})`;
      } else if (matchedClient) {
        const normClientName = normalizeClientName(matchedClient.nombre);
        const pendingSales = salesList.filter((s) => {
          const pay = getSalePaymentSummary(s);
          if (pay.isPaid) return false;
          if (s.clienteId && s.clienteId === matchedClient.id) return true;
          if (normClientName && normalizeClientName(s.clienteNombre) === normClientName) return true;
          return false;
        });
        saldoPendiente = Math.round(
          pendingSales.reduce((sum, s) => sum + getSalePaymentSummary(s).saldoUsd, 0) * 100
        ) / 100;
        saleResumen = pendingSales.length > 0 ? `${pendingSales.length} venta(s) pendiente(s)` : 'Saldo de cuenta';
      }

      if (saldoPendiente <= 0.009) {
        return jsonResponse(
          { ok: false, error: 'Este pedido o cuenta ya fue pagado en su totalidad.' },
          409
        );
      }

      const referenciaPago = sanitizeReferencia(payload?.referenciaPago);
      const rawProofPayment = sanitizeProofDataUrl(payload?.comprobantePago);
      const comprobantePago = rawProofPayment ? await offloadProofDataUrl(rawProofPayment, farmId) : '';
      const notas = String(payload?.notas || '').trim().slice(0, 240);
      const tasaBCV = Math.round((Number(nextDoc.state?.settings?.tasaBCV) || 0) * 100) / 100;
      const montoUsdInput = Math.round((Number(payload?.montoUsd) || 0) * 100) / 100;

      if (!referenciaPago && !comprobantePago && !notas) {
        return jsonResponse({ ok: false, error: 'Ingresa el número de referencia, adjunta la foto o escribe una nota del pago.' }, 400);
      }

      const montoUsd = montoUsdInput > 0 ? montoUsdInput : saldoPendiente;
      if (montoUsd <= 0) {
        return jsonResponse({ ok: false, error: 'El monto a pagar debe ser mayor a $0.00.' }, 400);
      }
      if (montoUsd > saldoPendiente + 0.01) {
        return jsonResponse(
          { ok: false, error: `El monto ($${montoUsd.toFixed(2)}) no puede superar el saldo pendiente de $${saldoPendiente.toFixed(2)}.` },
          400
        );
      }
      const clampedMontoUsd = Math.round(Math.min(saldoPendiente, montoUsd) * 100) / 100;
      const saldoDespuesEstimadoUsd = Math.round(Math.max(0, saldoPendiente - clampedMontoUsd) * 100) / 100;
      const esParcial = saldoDespuesEstimadoUsd > 0.009;
      const montoBs = tasaBCV > 0 ? Math.round(clampedMontoUsd * tasaBCV * 100) / 100 : 0;
      const nowISO = new Date().toISOString();
      const fecha = nowISO.slice(0, 10);

      const resolvedNombre = matchedSale?.clienteNombre || matchedClient?.nombre || 'Cliente';
      const resolvedTelefono = matchedClient?.telefono || '';

      const newReport = {
        id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fecha,
        saleId: matchedSale?.id || '',
        saleResumen,
        clienteId: matchedSale?.clienteId || matchedClient?.id || '',
        clienteNombre: resolvedNombre,
        clienteTelefono: resolvedTelefono,
        montoUsd: clampedMontoUsd,
        saldoAntesUsd: saldoPendiente,
        saldoDespuesEstimadoUsd,
        esParcial,
        tasaBCV,
        montoBs,
        referenciaPago,
        comprobantePago,
        notas,
        estado: 'Pendiente',
        createdAt: nowISO,
        updatedAt: nowISO
      };

      if (!Array.isArray(nextDoc.state.paymentReports)) nextDoc.state.paymentReports = [];
      nextDoc.state.paymentReports.unshift(newReport);

      if (!Array.isArray(nextDoc.state.auditLogs)) nextDoc.state.auditLogs = [];
      const refText = referenciaPago ? `Ref: ${referenciaPago}` : '';
      const photoText = comprobantePago ? 'Con comprobante' : '';
      const partialText = esParcial ? `Abono parcial (restaría $${saldoDespuesEstimadoUsd.toFixed(2)})` : 'Pago total';
      const extra = [partialText, refText, photoText].filter(Boolean).join(' · ');
      nextDoc.state.auditLogs.unshift({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowISO,
        createdAt: nowISO,
        actor: 'Portal Pagos',
        action: 'crear',
        entity: 'Pago Cliente',
        summary: `Pago reportado por ${resolvedNombre}: $${clampedMontoUsd.toFixed(2)}${tasaBCV > 0 ? ` (Bs. ${montoBs.toFixed(2)} @ ${tasaBCV.toFixed(2)})` : ''}${extra ? ` · ${extra}` : ''}`
      });
      nextDoc.state.auditLogs = nextDoc.state.auditLogs.slice(0, MAX_AUDIT_LOGS);
      nextDoc.version = Date.now();
      nextDoc.updatedAt = nowISO;

      const blob = await put(pathname, JSON.stringify(nextDoc), {
        access: 'private',
        contentType: 'application/json',
        allowOverwrite: true
      });

      return jsonResponse({
        ok: true,
        etag: blob.etag || null,
        paymentReport: {
          code: newReport.id.slice(-5).toUpperCase(),
          fecha: newReport.fecha,
          clienteNombre: newReport.clienteNombre,
          clienteTelefonoMask: maskPhone(resolvedTelefono),
          montoUsd: newReport.montoUsd,
          saldoAntesUsd: newReport.saldoAntesUsd,
          saldoDespuesEstimadoUsd: newReport.saldoDespuesEstimadoUsd,
          esParcial: newReport.esParcial,
          tasaBCV: newReport.tasaBCV,
          montoBs: newReport.montoBs,
          referenciaPago: newReport.referenciaPago,
          comprobantePago: newReport.comprobantePago,
          notas: newReport.notas
        }
      });
    }

    if (!payload || typeof payload !== 'object' || !payload.state) {
      return jsonResponse({ ok: false, error: 'invalid_payload' }, 400);
    }

    const remote = await readRemoteDoc(pathname, '');
    if (remote.exists && !isAuthorized(remote.data, request, payload.prevAuthHash)) {
      return jsonResponse(
        {
          ok: false,
          error: 'auth_required',
          security: remote.data?.state?.settings?.security || null
        },
        401
      );
    }

    const remoteSec = remote.data?.state?.settings?.security;
    const providedAuth = request.headers.get('x-farm-auth') || '';
    const isCampoAuth = Boolean(
      remoteSec?.passwordHash &&
      remoteSec?.pinCampoHash &&
      providedAuth === remoteSec.pinCampoHash &&
      providedAuth !== remoteSec.passwordHash
    );
    if (isCampoAuth && payload.state?.settings) {
      payload.state.settings.security = remoteSec;
    }

    const merged = mergeFarmDocuments(remote.data, payload);
    await offloadStateProofs(merged.state, farmId);

    const todayVE = getCaracasTodayISO();
    const shouldBackupToday = merged.lastBackupDate !== todayVE;
    const serialized = JSON.stringify(shouldBackupToday ? { ...merged, lastBackupDate: todayVE } : merged);
    if (shouldBackupToday) {
      try {
        await put(`backups/${farmId}/${todayVE}.json`, serialized, {
          access: 'private',
          contentType: 'application/json',
          allowOverwrite: true
        });
        merged.lastBackupDate = todayVE;
        try {
          const listed = await list({ prefix: `backups/${farmId}/`, limit: 100 });
          const sorted = (listed.blobs || [])
            .map((b) => {
              const m = String(b.pathname || '').match(/(\d{4}-\d{2}-\d{2})\.json$/);
              return { pathname: b.pathname, date: m ? m[1] : '' };
            })
            .filter((b) => b.date)
            .sort((a, b) => b.date.localeCompare(a.date));
          const oldPaths = sorted.slice(30).map((b) => b.pathname);
          if (oldPaths.length > 0) {
            await del(oldPaths);
          }
        } catch (pruneErr) {
          console.warn('No se pudieron limpiar respaldos antiguos:', pruneErr?.message || pruneErr);
        }
      } catch (bkErr) {
        console.warn('No se pudo crear respaldo automático diario:', bkErr?.message || bkErr);
      }
    }

    const blob = await put(pathname, JSON.stringify(merged), {
      access: 'private',
      contentType: 'application/json',
      allowOverwrite: true
    });

    return jsonResponse({
      ok: true,
      etag: blob.etag || null,
      data: merged
    });
  } catch (err) {
    console.error('Error en POST /api/sync:', err);
    return jsonResponse({ ok: false, error: err.message || 'sync_write_failed' }, 500);
  }
}
