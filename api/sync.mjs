import { get, put } from '@vercel/blob';

const COLLECTIONS = ['productions', 'sales', 'clients', 'expenses', 'mortalities', 'feedConsumptions', 'losses', 'auditLogs'];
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

export async function GET(request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.VERCEL_OIDC_TOKEN) {
    return jsonResponse({ ok: false, error: 'blob_not_configured' }, 503);
  }

  try {
    const url = new URL(request.url);
    const farmId = sanitizeFarmId(url.searchParams.get('farm'));
    const mode = url.searchParams.get('mode') || 'full';
    const pathname = `farms/${farmId}.json`;
    const ifNoneMatch = mode === 'auth' ? '' : (request.headers.get('x-sync-etag') || '');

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
    const pathname = `farms/${farmId}.json`;
    const payload = await request.json();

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
