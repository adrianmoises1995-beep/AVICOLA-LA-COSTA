import { get, put } from '@vercel/blob';

const COLLECTIONS = ['productions', 'sales', 'clients', 'expenses', 'mortalities', 'feedConsumptions', 'losses', 'orders', 'auditLogs'];
const EGG_TYPES = ['Extra', 'A', 'B', 'C'];
const MAX_AUDIT_LOGS = 200;
const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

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
  return (iHash.updatedAt || '') >= (rHash.updatedAt || '') ? iHash : rHash;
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
  const expectedHash = remoteDoc?.state?.settings?.security?.passwordHash;
  if (!expectedHash) return true;
  const provided = request.headers.get('x-farm-auth') || '';
  return provided === expectedHash || (prevAuthHash && prevAuthHash === expectedHash);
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
      const raw = Number(p?.totalCartonesPorTipo?.[tipo]);
      if (!Number.isNaN(raw)) {
        producido += raw;
      } else {
        producido += (Number(p?.cajas?.[tipo]) || 0) * eq.cartonesPorCaja + (Number(p?.cartones?.[tipo]) || 0);
      }
    }
    let vendido = 0;
    for (const s of sales) {
      if (s?.tipoHuevo === tipo) vendido += Number(s.totalCartones) || 0;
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
    nombreGranja: settings.nombreGranja || 'Granja Avícola La Costa',
    moneda: settings.moneda || '$',
    tasaBCV: Number(settings.tasaBCV) || 0,
    equivalencias: eq,
    precios: settings.precios || {},
    pagoMovil,
    stock,
    updatedAt: remoteData?.updatedAt || new Date().toISOString()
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
    const ifNoneMatch = (mode === 'auth' || mode === 'catalog') ? '' : (request.headers.get('x-sync-etag') || '');

    const remote = await readRemoteDoc(pathname, ifNoneMatch);

    if (mode === 'auth') {
      const sec = remote.data?.state?.settings?.security || null;
      return jsonResponse({
        ok: true,
        exists: remote.exists,
        security: sec && sec.passwordHash ? sec : null,
        nombreGranja: remote.data?.state?.settings?.nombreGranja || null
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
      nextDoc.state.auditLogs.unshift({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowISO,
        createdAt: nowISO,
        actor: 'Portal Pedidos',
        action: 'crear',
        entity: 'Pedido Cliente',
        summary: `Nuevo pedido de ${clienteNombre}: ${itemSummary} ($${totalVenta.toFixed(2)})`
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

    const merged = mergeFarmDocuments(remote.data, payload);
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
