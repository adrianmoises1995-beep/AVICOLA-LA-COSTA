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

function normalizeIsoDateToCaracas(rawDate) {
  if (!rawDate) return getCaracasTodayISO();
  const str = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) return getCaracasTodayISO(parsed);
  return str.slice(0, 10);
}

function jsonResponse(payload, status = 200, cacheControl = 'public, s-maxage=900, stale-while-revalidate=300') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl
    }
  });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function parseBcvHtmlRate(html) {
  if (!html) return null;
  const dolarSection = html.match(/id=["']dolar["'][\s\S]{0,600}?<strong>\s*([\d.,]+)\s*<\/strong>/i);
  const raw = dolarSection?.[1];
  if (!raw) return null;
  const normalized = raw.replace(/\./g, '').replace(',', '.').trim();
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : null;
}

async function fetchFromBcvOfficial() {
  const res = await fetchWithTimeout(
    'https://www.bcv.org.ve/',
    {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AvicolaLaCosta/1.0)',
        Accept: 'text/html'
      }
    },
    3500
  );
  if (!res.ok) throw new Error(`BCV HTTP ${res.status}`);
  const html = await res.text();
  const rate = parseBcvHtmlRate(html);
  if (!rate) throw new Error('No se pudo leer tasa USD desde bcv.org.ve');
  return {
    rate,
    source: 'bcv.org.ve',
    date: getCaracasTodayISO()
  };
}

async function fetchFromDolarApi() {
  const res = await fetchWithTimeout(
    'https://ve.dolarapi.com/v1/dolares/oficial',
    { headers: { Accept: 'application/json' } },
    4500
  );
  if (!res.ok) throw new Error(`DolarApi HTTP ${res.status}`);
  const data = await res.json();
  const rate = Math.round((Number(data?.promedio) || 0) * 100) / 100;
  if (!rate || rate <= 0) throw new Error('Tasa inválida en ve.dolarapi.com');
  return {
    rate,
    source: 've.dolarapi.com (BCV Oficial)',
    date: normalizeIsoDateToCaracas(data?.fechaActualizacion)
  };
}

export async function GET(request) {
  const url = new URL(request.url);
  const force = url.searchParams.get('force') === '1';
  const cacheHeader = force
    ? 'no-store, no-cache, must-revalidate'
    : 'public, s-maxage=900, stale-while-revalidate=300';

  try {
    const mirror = await fetchFromDolarApi();
    return jsonResponse({ ok: true, ...mirror, fetchedAt: new Date().toISOString() }, 200, cacheHeader);
  } catch (errMirror) {
    try {
      const official = await fetchFromBcvOfficial();
      return jsonResponse({ ok: true, ...official, fetchedAt: new Date().toISOString() }, 200, cacheHeader);
    } catch (errBcv) {
      return jsonResponse(
        {
          ok: false,
          error: `No se pudo consultar tasa BCV (${errMirror?.message || ''}; ${errBcv?.message || ''})`
        },
        502,
        'no-store'
      );
    }
  }
}
