import { EGG_TYPES } from './store.js';

export function getEquivalencias(settings) {
  const huevosPorCarton = Math.max(1, Number(settings?.equivalencias?.huevosPorCarton) || 30);
  const cartonesPorCaja = Math.max(1, Number(settings?.equivalencias?.cartonesPorCaja) || 12);
  return {
    huevosPorCarton,
    cartonesPorCaja,
    huevosPorCaja: huevosPorCarton * cartonesPorCaja
  };
}

export function getGalponMortalities(galponId, mortalities = []) {
  return (mortalities || [])
    .filter((m) => m.galponId === galponId)
    .reduce((sum, m) => sum + (Number(m.cantidad) || 0), 0);
}

export function getGalponStats(galpon, mortalities = []) {
  const muertas = getGalponMortalities(galpon.id, mortalities);
  const base = galpon.avesIniciales !== undefined
    ? (Number(galpon.avesIniciales) || 0)
    : (Number(galpon.aves) || 0);
  const avesActivas = Math.max(0, base - muertas);
  return {
    ...galpon,
    avesIniciales: base,
    muertas,
    avesActivas
  };
}

export function getTotalMortality(mortalities = []) {
  return (mortalities || []).reduce((sum, m) => sum + (Number(m.cantidad) || 0), 0);
}

export function getTotalAves(settings, mortalities = []) {
  return (settings?.galpones || []).reduce(
    (sum, g) => sum + getGalponStats(g, mortalities).avesActivas,
    0
  );
}

export function toCartones(cajas = 0, cartones = 0, settings) {
  const { cartonesPorCaja } = getEquivalencias(settings);
  return (Number(cajas) || 0) * cartonesPorCaja + (Number(cartones) || 0);
}

export function splitCajasYCartones(totalCartones, settings) {
  const { cartonesPorCaja } = getEquivalencias(settings);
  const sign = totalCartones < 0 ? -1 : 1;
  const abs = Math.round(Math.abs(totalCartones) * 100) / 100;
  const cajas = Math.floor(abs / cartonesPorCaja);
  const cartones = Math.round((abs - cajas * cartonesPorCaja) * 100) / 100;
  return { sign, cajas, cartones };
}

export function formatCajasYCartones(totalCartones, settings, short = false) {
  const { sign, cajas, cartones } = splitCajasYCartones(totalCartones, settings);
  const prefix = sign < 0 ? '-' : '';
  if (cajas === 0 && cartones === 0) return short ? '0 cart.' : '0 cartones';
  const parts = [];
  if (cajas > 0) parts.push(`${cajas} ${cajas === 1 ? 'caja' : 'cajas'}`);
  if (cartones > 0) parts.push(`${cartones} ${short ? 'cart.' : (cartones === 1 ? 'cartón' : 'cartones')}`);
  return `${prefix}${parts.join(' + ')}`;
}

/**
 * Inventario disponible automático por tipo (Extra, A, B, C)
 * Calculado de forma determinística: stockInicial + producido - vendido
 * para evitar colisiones offline entre ambos teléfonos.
 */
export function calculateInventory(state) {
  const { settings, productions = [], sales = [], losses = [] } = state;
  const { huevosPorCarton, cartonesPorCaja } = getEquivalencias(settings);

  const byType = {};
  let totalDisponibleCartones = 0;
  let totalProducidoCartones = 0;
  let totalVendidoCartones = 0;
  let totalMermaCartones = 0;
  let valorInventarioEstimado = 0;

  for (const tipo of EGG_TYPES) {
    const inicial = Number(settings?.stockInicial?.[tipo]) || 0;
    let producido = 0;
    for (const p of productions) {
      const c = Number(p?.totalCartonesPorTipo?.[tipo]);
      if (!Number.isNaN(c)) {
        producido += c;
      } else {
        producido += toCartones(p?.cajas?.[tipo] || 0, p?.cartones?.[tipo] || 0, settings);
      }
    }

    let vendido = 0;
    for (const s of sales) {
      if (s.tipoHuevo === tipo) {
        vendido += Number(s.totalCartones) || 0;
      }
    }

    let merma = 0;
    for (const l of losses) {
      if (l.tipoHuevo === tipo) {
        merma += Number(l.totalCartones) || 0;
      }
    }

    const disponibleCartones = Math.round((inicial + producido - vendido - merma) * 100) / 100;
    const disponibleHuevos = Math.round(disponibleCartones * huevosPorCarton);
    const precioCarton = Number(settings?.precios?.[tipo]?.carton) || 0;

    byType[tipo] = {
      tipo,
      inicialCartones: inicial,
      producidoCartones: Math.round(producido * 100) / 100,
      vendidoCartones: Math.round(vendido * 100) / 100,
      mermaCartones: Math.round(merma * 100) / 100,
      disponibleCartones,
      disponibleHuevos,
      disponibleCajasDecimal: Math.round((disponibleCartones / cartonesPorCaja) * 100) / 100,
      textoCajasCartones: formatCajasYCartones(disponibleCartones, settings, true),
      valorEstimado: Math.max(0, disponibleCartones) * precioCarton
    };

    totalDisponibleCartones += disponibleCartones;
    totalProducidoCartones += producido;
    totalVendidoCartones += vendido;
    totalMermaCartones += merma;
    valorInventarioEstimado += byType[tipo].valorEstimado;
  }

  return {
    byType,
    totalDisponibleCartones: Math.round(totalDisponibleCartones * 100) / 100,
    totalDisponibleHuevos: Math.round(totalDisponibleCartones * huevosPorCarton),
    totalProducidoCartones: Math.round(totalProducidoCartones * 100) / 100,
    totalVendidoCartones: Math.round(totalVendidoCartones * 100) / 100,
    totalMermaCartones: Math.round(totalMermaCartones * 100) / 100,
    valorInventarioEstimado
  };
}

/**
 * Inventario de insumos (Separadores y Alimento) + costo promedio ponderado real
 * Separadores se consumen automáticamente 1 a 1 con cada cartón de huevos producido.
 */
export function calculateSupplyInventory(state) {
  const { settings, productions = [], expenses = [], feedConsumptions = [] } = state;
  const ec = settings?.estructuraCostos || {};
  const initInsumos = settings?.stockInicialInsumos || {};

  let prodCartonesTotal = 0;
  for (const p of productions) {
    for (const tipo of EGG_TYPES) {
      const c = Number(p?.totalCartonesPorTipo?.[tipo]);
      if (!Number.isNaN(c)) {
        prodCartonesTotal += c;
      } else {
        prodCartonesTotal += toCartones(p?.cajas?.[tipo] || 0, p?.cartones?.[tipo] || 0, settings);
      }
    }
  }
  prodCartonesTotal = Math.round(prodCartonesTotal * 100) / 100;

  let sepComprados = 0;
  let sepGastado = 0;
  let sepComprasCount = 0;
  let alimComprados = 0;
  let alimGastado = 0;
  let alimComprasCount = 0;

  for (const e of expenses) {
    const qty = Number(e?.cantidad) || 0;
    const tot = Number(e?.total) || 0;
    if (e.categoria === 'Separadores') {
      sepComprados += qty;
      sepGastado += tot;
      sepComprasCount += 1;
    } else if (e.categoria === 'Alimento') {
      alimComprados += qty;
      alimGastado += tot;
      alimComprasCount += 1;
    }
  }

  const sepInicial = Number(initInsumos.separadores) || 0;
  const sepDisponible = Math.round((sepInicial + sepComprados - prodCartonesTotal) * 100) / 100;
  const sepCostoBase = Number(ec.costoSeparadorPorCarton) || 0;
  const sepCostoPromedio = sepComprados > 0 ? sepGastado / sepComprados : sepCostoBase;

  const { cartonesPorCaja } = getEquivalencias(settings);
  const dailySummaries = getDailyProductionSummaries(productions, settings);
  let cartRecent = 0;
  let diasRecent = 0;
  for (const d of dailySummaries) {
    cartRecent += d.totalCartones;
    diasRecent += d.diasPeriodo || 1;
    if (diasRecent >= 30) break;
  }
  const refCartonesDia = ((Number(settings?.referenciaSemanal?.cajasHuevoSemana) || 0) * cartonesPorCaja) / 7;
  const sepConsumoDiario = diasRecent > 0 ? cartRecent / diasRecent : refCartonesDia;
  const sepDiasRestantes = sepConsumoDiario > 0
    ? Math.max(0, Math.round((sepDisponible / sepConsumoDiario) * 10) / 10)
    : null;

  const sacosPorSemana = Number(ec.sacosPorSemana) || Number(settings?.referenciaSemanal?.sacosAlimentoSemana) || 3.5;
  const alimConsumoDiario = sacosPorSemana / 7;
  const consumoAutoActivo = Boolean(initInsumos.consumoAlimentoAuto);
  const consumoAutoDesde = initInsumos.consumoAlimentoAutoDesde || null;
  let diasAutoTranscurridos = 0;
  if (consumoAutoActivo && consumoAutoDesde) {
    const startDt = parseISODate(consumoAutoDesde);
    const todayDt = parseISODate(getTodayISO());
    if (todayDt >= startDt) {
      diasAutoTranscurridos = Math.floor((todayDt - startDt) / 86400000) + 1;
    }
  }
  const consumoAutoSacos = Math.round(diasAutoTranscurridos * alimConsumoDiario * 100) / 100;

  const alimInicial = Number(initInsumos.sacosAlimento) || 0;
  const alimConsumidosManual = (feedConsumptions || []).reduce((s, f) => s + (Number(f?.cantidad) || 0), 0);
  const alimConsumidos = alimConsumidosManual + consumoAutoSacos;
  const alimDisponible = Math.round((alimInicial + alimComprados - alimConsumidos) * 100) / 100;
  const alimCostoBase = Number(ec.precioSaco) || 0;
  const alimCostoPromedio = alimComprados > 0 ? alimGastado / alimComprados : alimCostoBase;
  const alimDiasRestantes = alimConsumoDiario > 0
    ? Math.max(0, Math.round((alimDisponible / alimConsumoDiario) * 10) / 10)
    : null;

  return {
    separadores: {
      inicial: sepInicial,
      comprados: Math.round(sepComprados * 100) / 100,
      consumidos: prodCartonesTotal,
      disponible: sepDisponible,
      faltante: sepDisponible < 0 ? Math.round(Math.abs(sepDisponible) * 100) / 100 : 0,
      consumoDiario: Math.round(sepConsumoDiario * 100) / 100,
      diasRestantes: sepDiasRestantes,
      totalGastado: sepGastado,
      comprasCount: sepComprasCount,
      usaPromedioReal: sepComprados > 0,
      costoPromedio: sepCostoPromedio,
      valorStock: Math.max(0, sepDisponible) * sepCostoPromedio
    },
    alimento: {
      inicial: alimInicial,
      comprados: Math.round(alimComprados * 100) / 100,
      consumidosManual: Math.round(alimConsumidosManual * 100) / 100,
      consumoAutoActivo,
      consumoAutoDesde,
      diasAutoTranscurridos,
      consumoAutoSacos,
      consumidos: Math.round(alimConsumidos * 100) / 100,
      disponible: alimDisponible,
      faltante: alimDisponible < 0 ? Math.round(Math.abs(alimDisponible) * 100) / 100 : 0,
      consumoDiario: Math.round(alimConsumoDiario * 100) / 100,
      diasRestantes: alimDiasRestantes,
      totalGastado: alimGastado,
      comprasCount: alimComprasCount,
      usaPromedioReal: alimComprados > 0,
      costoPromedio: alimCostoPromedio,
      valorStock: Math.max(0, alimDisponible) * alimCostoPromedio
    }
  };
}

export function getProductionPeriodInfo(entry) {
  const isWeekly = entry?.tipoPeriodo === 'semanal';
  const dias = isWeekly ? Math.max(1, Number(entry?.diasPeriodo) || 7) : 1;
  return {
    tipoPeriodo: isWeekly ? 'semanal' : 'diaria',
    isWeekly,
    dias
  };
}

/**
 * Resumen de producción (diaria o semanal) y % de postura general y por galpón
 */
export function getDailyProductionSummaries(productions = [], settings, mortalities = []) {
  const totalAves = getTotalAves(settings, mortalities);
  const { huevosPorCarton } = getEquivalencias(settings);
  const byKey = new Map();

  for (const p of productions) {
    const fecha = p.fecha;
    if (!fecha) continue;
    const periodInfo = getProductionPeriodInfo(p);
    const key = periodInfo.isWeekly ? `${fecha}__semanal` : fecha;

    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        fecha,
        tipoPeriodo: periodInfo.tipoPeriodo,
        diasPeriodo: periodInfo.dias,
        periodoLabel: periodInfo.isWeekly ? (p.semanaLabel || getWeekBounds(fecha).label) : formatShortDateES(fecha),
        totalHuevos: 0,
        totalCartones: 0,
        porTipo: { Extra: 0, A: 0, B: 0, C: 0 },
        porGalpon: {}
      });
    }
    const day = byKey.get(key);
    const entryCartones = EGG_TYPES.reduce((acc, t) => {
      const raw = p?.totalCartonesPorTipo?.[t];
      const tc = raw != null && !Number.isNaN(Number(raw))
        ? Number(raw)
        : toCartones(p?.cajas?.[t], p?.cartones?.[t], settings);
      day.porTipo[t] += tc;
      return acc + tc;
    }, 0);
    const entryHuevos = Number(p.totalHuevos) || Math.round(entryCartones * huevosPorCarton);

    day.totalCartones += entryCartones;
    day.totalHuevos += entryHuevos;

    const gid = p.galponId || 'general';
    if (!day.porGalpon[gid]) {
      const galponCfg = (settings?.galpones || []).find((g) => g.id === gid);
      const activasCfg = galponCfg ? getGalponStats(galponCfg, mortalities).avesActivas : 0;
      day.porGalpon[gid] = {
        galponId: gid,
        galponNombre: p.galponNombre || galponCfg?.nombre || gid,
        aves: Number(p.avesAlRegistro) || activasCfg,
        huevos: 0,
        cartones: 0
      };
    }
    day.porGalpon[gid].huevos += entryHuevos;
    day.porGalpon[gid].cartones += entryCartones;
  }

  return Array.from(byKey.values())
    .map((d) => {
      const dias = d.diasPeriodo || 1;
      const galponList = Object.values(d.porGalpon).map((g) => ({
        ...g,
        postura: g.aves > 0 ? (g.huevos / (g.aves * dias)) * 100 : 0
      }));
      return {
        ...d,
        cartonesPorDia: d.totalCartones / dias,
        huevosPorDia: d.totalHuevos / dias,
        posturaGeneral: totalAves > 0 ? (d.totalHuevos / (totalAves * dias)) * 100 : 0,
        galpones: galponList
      };
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.diasPeriodo - a.diasPeriodo));
}

/**
 * Directorio de clientes con historial y saldo pendiente
 */
export function calculateClientBalances(clients = [], sales = []) {
  const map = new Map();
  const byName = new Map();

  for (const c of clients) {
    const entry = {
      ...c,
      totalComprado: 0,
      totalPagado: 0,
      saldoPendiente: 0,
      comprasCount: 0,
      pendientesCount: 0,
      ultimaCompra: null,
      ventas: []
    };
    map.set(c.id, entry);
    const norm = String(c.nombre || '').trim().toLowerCase();
    if (norm && !byName.has(norm)) {
      byName.set(norm, c.id);
    }
  }

  for (const s of sales) {
    const normName = String(s.clienteNombre || '').trim().toLowerCase();
    const key = (s.clienteId && map.has(s.clienteId))
      ? s.clienteId
      : (normName && byName.has(normName) ? byName.get(normName) : (s.clienteId || `nombre:${s.clienteNombre || 'Cliente General'}`));
    if (!map.has(key)) {
      map.set(key, {
        id: key,
        nombre: s.clienteNombre || 'Cliente General',
        telefono: '',
        notas: '',
        isAdHoc: true,
        totalComprado: 0,
        totalPagado: 0,
        saldoPendiente: 0,
        comprasCount: 0,
        pendientesCount: 0,
        ultimaCompra: null,
        ventas: []
      });
    }
    const entry = map.get(key);
    const monto = Number(s.totalVenta) || 0;
    entry.totalComprado += monto;
    entry.comprasCount += 1;
    if (s.estado === 'Pagado') {
      entry.totalPagado += monto;
    } else {
      entry.saldoPendiente += monto;
      entry.pendientesCount += 1;
    }
    if (!entry.ultimaCompra || s.fecha > entry.ultimaCompra) {
      entry.ultimaCompra = s.fecha;
    }
    entry.ventas.push(s);
  }

  const all = Array.from(map.values()).map((c) => ({
    ...c,
    ventas: [...c.ventas].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
  }));

  all.sort((a, b) => b.saldoPendiente - a.saldoPendiente || a.nombre.localeCompare(b.nombre));

  const deudores = all.filter((c) => c.saldoPendiente > 0);
  const totalPorCobrar = sales
    .filter((s) => s.estado !== 'Pagado')
    .reduce((sum, s) => sum + (Number(s.totalVenta) || 0), 0);
  const totalCobrado = sales
    .filter((s) => s.estado === 'Pagado')
    .reduce((sum, s) => sum + (Number(s.totalVenta) || 0), 0);

  return {
    clientesConSaldo: all,
    deudores,
    totalPorCobrar,
    totalCobrado
  };
}

// ---------------- FECHAS Y PERÍODOS ----------------

export function parseISODate(dateStr) {
  const [y, m, d] = (dateStr || new Date().toISOString().slice(0, 10)).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayISO() {
  return formatISODate(new Date());
}

const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export function formatShortDateES(dateStr) {
  if (!dateStr) return '';
  const d = parseISODate(dateStr);
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function getISOWeekNumber(date) {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return {
    year: tmp.getUTCFullYear(),
    week: Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7)
  };
}

export function getWeekBounds(dateStr) {
  const d = parseISODate(dateStr);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffToMonday);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const start = formatISODate(monday);
  const end = formatISODate(sunday);
  const iso = getISOWeekNumber(monday);
  return {
    key: `${iso.year}-W${String(iso.week).padStart(2, '0')}`,
    start,
    end,
    label: `Sem ${iso.week} (${formatShortDateES(start)} - ${formatShortDateES(end)})`
  };
}

export function getPeriodBounds(periodType, anchorDateStr) {
  if (periodType === 'todo') {
    return {
      key: 'todo',
      start: '0000-01-01',
      end: '9999-12-31',
      label: 'Todo el histórico acumulado'
    };
  }

  const d = parseISODate(anchorDateStr);
  const y = d.getFullYear();
  const m = d.getMonth();

  if (periodType === 'semana') {
    return getWeekBounds(anchorDateStr);
  }

  if (periodType === 'quincena') {
    const day = d.getDate();
    if (day <= 15) {
      const start = formatISODate(new Date(y, m, 1));
      const end = formatISODate(new Date(y, m, 15));
      return {
        key: `${y}-${m + 1}-Q1`,
        start,
        end,
        label: `1ra Quincena ${MONTHS_SHORT[m]} ${y} (01 - 15)`
      };
    } else {
      const lastDay = new Date(y, m + 1, 0).getDate();
      const start = formatISODate(new Date(y, m, 16));
      const end = formatISODate(new Date(y, m, lastDay));
      return {
        key: `${y}-${m + 1}-Q2`,
        start,
        end,
        label: `2da Quincena ${MONTHS_SHORT[m]} ${y} (16 - ${lastDay})`
      };
    }
  }

  // mes
  const lastDay = new Date(y, m + 1, 0).getDate();
  const start = formatISODate(new Date(y, m, 1));
  const end = formatISODate(new Date(y, m, lastDay));
  return {
    key: `${y}-${m + 1}`,
    start,
    end,
    label: `${MONTHS_SHORT[m]} ${y} (01 - ${lastDay})`
  };
}

export function shiftPeriodAnchor(periodType, anchorDateStr, delta) {
  if (periodType === 'todo') return anchorDateStr;
  const d = parseISODate(anchorDateStr);
  if (periodType === 'semana') {
    d.setDate(d.getDate() + delta * 7);
    return formatISODate(d);
  }
  if (periodType === 'quincena') {
    const isFirst = d.getDate() <= 15;
    if (delta > 0) {
      return isFirst
        ? formatISODate(new Date(d.getFullYear(), d.getMonth(), 16))
        : formatISODate(new Date(d.getFullYear(), d.getMonth() + 1, 1));
    } else {
      return isFirst
        ? formatISODate(new Date(d.getFullYear(), d.getMonth() - 1, 16))
        : formatISODate(new Date(d.getFullYear(), d.getMonth(), 1));
    }
  }
  // mes
  return formatISODate(new Date(d.getFullYear(), d.getMonth() + delta, 1));
}

function inRange(dateStr, start, end) {
  return Boolean(dateStr) && dateStr >= start && dateStr <= end;
}

/**
 * Trazabilidad semanal comparativa (Producción vs Alimento, Separadores, Mano de obra)
 */
export function calculateWeeklyTraceability(state) {
  const { settings, productions = [], expenses = [], sales = [], mortalities = [] } = state;
  const { huevosPorCarton, cartonesPorCaja } = getEquivalencias(settings);
  const totalAves = getTotalAves(settings, mortalities);

  const weeks = new Map();

  const ensureWeek = (dateStr) => {
    const bounds = getWeekBounds(dateStr);
    if (!weeks.has(bounds.key)) {
      weeks.set(bounds.key, {
        ...bounds,
        produccionCartones: 0,
        produccionHuevos: 0,
        valorProduccionEstimado: 0,
        diasConProduccion: new Set(),
        maxDiasSemanal: 0,
        sacosAlimento: 0,
        separadoresComprados: 0,
        costoAlimento: 0,
        costoSeparadores: 0,
        costoManoObra: 0,
        costoOtros: 0,
        totalInversion: 0,
        ingresosCobrados: 0,
        ventasDespachadas: 0
      });
    }
    return weeks.get(bounds.key);
  };

  // Siempre incluir semana actual
  ensureWeek(getTodayISO());

  for (const p of productions) {
    if (!p.fecha) continue;
    const w = ensureWeek(p.fecha);
    const periodInfo = getProductionPeriodInfo(p);
    if (periodInfo.isWeekly) {
      w.maxDiasSemanal = Math.max(w.maxDiasSemanal, periodInfo.dias);
    } else {
      w.diasConProduccion.add(p.fecha);
    }
    let cart = 0;
    for (const t of EGG_TYPES) {
      const raw = p?.totalCartonesPorTipo?.[t];
      const tc = raw != null && !Number.isNaN(Number(raw))
        ? Number(raw)
        : toCartones(p?.cajas?.[t], p?.cartones?.[t], settings);
      cart += tc;
      w.valorProduccionEstimado += tc * (Number(settings?.precios?.[t]?.carton) || 0);
    }
    w.produccionCartones += cart;
    w.produccionHuevos += Number(p.totalHuevos) || Math.round(cart * huevosPorCarton);
  }

  for (const e of expenses) {
    if (!e.fecha) continue;
    const w = ensureWeek(e.fecha);
    const total = Number(e.total) || 0;
    w.totalInversion += total;
    if (e.categoria === 'Alimento') {
      w.sacosAlimento += Number(e.cantidad) || 0;
      w.costoAlimento += total;
    } else if (e.categoria === 'Separadores') {
      w.separadoresComprados += Number(e.cantidad) || 0;
      w.costoSeparadores += total;
    } else if (e.categoria === 'Mano de obra') {
      w.costoManoObra += total;
    } else {
      w.costoOtros += total;
    }
  }

  for (const s of sales) {
    const fechaPago = s.estado === 'Pagado' ? (s.fechaCobro || s.fecha) : null;
    if (fechaPago) {
      ensureWeek(fechaPago).ingresosCobrados += Number(s.totalVenta) || 0;
    }
    if (s.fecha) {
      ensureWeek(s.fecha).ventasDespachadas += Number(s.totalVenta) || 0;
    }
  }

  return Array.from(weeks.values())
    .map((w) => {
      const produccionCajas = w.produccionCartones / cartonesPorCaja;
      const dias = w.maxDiasSemanal > 0
        ? Math.min(7, Math.max(w.diasConProduccion.size, w.maxDiasSemanal))
        : w.diasConProduccion.size;
      const posturaPromedio = totalAves > 0 && dias > 0
        ? (w.produccionHuevos / (totalAves * dias)) * 100
        : 0;
      return {
        ...w,
        diasConProduccion: dias,
        tieneSemanal: w.maxDiasSemanal > 0,
        produccionCajas: Math.round(produccionCajas * 100) / 100,
        produccionTexto: formatCajasYCartones(w.produccionCartones, settings, true),
        posturaPromedio,
        costoAlimentoPorCaja: produccionCajas > 0 ? w.costoAlimento / produccionCajas : 0,
        costoAlimentoPorCarton: w.produccionCartones > 0 ? w.costoAlimento / w.produccionCartones : 0,
        costoTotalSemanaPorCarton: w.produccionCartones > 0 ? w.totalInversion / w.produccionCartones : 0,
        separadoresConsumidos: Math.round(w.produccionCartones * 100) / 100,
        sacosPorCaja: produccionCajas > 0 ? w.sacosAlimento / produccionCajas : 0,
        pctAlimentoSobreValor: w.valorProduccionEstimado > 0
          ? (w.costoAlimento / w.valorProduccionEstimado) * 100
          : 0
      };
    })
    .sort((a, b) => b.start.localeCompare(a.start));
}

/**
 * Flujo de Caja y Rentabilidad (Semanal / Quincenal / Mensual)
 */
export function calculateCashFlow(state, periodType = 'mes', anchorDateStr = getTodayISO()) {
  const { sales = [], expenses = [], clients = [] } = state;
  const period = getPeriodBounds(periodType, anchorDateStr);
  const matchesPeriod = (dateStr) => (
    periodType === 'todo' ? true : inRange(dateStr, period.start, period.end)
  );

  const ventasCobradasPeriodo = sales.filter(
    (s) => s.estado === 'Pagado' && matchesPeriod(s.fechaCobro || s.fecha)
  );
  const totalCobrado = ventasCobradasPeriodo.reduce((sum, s) => sum + (Number(s.totalVenta) || 0), 0);
  const totalCobradoHistorico = sales
    .filter((s) => s.estado === 'Pagado')
    .reduce((sum, s) => sum + (Number(s.totalVenta) || 0), 0);

  const ventasPendientesPeriodo = sales.filter(
    (s) => s.estado !== 'Pagado' && matchesPeriod(s.fecha)
  );
  const porCobrarPeriodo = ventasPendientesPeriodo.reduce((sum, s) => sum + (Number(s.totalVenta) || 0), 0);

  // Deuda total activa (lo que me deben hoy)
  const { deudores, totalPorCobrar } = calculateClientBalances(clients, sales);

  const gastosPeriodo = expenses.filter((e) => matchesPeriod(e.fecha));
  const inversionPorCategoria = {
    Alimento: 0,
    Separadores: 0,
    'Mano de obra': 0,
    Otros: 0
  };
  let totalInvertido = 0;

  for (const g of gastosPeriodo) {
    const monto = Number(g.total) || 0;
    totalInvertido += monto;
    if (Object.prototype.hasOwnProperty.call(inversionPorCategoria, g.categoria)) {
      inversionPorCategoria[g.categoria] += monto;
    } else {
      inversionPorCategoria.Otros += monto;
    }
  }

  const inversionHistoricaPorCategoria = {
    Alimento: 0,
    Separadores: 0,
    'Mano de obra': 0,
    Otros: 0
  };
  let totalInvertidoHistorico = 0;
  for (const g of expenses) {
    const monto = Number(g.total) || 0;
    totalInvertidoHistorico += monto;
    if (Object.prototype.hasOwnProperty.call(inversionHistoricaPorCategoria, g.categoria)) {
      inversionHistoricaPorCategoria[g.categoria] += monto;
    } else {
      inversionHistoricaPorCategoria.Otros += monto;
    }
  }

  const utilidadNetaReal = totalCobrado - totalInvertido;
  const margenNeto = totalCobrado > 0 ? (utilidadNetaReal / totalCobrado) * 100 : 0;

  // Tabla detallada cronológica
  const movimientos = [
    ...ventasCobradasPeriodo.map((s) => ({
      id: s.id,
      fecha: s.fechaCobro || s.fecha,
      tipo: 'Ingreso',
      categoria: 'Cobro Venta',
      detalle: `${s.clienteNombre || 'Cliente'} · ${s.cantidad} ${s.unidad}(s) Tipo ${s.tipoHuevo}${s.fecha !== (s.fechaCobro || s.fecha) ? ` (venta ${formatShortDateES(s.fecha)})` : ''}`,
      monto: Number(s.totalVenta) || 0
    })),
    ...gastosPeriodo.map((g) => ({
      id: g.id,
      fecha: g.fecha,
      tipo: 'Egreso',
      categoria: g.categoria,
      detalle: g.descripcion || `${g.categoria}${g.cantidad ? ` (${g.cantidad} u.)` : ''}`,
      monto: -(Number(g.total) || 0)
    }))
  ].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

  return {
    period,
    totalCobrado,
    totalCobradoHistorico,
    ventasCobradasCount: ventasCobradasPeriodo.length,
    totalPorCobrarGlobal: totalPorCobrar,
    porCobrarPeriodo,
    deudores,
    inversionPorCategoria,
    totalInvertido,
    inversionHistoricaPorCategoria,
    totalInvertidoHistorico,
    utilidadNetaReal,
    margenNeto,
    movimientos
  };
}

/**
 * Estructura de Costos, Depreciación, Amortización y Punto de Equilibrio
 */
export function calculateBreakEven(state) {
  const { settings, productions = [], sales = [], expenses = [] } = state;
  const { cartonesPorCaja } = getEquivalencias(settings);
  const ec = settings.estructuraCostos || {};
  const supplyInv = calculateSupplyInventory(state);

  const sacosPorSemana = Number(ec.sacosPorSemana) || 0;
  const precioSacoConfig = Number(ec.precioSaco) || 0;
  const costoSeparadorConfig = Number(ec.costoSeparadorPorCarton) || 0;
  const precioSaco = supplyInv.alimento.usaPromedioReal ? supplyInv.alimento.costoPromedio : precioSacoConfig;
  const costoSeparadorPorCarton = supplyInv.separadores.usaPromedioReal
    ? supplyInv.separadores.costoPromedio
    : costoSeparadorConfig;
  const manoObraConfig = Number(ec.manoObraMensual) || 0;
  const manoObraModo = ec.manoObraModo === 'fijo' ? 'fijo' : 'auto';
  const gastosOperativosMensuales = Number(ec.gastosOperativosMensuales) || 0;

  const cutoffDate = parseISODate(getTodayISO());
  cutoffDate.setDate(cutoffDate.getDate() - 30);
  const cutoff30ISO = formatISODate(cutoffDate);

  let manoObra30d = 0;
  let manoObraCount30d = 0;
  let manoObraDiasCubiertos = 0;
  let manoObraTotalHistorico = 0;
  let otros30d = 0;
  let otrosCount30d = 0;
  for (const exp of expenses) {
    const m = Number(exp?.total) || 0;
    if (exp?.categoria === 'Mano de obra') {
      manoObraTotalHistorico += m;
      if (!exp.fecha || exp.fecha >= cutoff30ISO) {
        manoObra30d += m;
        manoObraCount30d += 1;
        const diasCob = Number(exp?.diasCobertura) || (m < 100 ? 7 : 30);
        manoObraDiasCubiertos += diasCob;
      }
    } else if (exp?.categoria !== 'Alimento' && exp?.categoria !== 'Separadores') {
      if (!exp.fecha || exp.fecha >= cutoff30ISO) {
        otros30d += m;
        otrosCount30d += 1;
      }
    }
  }
  const usaManoObraReal = manoObraModo !== 'fijo' && manoObra30d > 0;
  const manoObraDiariaReal = manoObraDiasCubiertos > 0 ? manoObra30d / manoObraDiasCubiertos : 0;
  const manoObraMensual = usaManoObraReal ? (manoObraDiariaReal * 30) : manoObraConfig;
  const otrosRealesMensuales = manoObraModo !== 'fijo' ? otros30d : 0;

  const valorInfra = Number(ec.valorInfraestructura) || 0;
  const vidaUtilInfraMeses = Math.max(1, Number(ec.vidaUtilInfraMeses) || 60);
  const depreciacionMensual = valorInfra / vidaUtilInfraMeses;
  const depreciacionDiaria = depreciacionMensual / 30;

  const costoLoteAves = Number(ec.costoLoteAves) || 0;
  const valorRescateLote = Number(ec.valorRescateLote) || 0;
  const cicloLoteMeses = Math.max(1, Number(ec.cicloLoteMeses) || 16);
  const amortizacionLoteMensual = Math.max(0, costoLoteAves - valorRescateLote) / cicloLoteMeses;
  const amortizacionLoteDiaria = amortizacionLoteMensual / 30;

  const alimentoDiario = (sacosPorSemana * precioSaco) / 7;
  const alimentoMensual = alimentoDiario * 30;

  const fijosOperativosMensuales = manoObraMensual + gastosOperativosMensuales + otrosRealesMensuales;
  const fijosOperativosDiarios = fijosOperativosMensuales / 30;

  const totalCostosFijosYAlimentoDiario =
    fijosOperativosDiarios + alimentoDiario + depreciacionDiaria + amortizacionLoteDiaria;
  const totalCostosCajaDiario = fijosOperativosDiarios + alimentoDiario;

  // Calcular precio promedio ponderado por cartón según producción o ventas reales (fallback: promedio de precios configurados)
  const mixCounts = { Extra: 0, A: 0, B: 0, C: 0 };
  let totalMix = 0;
  for (const s of sales) {
    if (mixCounts[s.tipoHuevo] !== undefined) {
      const c = Number(s.totalCartones) || 0;
      mixCounts[s.tipoHuevo] += c;
      totalMix += c;
    }
  }
  let mixSource = 'ventas reales';
  if (totalMix === 0) {
    for (const p of productions) {
      for (const t of EGG_TYPES) {
        const c = Number(p?.totalCartonesPorTipo?.[t]) || 0;
        mixCounts[t] += c;
        totalMix += c;
      }
    }
    mixSource = totalMix > 0 ? 'producción real' : 'promedio configurado';
  }

  let precioPromedioCarton = 0;
  if (totalMix > 0) {
    for (const t of EGG_TYPES) {
      const weight = mixCounts[t] / totalMix;
      precioPromedioCarton += weight * (Number(settings?.precios?.[t]?.carton) || 0);
    }
  } else {
    const sumPrices = EGG_TYPES.reduce((sum, t) => sum + (Number(settings?.precios?.[t]?.carton) || 0), 0);
    precioPromedioCarton = sumPrices / EGG_TYPES.length;
  }

  const margenContribucionCarton = precioPromedioCarton - costoSeparadorPorCarton;

  const peCartonesDia = margenContribucionCarton > 0
    ? totalCostosFijosYAlimentoDiario / margenContribucionCarton
    : 0;
  const peCajasDia = peCartonesDia / cartonesPorCaja;

  const peOperativoCartonesDia = margenContribucionCarton > 0
    ? totalCostosCajaDiario / margenContribucionCarton
    : 0;
  const peOperativoCajasDia = peOperativoCartonesDia / cartonesPorCaja;

  // Producción diaria real promedio (ponderada por días cubiertos: 1d diaria, 7d semanal)
  const dailySummaries = getDailyProductionSummaries(productions, settings);
  let totalCartRecent = 0;
  let diasAnalizados = 0;
  for (const d of dailySummaries) {
    totalCartRecent += d.totalCartones;
    diasAnalizados += d.diasPeriodo || 1;
    if (diasAnalizados >= 30) break;
  }
  const promedioRealCartonesDia = diasAnalizados > 0 ? totalCartRecent / diasAnalizados : 0;
  const promedioRealCajasDia = promedioRealCartonesDia / cartonesPorCaja;

  const todayISO = getTodayISO();
  const todayDaily = dailySummaries.find((d) => d.fecha === todayISO && d.tipoPeriodo !== 'semanal');
  const todayAny = dailySummaries.find((d) => d.fecha === todayISO);
  const hoyCartones = todayDaily
    ? todayDaily.totalCartones
    : (todayAny ? todayAny.cartonesPorDia : 0);

  const refCartonesDia = ((Number(settings?.referenciaSemanal?.cajasHuevoSemana) || 0) * cartonesPorCaja) / 7;
  const baseCartonesDiaCosto = promedioRealCartonesDia > 0 ? promedioRealCartonesDia : refCartonesDia;
  const baseCostoSource = promedioRealCartonesDia > 0 ? 'producción real' : 'referencia semanal';
  const costoOperativoPorCarton = baseCartonesDiaCosto > 0
    ? (totalCostosCajaDiario / baseCartonesDiaCosto) + costoSeparadorPorCarton
    : 0;
  const costoTotalContablePorCarton = baseCartonesDiaCosto > 0
    ? (totalCostosFijosYAlimentoDiario / baseCartonesDiaCosto) + costoSeparadorPorCarton
    : 0;

  const margenesPorTipo = EGG_TYPES.map((t) => {
    const precioCarton = Number(settings?.precios?.[t]?.carton) || 0;
    const diferencia = precioCarton - costoTotalContablePorCarton;
    const margenPct = precioCarton > 0 ? (diferencia / precioCarton) * 100 : 0;
    let estado = 'ok';
    if (costoTotalContablePorCarton > 0 && precioCarton > 0) {
      if (diferencia < 0) estado = 'perdida';
      else if (margenPct < 10) estado = 'bajo';
    }
    return {
      tipo: t,
      precioCarton,
      costoCarton: costoTotalContablePorCarton,
      diferencia,
      margenPct,
      estado
    };
  });
  const alertasMargen = margenesPorTipo.filter((m) => m.estado !== 'ok');

  return {
    alimentoDiario,
    alimentoMensual,
    fijosOperativosDiarios,
    fijosOperativosMensuales,
    manoObraMensual,
    manoObraConfig,
    manoObraModo,
    manoObra30d,
    manoObraCount30d,
    manoObraDiasCubiertos,
    manoObraTotalHistorico,
    otros30d,
    otrosCount30d,
    otrosRealesMensuales,
    usaManoObraReal,
    manoObraDiaria: manoObraMensual / 30,
    depreciacionDiaria,
    depreciacionMensual,
    amortizacionLoteDiaria,
    amortizacionLoteMensual,
    costoSeparadorPorCarton,
    precioSacoEfectivo: precioSaco,
    usaPromedioRealAlimento: supplyInv.alimento.usaPromedioReal,
    alimentoComprasCount: supplyInv.alimento.comprasCount,
    usaPromedioRealSeparador: supplyInv.separadores.usaPromedioReal,
    separadorComprasCount: supplyInv.separadores.comprasCount,
    totalCostosFijosYAlimentoDiario,
    totalCostosCajaDiario,
    totalMensualCompleto: (totalCostosFijosYAlimentoDiario * 30),
    precioPromedioCarton,
    mixSource,
    margenContribucionCarton,
    baseCostoSource,
    baseCartonesDiaCosto,
    costoOperativoPorCarton,
    costoTotalContablePorCarton,
    precioSugeridoEquilibrio: costoTotalContablePorCarton,
    precioSugeridoEquilibrioCaja: costoTotalContablePorCarton * cartonesPorCaja,
    precioSugeridoMargen20: costoTotalContablePorCarton * 1.20,
    precioSugeridoMargen20Caja: costoTotalContablePorCarton * 1.20 * cartonesPorCaja,
    precioSugeridoMargen30: costoTotalContablePorCarton * 1.30,
    precioSugeridoMargen30Caja: costoTotalContablePorCarton * 1.30 * cartonesPorCaja,
    peCartonesDia,
    peCajasDia,
    peCartonesSemana: peCartonesDia * 7,
    peCajasSemana: peCajasDia * 7,
    peOperativoCartonesDia,
    peOperativoCajasDia,
    promedioRealCartonesDia,
    promedioRealCajasDia,
    hoyCartones,
    diasAnalizados,
    diferenciaVsEquilibrio: promedioRealCartonesDia - peCartonesDia,
    margenesPorTipo,
    alertasMargen
  };
}

/**
 * Estadísticas visuales de ventas por tipo de huevo, precios y clientes
 */
export function calculateSalesStatistics(state, periodFilter = 'all') {
  const { settings, sales = [], expenses = [], productions = [] } = state;
  const { huevosPorCarton, cartonesPorCaja } = getEquivalencias(settings);
  const todayISO = getTodayISO();

  let start = '';
  let end = '9999-12-31';
  let periodLabel = 'Todo el historial';

  if (periodFilter === 'semana') {
    const b = getWeekBounds(todayISO);
    start = b.start;
    end = b.end;
    periodLabel = b.label;
  } else if (periodFilter === 'mes') {
    const b = getPeriodBounds('mes', todayISO);
    start = b.start;
    end = b.end;
    periodLabel = b.label;
  } else if (periodFilter === '30d') {
    const d = parseISODate(todayISO);
    d.setDate(d.getDate() - 30);
    start = formatISODate(d);
    end = todayISO;
    periodLabel = `Últimos 30 días (${formatShortDateES(start)} - ${formatShortDateES(end)})`;
  }

  const inFilter = (dateStr) => {
    if (periodFilter === 'all') return true;
    return Boolean(dateStr) && dateStr >= start && dateStr <= end;
  };

  const filteredSales = sales.filter((s) => inFilter(s.fecha));
  const filteredExpenses = expenses.filter((e) => inFilter(e.fecha));
  const filteredProductions = productions.filter((p) => inFilter(p.fecha));

  const eggMap = {};
  for (const t of EGG_TYPES) {
    eggMap[t] = {
      tipo: t,
      cartones: 0,
      huevos: 0,
      ingresosUSD: 0,
      ventasCount: 0,
      pctCartones: 0,
      pctIngresos: 0,
      precioPromedioCarton: 0
    };
  }

  const priceMap = new Map();
  const clientMap = new Map();

  let totalCartonesVendidos = 0;
  let totalVendidoUSD = 0;
  let totalCobradoUSD = 0;
  let totalPendienteUSD = 0;

  for (const s of filteredSales) {
    const cartones = Number(s.totalCartones) || (
      s.unidad === 'caja'
        ? (Number(s.cantidad) || 0) * cartonesPorCaja
        : (Number(s.cantidad) || 0)
    );
    const monto = Number(s.totalVenta) || 0;
    const precioPorCarton = cartones > 0
      ? Math.round((monto / cartones) * 100) / 100
      : (Number(s.precioUnitario) || 0);

    totalCartonesVendidos += cartones;
    totalVendidoUSD += monto;
    if (s.estado === 'Pagado') {
      totalCobradoUSD += monto;
    } else {
      totalPendienteUSD += monto;
    }

    if (eggMap[s.tipoHuevo]) {
      eggMap[s.tipoHuevo].cartones += cartones;
      eggMap[s.tipoHuevo].huevos += Math.round(cartones * huevosPorCarton);
      eggMap[s.tipoHuevo].ingresosUSD += monto;
      eggMap[s.tipoHuevo].ventasCount += 1;
    }

    const priceKey = `${s.tipoHuevo || 'Huevo'}|${precioPorCarton.toFixed(2)}`;
    if (!priceMap.has(priceKey)) {
      priceMap.set(priceKey, {
        key: priceKey,
        tipoHuevo: s.tipoHuevo || 'Huevo',
        precioPorCarton,
        cartones: 0,
        ventasCount: 0,
        ingresosUSD: 0
      });
    }
    const pEntry = priceMap.get(priceKey);
    pEntry.cartones += cartones;
    pEntry.ventasCount += 1;
    pEntry.ingresosUSD += monto;

    const cKey = s.clienteId || `nombre:${s.clienteNombre || 'Venta Mostrador'}`;
    if (!clientMap.has(cKey)) {
      clientMap.set(cKey, {
        id: cKey,
        nombre: s.clienteNombre || 'Venta Mostrador / Contado',
        ventasCount: 0,
        cartones: 0,
        totalUSD: 0,
        pagadoUSD: 0,
        pendienteUSD: 0
      });
    }
    const cEntry = clientMap.get(cKey);
    cEntry.ventasCount += 1;
    cEntry.cartones += cartones;
    cEntry.totalUSD += monto;
    if (s.estado === 'Pagado') {
      cEntry.pagadoUSD += monto;
    } else {
      cEntry.pendienteUSD += monto;
    }
  }

  const byEggType = EGG_TYPES.map((t) => {
    const e = eggMap[t];
    return {
      ...e,
      cartones: Math.round(e.cartones * 100) / 100,
      pctCartones: totalCartonesVendidos > 0 ? (e.cartones / totalCartonesVendidos) * 100 : 0,
      pctIngresos: totalVendidoUSD > 0 ? (e.ingresosUSD / totalVendidoUSD) * 100 : 0,
      precioPromedioCarton: e.cartones > 0 ? e.ingresosUSD / e.cartones : 0
    };
  });

  const topEggType = [...byEggType].sort((a, b) => b.cartones - a.cartones)[0] || null;

  const priceDistribution = Array.from(priceMap.values())
    .map((p) => ({
      ...p,
      cartones: Math.round(p.cartones * 100) / 100,
      pctCartones: totalCartonesVendidos > 0 ? (p.cartones / totalCartonesVendidos) * 100 : 0
    }))
    .sort((a, b) => b.cartones - a.cartones || b.ventasCount - a.ventasCount);

  const topPricePoint = priceDistribution[0] || null;

  const byClient = Array.from(clientMap.values())
    .map((c) => ({
      ...c,
      cartones: Math.round(c.cartones * 100) / 100,
      pctTotal: totalVendidoUSD > 0 ? (c.totalUSD / totalVendidoUSD) * 100 : 0
    }))
    .sort((a, b) => b.totalUSD - a.totalUSD || b.cartones - a.cartones);

  const topClient = byClient[0] || null;

  const expensesSummary = {
    total: 0,
    Alimento: 0,
    Separadores: 0,
    'Mano de obra': 0,
    Otros: 0
  };
  for (const exp of filteredExpenses) {
    const m = Number(exp.total) || 0;
    expensesSummary.total += m;
    if (Object.prototype.hasOwnProperty.call(expensesSummary, exp.categoria)) {
      expensesSummary[exp.categoria] += m;
    } else {
      expensesSummary.Otros += m;
    }
  }

  let totalCartonesProducidos = 0;
  for (const p of filteredProductions) {
    for (const t of EGG_TYPES) {
      const c = Number(p?.totalCartonesPorTipo?.[t]);
      totalCartonesProducidos += !Number.isNaN(c)
        ? c
        : toCartones(p?.cajas?.[t] || 0, p?.cartones?.[t] || 0, settings);
    }
  }

  return {
    periodFilter,
    periodLabel,
    totalVentasCount: filteredSales.length,
    totalCartonesVendidos: Math.round(totalCartonesVendidos * 100) / 100,
    totalHuevosVendidos: Math.round(totalCartonesVendidos * huevosPorCarton),
    totalCartonesProducidos: Math.round(totalCartonesProducidos * 100) / 100,
    totalVendidoUSD,
    totalCobradoUSD,
    totalPendienteUSD,
    ticketPromedioUSD: filteredSales.length > 0 ? totalVendidoUSD / filteredSales.length : 0,
    precioPromedioCarton: totalCartonesVendidos > 0 ? totalVendidoUSD / totalCartonesVendidos : 0,
    byEggType,
    topEggType: topEggType && topEggType.cartones > 0 ? topEggType : null,
    priceDistribution,
    topPricePoint,
    byClient,
    topClient,
    expensesSummary,
    weeklyComparison: calculateWeeklyTraceability(state).slice(0, 8).reverse()
  };
}
