import { EGG_TYPES } from './store.js';
import {
  calculateInventory,
  calculateSupplyInventory,
  calculateWeeklyTraceability,
  calculateBreakEven,
  calculateClientBalances,
  calculateRateLinesReport,
  getSaleRateInfo,
  formatSaleItemsSummary,
  getExpenseRateInfo,
  getDailyProductionSummaries,
  getEquivalencias,
  getTotalAves,
  getTodayISO
} from './calculations.js';
import { showToast } from './ui-helpers.js';

export function exportToExcel(state) {
  if (typeof window.XLSX === 'undefined') {
    showToast('Librería Excel no disponible sin internet aún. Descargando respaldo CSV.', 'warning');
    exportSummaryCSV(state);
    return;
  }

  const XLSX = window.XLSX;
  const { settings, productions = [], sales = [], clients = [], expenses = [], mortalities = [], losses = [] } = state;
  const inv = calculateInventory(state);
  const supplyInv = calculateSupplyInventory(state);
  const dailyProd = getDailyProductionSummaries(productions, settings, mortalities);
  const weekly = calculateWeeklyTraceability(state);
  const be = calculateBreakEven(state);
  const { totalPorCobrar, totalCobrado, deudores } = calculateClientBalances(clients, sales);
  const eq = getEquivalencias(settings);
  const totalAves = getTotalAves(settings, mortalities);

  const wb = XLSX.utils.book_new();

  // ---------------- HOJA 1: Inventario y Producción ----------------
  const bcvRate = Number(settings?.tasaBCV) || 0;
  const sheet1Rows = [
    ['GRANJA AVÍCOLA LA COSTA - INVENTARIO ACTUAL Y PRODUCCIÓN (USD / BCV)'],
    ['Fecha de reporte', getTodayISO(), 'Total Aves', totalAves, '1 Cartón =', `${eq.huevosPorCarton} huevos`, '1 Caja =', `${eq.cartonesPorCaja} cartones`, 'Tasa BCV', bcvRate],
    [],
    ['INVENTARIO DISPONIBLE EN STOCK (AUTOMÁTICO)'],
    ['Tipo Huevo', 'Stock Inicial (Cart.)', 'Total Producido (Cart.)', 'Total Vendido (Cart.)', 'Merma / Casa (Cart.)', 'Disponible (Cartones)', 'Disponible (Cajas + Cart.)', 'Disponible (Huevos)', 'Precio Cartón (USD)', 'Valor Estimado (USD)', 'Valor Estimado (Bs. BCV)']
  ];

  for (const t of EGG_TYPES) {
    const item = inv.byType[t];
    sheet1Rows.push([
      t,
      item.inicialCartones,
      item.producidoCartones,
      item.vendidoCartones,
      item.mermaCartones || 0,
      item.disponibleCartones,
      item.textoCajasCartones,
      item.disponibleHuevos,
      Number(settings?.precios?.[t]?.carton) || 0,
      item.valorEstimado,
      bcvRate > 0 ? Math.round(item.valorEstimado * bcvRate * 100) / 100 : ''
    ]);
  }
  sheet1Rows.push([
    'TOTAL',
    '',
    inv.totalProducidoCartones,
    inv.totalVendidoCartones,
    inv.totalMermaCartones || 0,
    inv.totalDisponibleCartones,
    '',
    inv.totalDisponibleHuevos,
    '',
    inv.valorInventarioEstimado,
    bcvRate > 0 ? Math.round(inv.valorInventarioEstimado * bcvRate * 100) / 100 : ''
  ]);

  sheet1Rows.push([]);
  sheet1Rows.push(['INVENTARIO DE INSUMOS (SEPARADORES Y ALIMENTO)']);
  sheet1Rows.push(['Insumo', 'Stock Inicial', 'Comprado', 'Consumido', 'Disponible', 'Costo Prom. Unitario (USD)', 'Estado']);
  sheet1Rows.push([
    'Separadores / Cartones vacíos',
    supplyInv.separadores.inicial,
    supplyInv.separadores.comprados,
    supplyInv.separadores.consumidos,
    supplyInv.separadores.disponible,
    Number(supplyInv.separadores.costoPromedio.toFixed(4)),
    supplyInv.separadores.disponible < 0 ? `FALTAN ${supplyInv.separadores.faltante}` : 'OK'
  ]);
  sheet1Rows.push([
    'Alimento (Sacos)',
    supplyInv.alimento.inicial,
    supplyInv.alimento.comprados,
    supplyInv.alimento.consumidos,
    supplyInv.alimento.disponible,
    Number(supplyInv.alimento.costoPromedio.toFixed(2)),
    supplyInv.alimento.disponible < 0 ? `FALTAN ${supplyInv.alimento.faltante}` : 'OK'
  ]);

  if (losses.length > 0) {
    sheet1Rows.push([]);
    sheet1Rows.push(['MERMAS, ROTOS Y AUTOCONSUMO']);
    sheet1Rows.push(['Fecha', 'Tipo Huevo', 'Motivo', 'Cartones', 'Huevos', 'Notas']);
    for (const l of losses) {
      sheet1Rows.push([l.fecha, l.tipoHuevo, l.motivo || 'Rotos', l.totalCartones || 0, l.totalHuevos || 0, l.notas || '']);
    }
  }

  sheet1Rows.push([]);
  sheet1Rows.push(['REGISTROS DE PRODUCCIÓN (DIARIA / SEMANAL)']);
  sheet1Rows.push([
    'Fecha',
    'Periodicidad',
    'Galpón',
    'Aves',
    'Extra (Cart.)',
    'A (Cart.)',
    'B (Cart.)',
    'C (Cart.)',
    'Total Cartones',
    'Total Huevos',
    '% Postura Registro',
    'Notas'
  ]);

  const sortedProd = [...productions].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  for (const p of sortedProd) {
    const cExtra = Number(p?.totalCartonesPorTipo?.Extra) || 0;
    const cA = Number(p?.totalCartonesPorTipo?.A) || 0;
    const cB = Number(p?.totalCartonesPorTipo?.B) || 0;
    const cC = Number(p?.totalCartonesPorTipo?.C) || 0;
    const totCart = cExtra + cA + cB + cC;
    const periodicidad = p?.tipoPeriodo === 'semanal'
      ? `Semanal (${Number(p.diasPeriodo) || 7}d)`
      : 'Diaria (1d)';
    sheet1Rows.push([
      p.fecha,
      periodicidad,
      p.galponNombre || p.galponId,
      Number(p.avesAlRegistro) || 0,
      cExtra,
      cA,
      cB,
      cC,
      totCart,
      Number(p.totalHuevos) || 0,
      Number((Number(p.porcentajePostura) || 0).toFixed(2)),
      p.notas || ''
    ]);
  }

  sheet1Rows.push([]);
  sheet1Rows.push(['RESUMEN DE PRODUCCIÓN (POSTURA TOTAL GRANJA)']);
  sheet1Rows.push(['Fecha / Período', 'Tipo', 'Días Cubiertos', 'Total Cartones', 'Total Huevos', '% Postura General']);
  for (const d of dailyProd) {
    sheet1Rows.push([
      d.periodoLabel || d.fecha,
      d.tipoPeriodo === 'semanal' ? 'Semanal' : 'Diaria',
      d.diasPeriodo || 1,
      d.totalCartones,
      d.totalHuevos,
      Number(d.posturaGeneral.toFixed(2))
    ]);
  }

  sheet1Rows.push([]);
  sheet1Rows.push(['MORTALIDAD / BAJAS DE AVES']);
  sheet1Rows.push(['Fecha', 'Galpón', 'Aves Muertas', 'Causa', 'Notas']);
  const sortedMort = [...mortalities].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  for (const m of sortedMort) {
    sheet1Rows.push([m.fecha, m.galponNombre || m.galponId, Number(m.cantidad) || 0, m.causa || '', m.notas || '']);
  }

  const ws1 = XLSX.utils.aoa_to_sheet(sheet1Rows);
  XLSX.utils.book_append_sheet(wb, ws1, 'Inventario y Producción');

  // ---------------- HOJA 2: Ventas y Cobros ----------------
  const rateReport = calculateRateLinesReport(state);
  const sheet2Rows = [
    ['GRANJA AVÍCOLA LA COSTA - VENTAS, DESPACHOS Y CONTROL DE COBROS (USD / BCV)'],
    ['Total Cobrado Histórico (USD)', totalCobrado, 'Total Cobrado Histórico (Bs.)', rateReport.totals.totalCobradoBs, 'Total Cuentas por Cobrar (USD)', totalPorCobrar, 'Tasa BCV Actual', bcvRate],
    [],
    ['DETALLE DE VENTAS'],
    ['Fecha Venta', 'Cliente', 'Tipo Huevo', 'Unidad', 'Cantidad', 'Equiv. Cartones', 'Equiv. Huevos', 'Precio Unit. (USD)', 'Total (USD)', 'Tasa Venta (Bs./USD)', 'Total Venta (Bs.)', 'Estado', 'Fecha Cobro', 'Tasa Cobro (Bs./USD)', 'Total Cobro (Bs.)', 'Dif. Cambiaria (Bs.)', 'Referencia Pago', 'Notas']
  ];

  const sortedSales = [...sales].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  for (const s of sortedSales) {
    const rInfo = getSaleRateInfo(s, state);
    const totUsd = Number(s.totalVenta) || 0;
    sheet2Rows.push([
      s.fecha,
      s.clienteNombre || 'Cliente General',
      (Array.isArray(s.items) && s.items.length > 1) ? formatSaleItemsSummary(s) : s.tipoHuevo,
      s.unidad,
      Number(s.cantidad) || 0,
      Number(s.totalCartones) || 0,
      Number(s.totalHuevos) || 0,
      Number(s.precioUnitario) || 0,
      totUsd,
      rInfo.tasaVenta || '',
      rInfo.totalBsVenta || '',
      s.estado,
      s.fechaCobro || '',
      (s.estado === 'Pagado' || s.estado === 'Parcial') ? (rInfo.tasaCobro || '') : '',
      (s.estado === 'Pagado' || s.estado === 'Parcial') ? (rInfo.totalBsCobro || '') : '',
      s.estado === 'Pagado' ? rInfo.diffBs : '',
      s.referenciaPago || '',
      s.notas || ''
    ]);
  }

  sheet2Rows.push([]);
  sheet2Rows.push(['CUENTAS POR COBRAR (DEUDORES ACTUALES)']);
  sheet2Rows.push(['Cliente', 'Teléfono', 'Facturas Pendientes', 'Saldo Pendiente (USD)', 'Equiv. Hoy (Bs.)']);
  for (const d of deudores) {
    sheet2Rows.push([d.nombre, d.telefono || '', d.pendientesCount, d.saldoPendiente, bcvRate > 0 ? Math.round(d.saldoPendiente * bcvRate * 100) / 100 : '']);
  }

  const ws2 = XLSX.utils.aoa_to_sheet(sheet2Rows);
  XLSX.utils.book_append_sheet(wb, ws2, 'Ventas y Cobros');

  // ---------------- HOJA 3: Gastos e Inversión ----------------
  const sheet3Rows = [
    ['GRANJA AVÍCOLA LA COSTA - COMPRAS, INSUMOS Y TRAZABILIDAD SEMANAL'],
    [],
    ['TRAZABILIDAD SEMANAL COMPARATIVA'],
    ['Semana', 'Inicio', 'Fin', 'Producción (Cajas)', 'Producción (Cart.)', 'Sacos Alimento', 'Costo Alimento', 'Costo Separadores', 'Mano de Obra', 'Otros Gastos', 'Total Inversión', 'Costo Alim./Caja', 'Sacos/Caja', 'Ingresos Cobrados'],
  ];

  for (const w of weekly) {
    sheet3Rows.push([
      w.label,
      w.start,
      w.end,
      w.produccionCajas,
      w.produccionCartones,
      w.sacosAlimento,
      w.costoAlimento,
      w.costoSeparadores,
      w.costoManoObra,
      w.costoOtros,
      w.totalInversion,
      Number(w.costoAlimentoPorCaja.toFixed(2)),
      Number(w.sacosPorCaja.toFixed(2)),
      w.ingresosCobrados
    ]);
  }

  sheet3Rows.push([]);
  sheet3Rows.push(['REGISTRO DETALLADO DE GASTOS E INVERSIÓN']);
  sheet3Rows.push(['Fecha', 'Categoría', 'Descripción / Proveedor', 'Cantidad', 'Costo Unitario (USD)', 'Total (USD)', 'Tasa BCV (Bs./USD)', 'Total (Bs.)']);
  const sortedExp = [...expenses].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  for (const e of sortedExp) {
    const eRate = getExpenseRateInfo(e, state);
    sheet3Rows.push([
      e.fecha,
      e.categoria,
      e.descripcion || '',
      Number(e.cantidad) || 0,
      Number(e.costoUnitario) || 0,
      Number(e.total) || 0,
      eRate.tasa || '',
      eRate.totalBs || ''
    ]);
  }

  const ws3 = XLSX.utils.aoa_to_sheet(sheet3Rows);
  XLSX.utils.book_append_sheet(wb, ws3, 'Gastos e Inversión');

  // ---------------- HOJA 4: Estructura de Costos / Punto de Equilibrio ----------------
  const ec = settings.estructuraCostos || {};
  const sheet4Rows = [
    ['ESTRUCTURA DE COSTOS, DEPRECIACIÓN Y PUNTO DE EQUILIBRIO'],
    ['Concepto', 'Valor Configurado / Mensual', 'Valor Diario (Base 30 días o 7 días)', 'Observación'],
    ['Alimento semanal (Sacos x Precio)', `${ec.sacosPorSemana} sacos x ${ec.precioSaco}`, Number(be.alimentoDiario.toFixed(2)), 'Referencia semanal del lote'],
    ['Mano de obra mensual', Number(ec.manoObraMensual) || 0, Number((be.fijosOperativosDiarios - (Number(ec.gastosOperativosMensuales) || 0) / 30).toFixed(2)), 'Costo fijo operativo'],
    ['Otros gastos operativos fijos mensuales', Number(ec.gastosOperativosMensuales) || 0, Number(((Number(ec.gastosOperativosMensuales) || 0) / 30).toFixed(2)), 'Servicios, mantenimiento, etc.'],
    ['Depreciación Infraestructura/Equipos', Number(be.depreciacionMensual.toFixed(2)), Number(be.depreciacionDiaria.toFixed(2)), `Valor ${ec.valorInfraestructura} en ${ec.vidaUtilInfraMeses} meses`],
    ['Amortización Lote de Aves', Number(be.amortizacionLoteMensual.toFixed(2)), Number(be.amortizacionLoteDiaria.toFixed(2)), `Neto ${Math.max(0, (ec.costoLoteAves || 0) - (ec.valorRescateLote || 0))} en ${ec.cicloLoteMeses} meses`],
    ['TOTAL COSTO FIJO + ALIMENTO + DEPREC.', Number(be.totalMensualCompleto.toFixed(2)), Number(be.totalCostosFijosYAlimentoDiario.toFixed(2)), ''],
    [],
    ['ANÁLISIS DE PUNTO DE EQUILIBRIO'],
    ['Variable', 'Valor', 'Detalle'],
    ['Precio promedio de venta por cartón', Number(be.precioPromedioCarton.toFixed(2)), `Calculado según ${be.mixSource}`],
    ['Costo variable separador/empaque por cartón', be.costoSeparadorPorCarton, ''],
    ['Margen de contribución por cartón', Number(be.margenContribucionCarton.toFixed(2)), 'Precio promedio - Costo variable separador'],
    ['Punto de Equilibrio Contable (Cartones/día)', Number(be.peCartonesDia.toFixed(2)), 'Incluye depreciación y amortización'],
    ['Punto de Equilibrio Contable (Cajas/día)', Number(be.peCajasDia.toFixed(2)), ''],
    ['Punto de Equilibrio Operativo/Caja (Cartones/día)', Number(be.peOperativoCartonesDia.toFixed(2)), 'Sin depreciación ni amortización'],
    ['Producción Real Promedio (Cartones/día)', Number(be.promedioRealCartonesDia.toFixed(2)), `Últimos ${be.diasAnalizados} días con registro`],
    ['Producción Real Promedio (Cajas/día)', Number(be.promedioRealCajasDia.toFixed(2)), ''],
    ['Diferencia vs Punto de Equilibrio (Cartones/día)', Number(be.diferenciaVsEquilibrio.toFixed(2)), be.diferenciaVsEquilibrio >= 0 ? 'POR ENCIMA DEL EQUILIBRIO' : 'POR DEBAJO DEL EQUILIBRIO'],
    ['Costo Operativo Real por Cartón (USD)', Number(be.costoOperativoPorCarton.toFixed(2)), `Según ${be.baseCostoSource} y promedio entradas`],
    ['Costo Contable Completo por Cartón (USD)', Number(be.costoTotalContablePorCarton.toFixed(2)), 'Incluye depreciación + amortización aves'],
    ['Precio Sugerido +20% Margen por Cartón (USD)', Number(be.precioSugeridoMargen20.toFixed(2)), `Caja: ${Number(be.precioSugeridoMargen20Caja.toFixed(2))}`],
    ['Precio Sugerido +30% Margen por Cartón (USD)', Number(be.precioSugeridoMargen30.toFixed(2)), `Caja: ${Number(be.precioSugeridoMargen30Caja.toFixed(2))}`]
  ];

  const ws4 = XLSX.utils.aoa_to_sheet(sheet4Rows);
  XLSX.utils.book_append_sheet(wb, ws4, 'Costos y Punto Equilibrio');

  // ---------------- HOJA 5: Histórico de Modificaciones ----------------
  const sortedLogs = [...(state.auditLogs || [])].sort((a, b) =>
    String(b.timestamp || b.createdAt || '').localeCompare(String(a.timestamp || a.createdAt || ''))
  );
  const sheet5Rows = [
    ['GRANJA AVÍCOLA LA COSTA - HISTÓRICO DE MODIFICACIONES (AMBOS TELÉFONOS)'],
    [],
    ['Fecha y Hora', 'Teléfono / Usuario', 'Acción', 'Módulo', 'Detalle']
  ];
  for (const l of sortedLogs) {
    const dt = l.timestamp ? new Date(l.timestamp).toLocaleString('es-VE') : '';
    sheet5Rows.push([dt, l.actor || '', l.action || '', l.entity || '', l.summary || '']);
  }
  const ws5 = XLSX.utils.aoa_to_sheet(sheet5Rows);
  XLSX.utils.book_append_sheet(wb, ws5, 'Histórico de Cambios');

  // ---------------- HOJA 6: Reporte por Líneas de Tasas ----------------
  const sheet6Rows = [
    ['GRANJA AVÍCOLA LA COSTA - REPORTE HISTÓRICO POR LÍNEAS DE TASAS'],
    ['Tasa BCV Actual', bcvRate, 'Total Cobrado USD', rateReport.totals.totalCobradoUsd, 'Total Cobrado Bs. (Hist.)', rateReport.totals.totalCobradoBs, 'Equiv. Hoy Bs.', rateReport.totals.totalCobradoEquivHoyBs, 'Dif. Cambiaria Bs.', rateReport.totals.diferenciaVsHoyBs],
    [],
    ['LÍNEAS POR FECHA Y TASA'],
    ['Fecha', 'Tasa (Bs./USD)', 'Ventas (#)', 'Vendido USD', 'Vendido Bs.', 'Cobros (#)', 'Cobrado USD', 'Cobrado Bs. (día)', 'Equiv. Hoy Bs.', 'Dif. vs Hoy Bs.', 'Gastos (#)', 'Gastado USD', 'Gastado Bs.']
  ];
  for (const l of rateReport.lines) {
    sheet6Rows.push([
      l.fecha,
      l.tasa,
      l.ventasCount,
      l.vendidoUsd,
      l.vendidoBs,
      l.cobrosCount,
      l.cobradoUsd,
      l.cobradoBs,
      l.cobradoEquivHoyBs,
      l.diferenciaVsHoyBs,
      l.gastosCount,
      l.gastadoUsd,
      l.gastadoBs
    ]);
  }
  sheet6Rows.push([]);
  sheet6Rows.push(['RESUMEN AGRUPADO POR TASA']);
  sheet6Rows.push(['Tasa (Bs./USD)', 'Días', 'Vendido USD', 'Vendido Bs.', 'Cobrado USD', 'Cobrado Bs. (Hist.)', 'Equiv. Hoy Bs.', 'Dif. vs Hoy Bs.', 'Gastado USD', 'Gastado Bs.']);
  for (const t of rateReport.byRateTier) {
    sheet6Rows.push([
      t.tasa,
      t.fechasCount,
      t.vendidoUsd,
      t.vendidoBs,
      t.cobradoUsd,
      t.cobradoBs,
      t.cobradoEquivHoyBs,
      t.diferenciaVsHoyBs,
      t.gastadoUsd,
      t.gastadoBs
    ]);
  }
  const ws6 = XLSX.utils.aoa_to_sheet(sheet6Rows);
  XLSX.utils.book_append_sheet(wb, ws6, 'Reporte por Tasas');

  const filename = `Avicola_La_Costa_Reporte_${getTodayISO()}.xlsx`;
  XLSX.writeFile(wb, filename);
  showToast(`Excel descargado: ${filename}`);
}

export function exportSummaryCSV(state) {
  const { productions = [], sales = [], expenses = [] } = state;
  const rows = [
    ['TipoRegistro', 'Fecha', 'Detalle', 'Categoria_o_Tipo', 'Cantidad_o_Cartones', 'MontoUSD', 'TasaBCV', 'MontoBs', 'Estado']
  ];

  for (const p of productions) {
    const cart = EGG_TYPES.reduce((s, t) => s + (Number(p?.totalCartonesPorTipo?.[t]) || 0), 0);
    rows.push(['Produccion', p.fecha, p.galponNombre || p.galponId, 'Huevos', cart, p.totalHuevos || 0, '', '', `${Number(p.porcentajePostura || 0).toFixed(1)}%`]);
  }
  for (const s of sales) {
    const rInfo = getSaleRateInfo(s, state);
    rows.push(['Venta', s.fecha, s.clienteNombre || '', (Array.isArray(s.items) && s.items.length > 1) ? formatSaleItemsSummary(s) : s.tipoHuevo, s.totalCartones || 0, s.totalVenta || 0, rInfo.tasaVenta || '', rInfo.totalBsVenta || '', s.estado]);
  }
  for (const e of expenses) {
    const eRate = getExpenseRateInfo(e, state);
    rows.push(['Gasto', e.fecha, e.descripcion || '', e.categoria, e.cantidad || 1, e.total || 0, eRate.tasa || '', eRate.totalBs || '', 'Pagado']);
  }

  const csv = rows
    .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\r\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `Avicola_La_Costa_Respaldo_${getTodayISO()}.csv`);
  showToast('Archivo CSV descargado');
}

export function exportJsonBackup(state) {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'Granja Avicola La Costa PWA',
    settings: state.settings,
    productions: state.productions,
    sales: state.sales,
    clients: state.clients,
    expenses: state.expenses,
    mortalities: state.mortalities || [],
    feedConsumptions: state.feedConsumptions || [],
    losses: state.losses || [],
    orders: state.orders || [],
    paymentReports: state.paymentReports || [],
    rateHistory: state.rateHistory || [],
    auditLogs: state.auditLogs || []
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `Avicola_La_Costa_Respaldo_${getTodayISO()}.json`);
  showToast('Respaldo JSON descargado');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 200);
}
