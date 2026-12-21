function jsonResponse(payload, status = 200, cacheControl = 'public, s-maxage=3600, stale-while-revalidate=7200') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl
    }
  });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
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
    3000
  );
  if (!res.ok) throw new Error(`BCV HTTP ${res.status}`);
  const html = await res.text();
  const rate = parseBcvHtmlRate(html);
  if (!rate) throw new Error('No se pudo leer tasa USD desde bcv.org.ve');
  return {
    rate,
    source: 'bcv.org.ve',
    date: new Date().toISOString().slice(0, 10)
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
    date: (data?.fechaActualizacion || new Date().toISOString()).slice(0, 10)
  };
}

export async function GET(request) {
  const url = new URL(request.url);
  const force = url.searchParams.get('force') === '1';
  const cacheHeader = force
    ? 'no-store, no-cache, must-revalidate'
    : 'public, s-maxage=3600, stale-while-revalidate=7200';

  try {
    const official = await fetchFromBcvOfficial();
    return jsonResponse({ ok: true, ...official, fetchedAt: new Date().toISOString() }, 200, cacheHeader);
  } catch (errBcv) {
    try {
      const mirror = await fetchFromDolarApi();
      return jsonResponse({ ok: true, ...mirror, fetchedAt: new Date().toISOString() }, 200, cacheHeader);
    } catch (errMirror) {
      return jsonResponse(
        {
          ok: false,
          error: `No se pudo consultar tasa BCV (${errBcv?.message || ''}; ${errMirror?.message || ''})`
        },
        502,
        'no-store'
      );
    }
  }
}
