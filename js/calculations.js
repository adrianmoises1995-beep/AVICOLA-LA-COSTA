import { EGG_TYPES, normalizeClientName, getSalePaymentSummary, getSaleItems, formatSaleItemsSummary } from './store.js';
export { getSalePaymentSummary, getSaleItems, formatSaleItemsSummary };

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
      const rawVal = p?.totalCartonesPorTipo?.[tipo];
      const hasRaw = rawVal !== undefined && rawVal !== null && rawVal !== '';
      const c = hasRaw ? Number(rawVal) : NaN;
      if (!Number.isNaN(c)) {
        producido += c;
      } else {
        producido += toCartones(p?.cajas?.[tipo] || 0, p?.cartones?.[tipo] || 0, settings);
      }
    }

    let vendido = 0;
    for (const s of sales) {
      for (const it of getSaleItems(s, cartonesPorCaja, huevosPorCarton)) {
        if (it.tipoHuevo === tipo) {
          vendido += Number(it.totalCartones) || 0;
        }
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
    const norm = normalizeClientName(c.nombre);
    if (norm && !byName.has(norm)) {
      byName.set(norm, c.id);
    }
  }

  let totalPorCobrar = 0;
  let totalCobrado = 0;

  for (const s of sales) {
    const normName = normalizeClientName(s.clienteNombre);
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
    const pay = getSalePaymentSummary(s);
    entry.totalComprado += pay.totalUsd;
    entry.totalPagado += pay.pagadoUsd;
    entry.comprasCount += 1;
    totalCobrado += pay.pagadoUsd;
    if (!pay.isPaid) {
      entry.saldoPendiente += pay.saldoUsd;
      entry.pendientesCount += 1;
      totalPorCobrar += pay.saldoUsd;
    }
    if (!entry.ultimaCompra || s.fecha > entry.ultimaCompra) {
      entry.ultimaCompra = s.fecha;
    }
    entry.ventas.push(s);
  }

  const all = Array.from(map.values()).map((c) => {
    const ventasSorted = [...c.ventas].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    const ventasPendientes = c.ventas
      .filter((s) => !getSalePaymentSummary(s).isPaid)
      .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    return {
      ...c,
      totalComprado: Math.round(c.totalComprado * 100) / 100,
      totalPagado: Math.round(c.totalPagado * 100) / 100,
      saldoPendiente: Math.round(c.saldoPendiente * 100) / 100,
      ventas: ventasSorted,
      ventasPendientes
    };
  });

  all.sort((a, b) => b.saldoPendiente - a.saldoPendiente || a.nombre.localeCompare(b.nombre));

  const deudores = all.filter((c) => c.saldoPendiente > 0.009);

  return {
    clientesConSaldo: all,
    deudores,
    totalPorCobrar: Math.round(totalPorCobrar * 100) / 100,
    totalCobrado: Math.round(totalCobrado * 100) / 100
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
    const payEntries = getSalePaymentEntries(s, state);
    for (const p of payEntries) {
      if (p.fecha) {
        ensureWeek(p.fecha).ingresosCobrados += p.montoUsd;
      }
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

  const cobrosPeriodo = [];
  let totalCobrado = 0;
  let totalCobradoBs = 0;
  let totalCobradoHistorico = 0;
  let totalCobradoBsHistorico = 0;
  let porCobrarPeriodo = 0;

  for (const s of sales) {
    const pay = getSalePaymentSummary(s);
    const info = getSaleRateInfo(s, state);
    const entries = getSalePaymentEntries(s, state);
    for (const entry of entries) {
      totalCobradoHistorico += entry.montoUsd;
      totalCobradoBsHistorico += entry.montoBs;
      if (matchesPeriod(entry.fecha)) {
        totalCobrado += entry.montoUsd;
        totalCobradoBs += entry.montoBs;
        cobrosPeriodo.push({ sale: s, info, entry });
      }
    }
    if (!pay.isPaid && matchesPeriod(s.fecha)) {
      porCobrarPeriodo += pay.saldoUsd;
    }
  }
  totalCobrado = Math.round(totalCobrado * 100) / 100;
  totalCobradoBs = Math.round(totalCobradoBs * 100) / 100;
  totalCobradoHistorico = Math.round(totalCobradoHistorico * 100) / 100;
  totalCobradoBsHistorico = Math.round(totalCobradoBsHistorico * 100) / 100;
  porCobrarPeriodo = Math.round(porCobrarPeriodo * 100) / 100;

  // Deuda total activa (lo que me deben hoy)
  const { deudores, totalPorCobrar } = calculateClientBalances(clients, sales);

  const gastosPagados = expenses.filter((e) => e.estadoPago !== 'Pendiente');
  const cuentasPorPagar = expenses
    .filter((e) => e.estadoPago === 'Pendiente')
    .sort((a, b) => String(a.fechaVencimiento || a.fecha || '').localeCompare(String(b.fechaVencimiento || b.fecha || '')));
  const totalPorPagar = Math.round(
    cuentasPorPagar.reduce((sum, e) => sum + (Number(e.total) || 0), 0) * 100
  ) / 100;

  const gastosPeriodo = gastosPagados.filter((e) => matchesPeriod(e.fechaPago || e.fecha));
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
  for (const g of gastosPagados) {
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

  const totalInvertidoBs = gastosPeriodo.reduce((sum, g) => sum + (Number(g.totalBsPagado) > 0 ? Number(g.totalBsPagado) : getExpenseRateInfo(g, state).totalBs), 0);

  // Tabla detallada cronológica con tasas históricas
  const movimientos = [
    ...cobrosPeriodo.map(({ sale: s, info, entry }) => {
      const refBsVenta = info.tasaVenta > 0 ? Math.round(entry.montoUsd * info.tasaVenta * 100) / 100 : entry.montoBs;
      return {
        id: entry.id || s.id,
        fecha: entry.fecha || s.fecha,
        fechaVenta: s.fecha,
        tipo: 'Ingreso',
        categoria: entry.isPartial ? 'Abono Venta' : 'Cobro Venta',
        detalle: `${s.clienteNombre || 'Cliente'} · ${formatSaleItemsSummary(s)}${entry.isPartial ? ' (Abono)' : ''}${s.fecha !== (entry.fecha || s.fecha) ? ` (venta ${formatShortDateES(s.fecha)})` : ''}`,
        monto: entry.montoUsd,
        tasa: entry.tasaBCV,
        tasaVenta: info.tasaVenta,
        totalBs: entry.montoBs,
        totalBsVenta: refBsVenta,
        diffBs: Math.round((entry.montoBs - refBsVenta) * 100) / 100,
        exactRate: entry.exactRate,
        metodoPago: entry.metodoPago || '',
        referenciaPago: entry.referenciaPago || '',
        comprobantePago: entry.comprobantePago || ''
      };
    }),
    ...gastosPeriodo.map((g) => {
      const info = getExpenseRateInfo(g, state);
      const effBs = Number(g.totalBsPagado) > 0 ? Number(g.totalBsPagado) : info.totalBs;
      const effRate = Number(g.tasaPago) > 0 ? Number(g.tasaPago) : info.tasa;
      return {
        id: g.id,
        fecha: g.fechaPago || g.fecha,
        tipo: 'Egreso',
        categoria: g.categoria,
        detalle: g.descripcion || `${g.categoria}${g.cantidad ? ` (${g.cantidad} u.)` : ''}`,
        monto: -(Number(g.total) || 0),
        tasa: effRate,
        tasaVenta: info.tasa,
        totalBs: -effBs,
        totalBsVenta: -info.totalBs,
        diffBs: 0,
        exactRate: info.exact,
        metodoPago: g.metodoPago || '',
        referenciaPago: g.referenciaPago || '',
        comprobantePago: ''
      };
    })
  ].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

  return {
    period,
    totalCobrado,
    totalCobradoBs,
    totalCobradoHistorico,
    totalCobradoBsHistorico,
    ventasCobradasCount: cobrosPeriodo.length,
    totalPorCobrarGlobal: totalPorCobrar,
    porCobrarPeriodo,
    deudores,
    cuentasPorPagar,
    totalPorPagar,
    inversionPorCategoria,
    totalInvertido,
    totalInvertidoBs,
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
    for (const it of getSaleItems(s)) {
      if (mixCounts[it.tipoHuevo] !== undefined) {
        const c = Number(it.totalCartones) || 0;
        mixCounts[it.tipoHuevo] += c;
        totalMix += c;
      }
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
    const pay = getSalePaymentSummary(s);
    const precioPorCarton = cartones > 0
      ? Math.round((monto / cartones) * 100) / 100
      : (Number(s.precioUnitario) || 0);

    totalCartonesVendidos += cartones;
    totalVendidoUSD += monto;
    totalCobradoUSD += pay.pagadoUsd;
    totalPendienteUSD += pay.saldoUsd;

    const saleLineItems = getSaleItems(s, cartonesPorCaja, huevosPorCarton);
    for (const it of saleLineItems) {
      const itCart = Number(it.totalCartones) || 0;
      const itMonto = Number(it.subtotal) || 0;
      const itPrecioCarton = itCart > 0
        ? Math.round((itMonto / itCart) * 100) / 100
        : (Number(it.precioUnitario) || 0);

      if (eggMap[it.tipoHuevo]) {
        eggMap[it.tipoHuevo].cartones += itCart;
        eggMap[it.tipoHuevo].huevos += Math.round(itCart * huevosPorCarton);
        eggMap[it.tipoHuevo].ingresosUSD += itMonto;
        eggMap[it.tipoHuevo].ventasCount += 1;
      }

      const priceKey = `${it.tipoHuevo || 'Huevo'}|${itPrecioCarton.toFixed(2)}`;
      if (!priceMap.has(priceKey)) {
        priceMap.set(priceKey, {
          key: priceKey,
          tipoHuevo: it.tipoHuevo || 'Huevo',
          precioPorCarton: itPrecioCarton,
          cartones: 0,
          ventasCount: 0,
          ingresosUSD: 0
        });
      }
      const pEntry = priceMap.get(priceKey);
      pEntry.cartones += itCart;
      pEntry.ventasCount += 1;
      pEntry.ingresosUSD += itMonto;
    }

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
    cEntry.pagadoUSD += pay.pagadoUsd;
    cEntry.pendienteUSD += pay.saldoUsd;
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

// ---------------- HISTORIAL DE TASAS Y REPORTES POR LÍNEAS ----------------

export function resolveHistoricalRate(dateStr, rateHistory = [], fallbackRate = 0) {
  const fb = Math.round((Number(fallbackRate) || 0) * 100) / 100;
  const list = Array.isArray(rateHistory) ? rateHistory : [];
  if (!dateStr || list.length === 0) {
    return { tasa: fb, exact: false, source: 'actual' };
  }
  const exactMatches = list
    .filter((r) => r.fecha === dateStr && Number(r.tasa) > 0)
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  if (exactMatches.length > 0) {
    return {
      tasa: Math.round(Number(exactMatches[0].tasa) * 100) / 100,
      exact: true,
      source: exactMatches[0].source || 'historial'
    };
  }
  const prior = list
    .filter((r) => r.fecha && r.fecha < dateStr && Number(r.tasa) > 0)
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  if (prior.length > 0) {
    return {
      tasa: Math.round(Number(prior[0].tasa) * 100) / 100,
      exact: false,
      source: `prev:${prior[0].fecha}`
    };
  }
  return { tasa: fb, exact: false, source: 'actual' };
}

export function getSaleRateInfo(sale, state) {
  const fallback = Number(state?.settings?.tasaBCV) || 0;
  const rateHistory = state?.rateHistory || [];
  const totalUsd = Math.round((Number(sale?.totalVenta) || 0) * 100) / 100;

  const savedSaleRate = Number(sale?.tasaVenta) || Number(sale?.tasaBCV) || 0;
  let tasaVenta = savedSaleRate;
  let exactVenta = savedSaleRate > 0;
  if (!exactVenta) {
    const resolved = resolveHistoricalRate(sale?.fecha, rateHistory, fallback);
    tasaVenta = resolved.tasa;
    exactVenta = resolved.exact;
  }
  const totalBsVenta = Number(sale?.totalBs) > 0 && savedSaleRate > 0
    ? Math.round(Number(sale.totalBs) * 100) / 100
    : (tasaVenta > 0 ? Math.round(totalUsd * tasaVenta * 100) / 100 : 0);

  const pay = getSalePaymentSummary(sale);
  const isPaid = pay.isPaid;
  const savedCobroRate = Number(sale?.tasaCobro) || 0;
  let tasaCobro = 0;
  let exactCobro = false;
  let totalBsCobro = 0;

  if (pay.abonos.length > 0) {
    totalBsCobro = pay.totalBsPagado;
    tasaCobro = pay.pagadoUsd > 0 ? Math.round((totalBsCobro / pay.pagadoUsd) * 100) / 100 : 0;
    exactCobro = pay.abonos.every((a) => (Number(a.tasaBCV) || 0) > 0);
  } else if (isPaid) {
    if (savedCobroRate > 0) {
      tasaCobro = Math.round(savedCobroRate * 100) / 100;
      exactCobro = true;
    } else if (savedSaleRate > 0) {
      tasaCobro = Math.round(savedSaleRate * 100) / 100;
      exactCobro = true;
    } else {
      const resolved = resolveHistoricalRate(sale?.fechaCobro || sale?.fecha, rateHistory, fallback);
      tasaCobro = resolved.tasa;
      exactCobro = resolved.exact;
    }
    totalBsCobro = Number(sale?.totalBsCobrado) > 0 && savedCobroRate > 0
      ? Math.round(Number(sale.totalBsCobrado) * 100) / 100
      : (tasaCobro > 0 ? Math.round(totalUsd * tasaCobro * 100) / 100 : 0);
  }

  return {
    tasaVenta: Math.round(tasaVenta * 100) / 100,
    totalBsVenta,
    exactVenta,
    tasaCobro: Math.round(tasaCobro * 100) / 100,
    totalBsCobro,
    exactCobro,
    diffBs: isPaid ? Math.round((totalBsCobro - totalBsVenta) * 100) / 100 : 0,
    pagadoUsd: pay.pagadoUsd,
    saldoUsd: pay.saldoUsd,
    isPartial: pay.isPartial,
    isPaid: pay.isPaid
  };
}

export function getSalePaymentEntries(sale, state) {
  const pay = getSalePaymentSummary(sale);
  const info = getSaleRateInfo(sale, state);
  if (pay.abonos.length > 0) {
    return pay.abonos.map((a) => {
      const montoUsd = Math.round((Number(a.montoUsd) || 0) * 100) / 100;
      const tasaBCV = Math.round((Number(a.tasaBCV) || info.tasaVenta || Number(state?.settings?.tasaBCV) || 0) * 100) / 100;
      const montoBs = Number(a.montoBs) > 0
        ? Math.round(Number(a.montoBs) * 100) / 100
        : (tasaBCV > 0 ? Math.round(montoUsd * tasaBCV * 100) / 100 : 0);
      return {
        id: a.id || `${sale?.id || 'sale'}_abo`,
        fecha: a.fecha || sale?.fechaCobro || sale?.fecha || '',
        montoUsd,
        tasaBCV,
        montoBs,
        exactRate: (Number(a.tasaBCV) || 0) > 0,
        metodoPago: a.metodoPago || '',
        referenciaPago: a.referenciaPago || '',
        comprobantePago: a.comprobantePago || '',
        notas: a.notas || '',
        isPartial: !pay.isPaid || pay.abonos.length > 1
      };
    });
  }
  if (pay.isPaid) {
    return [
      {
        id: sale?.id || '',
        fecha: sale?.fechaCobro || sale?.fecha || '',
        montoUsd: pay.totalUsd,
        tasaBCV: info.tasaCobro,
        montoBs: info.totalBsCobro,
        exactRate: info.exactCobro,
        metodoPago: sale?.metodoPago || '',
        referenciaPago: sale?.referenciaPago || '',
        comprobantePago: sale?.comprobantePago || '',
        notas: sale?.notasPago || '',
        isPartial: false
      }
    ];
  }
  return [];
}

export function getExpenseRateInfo(expense, state) {
  const fallback = Number(state?.settings?.tasaBCV) || 0;
  const rateHistory = state?.rateHistory || [];
  const totalUsd = Math.round((Number(expense?.total) || 0) * 100) / 100;
  const savedRate = Number(expense?.tasaBCV) || 0;
  let tasa = savedRate;
  let exact = savedRate > 0;
  if (!exact) {
    const resolved = resolveHistoricalRate(expense?.fecha, rateHistory, fallback);
    tasa = resolved.tasa;
    exact = resolved.exact;
  }
  const totalBs = Number(expense?.totalBs) > 0 && savedRate > 0
    ? Math.round(Number(expense.totalBs) * 100) / 100
    : (tasa > 0 ? Math.round(totalUsd * tasa * 100) / 100 : 0);
  return {
    tasa: Math.round(tasa * 100) / 100,
    totalBs,
    exact
  };
}

export function calculateRateLinesReport(state, tasaHoyOverride = null) {
  const sales = state?.sales || [];
  const expenses = state?.expenses || [];
  const rateHistory = state?.rateHistory || [];
  const tasaHoy = Number(tasaHoyOverride) > 0
    ? Number(tasaHoyOverride)
    : (Number(state?.settings?.tasaBCV) || 0);

  const lineMap = new Map();
  const tierMap = new Map();

  const ensureLine = (fecha, tasa) => {
    const cleanDate = fecha || getTodayISO();
    const cleanRate = Math.round((Number(tasa) || 0) * 100) / 100;
    const key = `${cleanDate}|${cleanRate.toFixed(2)}`;
    if (!lineMap.has(key)) {
      lineMap.set(key, {
        key,
        fecha: cleanDate,
        tasa: cleanRate,
        ventasCount: 0,
        vendidoUsd: 0,
        vendidoBs: 0,
        cobrosCount: 0,
        cobradoUsd: 0,
        cobradoBs: 0,
        gastosCount: 0,
        gastadoUsd: 0,
        gastadoBs: 0,
        exactCount: 0,
        legacyCount: 0
      });
    }
    return lineMap.get(key);
  };

  const ensureTier = (tasa) => {
    const cleanRate = Math.round((Number(tasa) || 0) * 100) / 100;
    const key = cleanRate.toFixed(2);
    if (!tierMap.has(key)) {
      tierMap.set(key, {
        key,
        tasa: cleanRate,
        fechas: new Set(),
        ventasCount: 0,
        vendidoUsd: 0,
        vendidoBs: 0,
        cobrosCount: 0,
        cobradoUsd: 0,
        cobradoBs: 0,
        gastosCount: 0,
        gastadoUsd: 0,
        gastadoBs: 0
      });
    }
    return tierMap.get(key);
  };

  let totalCobradoUsd = 0;
  let totalCobradoBs = 0;
  let totalVendidoUsd = 0;
  let totalVendidoBs = 0;
  let totalGastadoUsd = 0;
  let totalGastadoBs = 0;

  for (const s of sales) {
    const info = getSaleRateInfo(s, state);
    const usd = Number(s.totalVenta) || 0;
    totalVendidoUsd += usd;
    totalVendidoBs += info.totalBsVenta;

    const vLine = ensureLine(s.fecha, info.tasaVenta);
    vLine.ventasCount += 1;
    vLine.vendidoUsd += usd;
    vLine.vendidoBs += info.totalBsVenta;
    if (info.exactVenta) vLine.exactCount += 1; else vLine.legacyCount += 1;

    const vTier = ensureTier(info.tasaVenta);
    if (s.fecha) vTier.fechas.add(s.fecha);
    vTier.ventasCount += 1;
    vTier.vendidoUsd += usd;
    vTier.vendidoBs += info.totalBsVenta;

    const payEntries = getSalePaymentEntries(s, state);
    for (const p of payEntries) {
      const cDate = p.fecha || s.fecha;
      totalCobradoUsd += p.montoUsd;
      totalCobradoBs += p.montoBs;

      const cLine = ensureLine(cDate, p.tasaBCV);
      cLine.cobrosCount += 1;
      cLine.cobradoUsd += p.montoUsd;
      cLine.cobradoBs += p.montoBs;

      const cTier = ensureTier(p.tasaBCV);
      if (cDate) cTier.fechas.add(cDate);
      cTier.cobrosCount += 1;
      cTier.cobradoUsd += p.montoUsd;
      cTier.cobradoBs += p.montoBs;
    }
  }

  for (const e of expenses) {
    const info = getExpenseRateInfo(e, state);
    const usd = Number(e.total) || 0;
    totalGastadoUsd += usd;
    totalGastadoBs += info.totalBs;

    const gLine = ensureLine(e.fecha, info.tasa);
    gLine.gastosCount += 1;
    gLine.gastadoUsd += usd;
    gLine.gastadoBs += info.totalBs;
    if (info.exact) gLine.exactCount += 1; else gLine.legacyCount += 1;

    const gTier = ensureTier(info.tasa);
    if (e.fecha) gTier.fechas.add(e.fecha);
    gTier.gastosCount += 1;
    gTier.gastadoUsd += usd;
    gTier.gastadoBs += info.totalBs;
  }

  // Also add standalone rate snapshots so users see recorded daily rate evolution
  const evoMap = new Map();
  for (const r of rateHistory) {
    if (!r.fecha || !(Number(r.tasa) > 0)) continue;
    const key = r.fecha;
    if (!evoMap.has(key) || String(r.updatedAt || '') >= String(evoMap.get(key).updatedAt || '')) {
      evoMap.set(key, {
        fecha: r.fecha,
        tasa: Math.round(Number(r.tasa) * 100) / 100,
        source: r.source || 'Historial',
        cobradoUsd: 0,
        cobradoBs: 0,
        cobrosCount: 0,
        updatedAt: r.updatedAt || r.createdAt || ''
      });
    }
  }

  const lines = Array.from(lineMap.values())
    .map((l) => {
      const equivHoyBs = tasaHoy > 0 ? Math.round(l.cobradoUsd * tasaHoy * 100) / 100 : l.cobradoBs;
      return {
        ...l,
        vendidoUsd: Math.round(l.vendidoUsd * 100) / 100,
        vendidoBs: Math.round(l.vendidoBs * 100) / 100,
        cobradoUsd: Math.round(l.cobradoUsd * 100) / 100,
        cobradoBs: Math.round(l.cobradoBs * 100) / 100,
        gastadoUsd: Math.round(l.gastadoUsd * 100) / 100,
        gastadoBs: Math.round(l.gastadoBs * 100) / 100,
        netoCobradoUsd: Math.round((l.cobradoUsd - l.gastadoUsd) * 100) / 100,
        netoCobradoBs: Math.round((l.cobradoBs - l.gastadoBs) * 100) / 100,
        cobradoEquivHoyBs: equivHoyBs,
        diferenciaVsHoyBs: Math.round((equivHoyBs - l.cobradoBs) * 100) / 100
      };
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.tasa - a.tasa));

  for (const l of lines) {
    if (!evoMap.has(l.fecha)) {
      evoMap.set(l.fecha, {
        fecha: l.fecha,
        tasa: l.tasa,
        source: l.legacyCount > 0 && l.exactCount === 0 ? 'Referencia' : 'Movimiento',
        cobradoUsd: l.cobradoUsd,
        cobradoBs: l.cobradoBs,
        cobrosCount: l.cobrosCount,
        updatedAt: ''
      });
    } else {
      const entry = evoMap.get(l.fecha);
      entry.cobradoUsd = Math.round((entry.cobradoUsd + l.cobradoUsd) * 100) / 100;
      entry.cobradoBs = Math.round((entry.cobradoBs + l.cobradoBs) * 100) / 100;
      entry.cobrosCount += l.cobrosCount;
      if (l.cobradoUsd > 0 && l.tasa > 0) entry.tasa = l.tasa;
    }
  }

  const byRateTier = Array.from(tierMap.values())
    .map((t) => {
      const equivHoyBs = tasaHoy > 0 ? Math.round(t.cobradoUsd * tasaHoy * 100) / 100 : t.cobradoBs;
      return {
        ...t,
        fechasCount: t.fechas.size,
        fechasList: Array.from(t.fechas).sort(),
        vendidoUsd: Math.round(t.vendidoUsd * 100) / 100,
        vendidoBs: Math.round(t.vendidoBs * 100) / 100,
        cobradoUsd: Math.round(t.cobradoUsd * 100) / 100,
        cobradoBs: Math.round(t.cobradoBs * 100) / 100,
        gastadoUsd: Math.round(t.gastadoUsd * 100) / 100,
        gastadoBs: Math.round(t.gastadoBs * 100) / 100,
        cobradoEquivHoyBs: equivHoyBs,
        diferenciaVsHoyBs: Math.round((equivHoyBs - t.cobradoBs) * 100) / 100
      };
    })
    .sort((a, b) => b.tasa - a.tasa);

  const totalCobradoEquivHoyBs = tasaHoy > 0
    ? Math.round(totalCobradoUsd * tasaHoy * 100) / 100
    : Math.round(totalCobradoBs * 100) / 100;

  return {
    tasaHoy,
    lines,
    byRateTier,
    rateEvolution: Array.from(evoMap.values()).sort((a, b) => a.fecha.localeCompare(b.fecha)),
    totals: {
      totalCobradoUsd: Math.round(totalCobradoUsd * 100) / 100,
      totalCobradoBs: Math.round(totalCobradoBs * 100) / 100,
      totalCobradoEquivHoyBs,
      diferenciaVsHoyBs: Math.round((totalCobradoEquivHoyBs - totalCobradoBs) * 100) / 100,
      totalVendidoUsd: Math.round(totalVendidoUsd * 100) / 100,
      totalVendidoBs: Math.round(totalVendidoBs * 100) / 100,
      totalGastadoUsd: Math.round(totalGastadoUsd * 100) / 100,
      totalGastadoBs: Math.round(totalGastadoBs * 100) / 100
    }
  };
}

export function calculateProfitabilitySeries(state, granularity = 'mes') {
  const { settings, sales = [], expenses = [], productions = [] } = state;
  const { cartonesPorCaja } = getEquivalencias(settings);
  const todayISO = getTodayISO();
  const buckets = [];

  if (granularity === 'dia') {
    const base = parseISODate(todayISO);
    for (let i = 13; i >= 0; i -= 1) {
      const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
      const iso = formatISODate(dt);
      buckets.push({
        key: iso,
        label: i === 0 ? 'Hoy' : formatShortDateES(iso),
        start: iso,
        end: iso
      });
    }
  } else if (granularity === 'semana') {
    const base = parseISODate(todayISO);
    const seen = new Set();
    for (let i = 9; i >= 0; i -= 1) {
      const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i * 7);
      const wb = getWeekBounds(formatISODate(dt));
      if (seen.has(wb.key)) continue;
      seen.add(wb.key);
      buckets.push({
        key: wb.key,
        label: i === 0 ? 'Esta sem.' : wb.label.split(' ')[0] + ' ' + wb.label.split(' ')[1],
        fullLabel: wb.label,
        start: wb.start,
        end: wb.end
      });
    }
  } else {
    const base = parseISODate(todayISO);
    for (let i = 5; i >= 0; i -= 1) {
      const dt = new Date(base.getFullYear(), base.getMonth() - i, 1);
      const lastDay = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
      const start = formatISODate(new Date(dt.getFullYear(), dt.getMonth(), 1));
      const end = formatISODate(new Date(dt.getFullYear(), dt.getMonth(), lastDay));
      buckets.push({
        key: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`,
        label: `${MONTHS_SHORT[dt.getMonth()]} ${String(dt.getFullYear()).slice(2)}`,
        fullLabel: `${MONTHS_SHORT[dt.getMonth()]} ${dt.getFullYear()}`,
        start,
        end
      });
    }
  }

  const series = buckets.map((b) => {
    let ingresosUsd = 0;
    let ingresosBs = 0;
    let vendidoUsd = 0;
    let costosUsd = 0;
    let costosBs = 0;
    let cartonesVendidos = 0;
    let cartonesProducidos = 0;

    for (const s of sales) {
      if (s.fecha && inRange(s.fecha, b.start, b.end)) {
        vendidoUsd += Number(s.totalVenta) || 0;
        cartonesVendidos += Number(s.totalCartones) || (
          s.unidad === 'caja' ? (Number(s.cantidad) || 0) * cartonesPorCaja : (Number(s.cantidad) || 0)
        );
      }
      const payEntries = getSalePaymentEntries(s, state);
      for (const p of payEntries) {
        if (p.fecha && inRange(p.fecha, b.start, b.end)) {
          ingresosUsd += p.montoUsd;
          ingresosBs += p.montoBs;
        }
      }
    }

    for (const e of expenses) {
      if (e.fecha && inRange(e.fecha, b.start, b.end)) {
        const info = getExpenseRateInfo(e, state);
        costosUsd += Number(e.total) || 0;
        costosBs += info.totalBs;
      }
    }

    for (const p of productions) {
      if (p.fecha && inRange(p.fecha, b.start, b.end)) {
        for (const t of EGG_TYPES) {
          const raw = Number(p?.totalCartonesPorTipo?.[t]);
          cartonesProducidos += !Number.isNaN(raw)
            ? raw
            : toCartones(p?.cajas?.[t] || 0, p?.cartones?.[t] || 0, settings);
        }
      }
    }

    const utilidadUsd = ingresosUsd - costosUsd;
    const utilidadBs = ingresosBs - costosBs;
    const margenPct = ingresosUsd > 0 ? (utilidadUsd / ingresosUsd) * 100 : (costosUsd > 0 ? -100 : 0);

    return {
      ...b,
      ingresosUsd: Math.round(ingresosUsd * 100) / 100,
      ingresosBs: Math.round(ingresosBs * 100) / 100,
      vendidoUsd: Math.round(vendidoUsd * 100) / 100,
      costosUsd: Math.round(costosUsd * 100) / 100,
      costosBs: Math.round(costosBs * 100) / 100,
      utilidadUsd: Math.round(utilidadUsd * 100) / 100,
      utilidadBs: Math.round(utilidadBs * 100) / 100,
      margenPct: Math.round(margenPct * 10) / 10,
      cartonesVendidos: Math.round(cartonesVendidos * 100) / 100,
      cartonesProducidos: Math.round(cartonesProducidos * 100) / 100
    };
  });

  const current = series[series.length - 1] || {
    label: granularity,
    ingresosUsd: 0,
    costosUsd: 0,
    utilidadUsd: 0,
    margenPct: 0
  };

  return { granularity, series, current };
}

// ---------------- ANTIGÜEDAD DE DEUDA / MORA ----------------

export function getDebtAgingInfo(sale, todayISO = getTodayISO()) {
  const pay = getSalePaymentSummary(sale);
  if (pay.isPaid || !sale?.fecha) {
    return { dias: 0, bucket: '0-7', label: 'Al día', badgeClass: 'badge-green', isOverdue: false };
  }
  const saleDt = parseISODate(sale.fecha);
  const todayDt = parseISODate(todayISO);
  const dias = Math.max(0, Math.floor((todayDt - saleDt) / 86400000));
  if (dias <= 7) {
    return { dias, bucket: '0-7', label: dias === 0 ? 'Hoy' : `${dias}d`, badgeClass: 'badge-green', isOverdue: false };
  }
  if (dias <= 15) {
    return { dias, bucket: '8-15', label: `${dias}d`, badgeClass: 'badge-amber', isOverdue: true };
  }
  if (dias <= 30) {
    return { dias, bucket: '16-30', label: `${dias}d`, badgeClass: 'badge-amber', isOverdue: true };
  }
  return { dias, bucket: '30+', label: `${dias}d venc.`, badgeClass: 'badge-red', isOverdue: true };
}

export function getDebtorAgingSummary(debtor, todayISO = getTodayISO()) {
  const ventas = Array.isArray(debtor?.ventasPendientes)
    ? debtor.ventasPendientes
    : (Array.isArray(debtor?.ventas) ? debtor.ventas.filter((s) => !getSalePaymentSummary(s).isPaid) : []);
  let maxDias = 0;
  let oldestFecha = '';
  for (const s of ventas) {
    const info = getDebtAgingInfo(s, todayISO);
    if (info.dias >= maxDias) {
      maxDias = info.dias;
      if (!oldestFecha || (s.fecha || '') < oldestFecha) oldestFecha = s.fecha || '';
    }
  }
  const bucket = maxDias <= 7 ? '0-7' : (maxDias <= 15 ? '8-15' : (maxDias <= 30 ? '16-30' : '30+'));
  const badgeClass = maxDias <= 7 ? 'badge-green' : (maxDias <= 30 ? 'badge-amber' : 'badge-red');
  return {
    dias: maxDias,
    oldestFecha,
    bucket,
    label: maxDias === 0 ? 'Hoy' : (maxDias > 30 ? `${maxDias}d venc.` : `${maxDias}d`),
    badgeClass,
    isOverdue: maxDias > 7
  };
}

export function getAgingSummaryBuckets(sales = [], todayISO = getTodayISO()) {
  const buckets = {
    '0-7': { label: '0–7 días', usd: 0, count: 0, cls: 'badge-green' },
    '8-15': { label: '8–15 días', usd: 0, count: 0, cls: 'badge-amber' },
    '16-30': { label: '16–30 días', usd: 0, count: 0, cls: 'badge-amber' },
    '30+': { label: '+30 días', usd: 0, count: 0, cls: 'badge-red' }
  };
  let totalUsd = 0;
  for (const s of sales) {
    const pay = getSalePaymentSummary(s);
    if (pay.isPaid) continue;
    const info = getDebtAgingInfo(s, todayISO);
    buckets[info.bucket].usd = Math.round((buckets[info.bucket].usd + pay.saldoUsd) * 100) / 100;
    buckets[info.bucket].count += 1;
    totalUsd = Math.round((totalUsd + pay.saldoUsd) * 100) / 100;
  }
  return { buckets, totalUsd };
}

// ---------------- EDAD DEL LOTE Y SANIDAD ----------------

export function getFlockAgeInfo(galpon, todayISO = getTodayISO()) {
  const fechaIngreso = String(galpon?.fechaIngreso || '').slice(0, 10);
  const semanasIni = Math.max(0, Number(galpon?.semanasIniciales) || 0);
  if (!fechaIngreso) {
    return null;
  }
  const startDt = parseISODate(fechaIngreso);
  const todayDt = parseISODate(todayISO);
  const diffDays = Math.max(0, Math.floor((todayDt - startDt) / 86400000));
  const semanas = Math.round((semanasIni + diffDays / 7) * 10) / 10;
  let fase = 'Cría / Levante';
  let badgeClass = 'badge-neutral';
  if (semanas >= 18 && semanas < 24) {
    fase = 'Inicio postura';
    badgeClass = 'badge-amber';
  } else if (semanas >= 24 && semanas < 45) {
    fase = 'Pico de postura';
    badgeClass = 'badge-green';
  } else if (semanas >= 45 && semanas < 72) {
    fase = 'Meseta / Estable';
    badgeClass = 'badge-green';
  } else if (semanas >= 72) {
    fase = 'Final de ciclo';
    badgeClass = 'badge-red';
  }
  return { semanas, fase, badgeClass, fechaIngreso };
}

export function getSanidadAlerts(sanidadLogs = [], todayISO = getTodayISO()) {
  const todayDt = parseISODate(todayISO);
  const alerts = [];
  for (const log of Array.isArray(sanidadLogs) ? sanidadLogs : []) {
    if (!log || log.completada || !log.proximaFecha) continue;
    const dueDt = parseISODate(log.proximaFecha);
    const diffDays = Math.floor((dueDt - todayDt) / 86400000);
    if (diffDays <= 7) {
      alerts.push({
        ...log,
        diasRestantes: diffDays,
        isOverdue: diffDays < 0,
        statusLabel: diffDays < 0
          ? `Vencida (${Math.abs(diffDays)}d)`
          : (diffDays === 0 ? '¡Toca hoy!' : `En ${diffDays}d`)
      });
    }
  }
  return alerts.sort((a, b) => a.diasRestantes - b.diasRestantes);
}

// ---------------- CIERRE DE CAJA POR MÉTODO ----------------

export function calculateCajaSummary(state, periodType = 'dia', anchorDateStr = getTodayISO()) {
  const cf = calculateCashFlow(state, periodType, anchorDateStr);
  const byMethod = new Map();

  const ensureMethod = (name) => {
    const key = String(name || '').trim() || 'Sin especificar';
    if (!byMethod.has(key)) {
      byMethod.set(key, {
        metodo: key,
        ingresosUsd: 0,
        ingresosBs: 0,
        egresosUsd: 0,
        egresosBs: 0,
        netoUsd: 0,
        netoBs: 0,
        count: 0
      });
    }
    return byMethod.get(key);
  };

  for (const m of cf.movimientos) {
    const bucket = ensureMethod(m.metodoPago);
    if (m.tipo === 'Ingreso') {
      bucket.ingresosUsd = Math.round((bucket.ingresosUsd + m.monto) * 100) / 100;
      bucket.ingresosBs = Math.round((bucket.ingresosBs + m.totalBs) * 100) / 100;
    } else {
      bucket.egresosUsd = Math.round((bucket.egresosUsd + Math.abs(m.monto)) * 100) / 100;
      bucket.egresosBs = Math.round((bucket.egresosBs + Math.abs(m.totalBs)) * 100) / 100;
    }
    bucket.netoUsd = Math.round((bucket.ingresosUsd - bucket.egresosUsd) * 100) / 100;
    bucket.netoBs = Math.round((bucket.ingresosBs - bucket.egresosBs) * 100) / 100;
    bucket.count += 1;
  }

  return {
    period: cf.period,
    totalIngresosUsd: cf.totalCobrado,
    totalIngresosBs: cf.totalCobradoBs,
    totalEgresosUsd: cf.totalInvertido,
    totalEgresosBs: cf.totalInvertidoBs,
    netoUsd: cf.utilidadNetaReal,
    netoBs: Math.round((cf.totalCobradoBs - cf.totalInvertidoBs) * 100) / 100,
    totalPorPagar: cf.totalPorPagar,
    byMethod: Array.from(byMethod.values()).sort((a, b) => (b.ingresosUsd + b.egresosUsd) - (a.ingresosUsd + a.egresosUsd))
  };
}
