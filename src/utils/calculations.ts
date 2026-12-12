import {
  DEFAULT_CONFIG,
  SEMANAS_OFICIALES,
  VENTANAS_PRIORIDAD_BASE,
} from '../data/verifiedSources';
import {
  AppConfig,
  AvanceEvento,
  CriterioEvaluacion,
  EstadoSemanaSede,
  EvaluacionItem,
  InventarioArea,
  MetaSemanal,
  Sede,
  SemanaPlan,
  VentanaPrioridad,
} from '../types/domain';
import {getHoyBogotaISO} from './dateParser';

export function normalizarTextoClave(s: string): string {
  return (s || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export function encontrarVentanaParaPrioridad(
  prioridadTexto: string,
  ventanas: VentanaPrioridad[] = VENTANAS_PRIORIDAD_BASE
): VentanaPrioridad {
  const norm = normalizarTextoClave(prioridadTexto);
  const exact = ventanas.find((v) => normalizarTextoClave(v.prioridad_texto) === norm);
  if (exact) return exact;
  if (norm.startsWith('ALTA')) {
    return ventanas.find((v) => v.prioridad_texto.startsWith('ALTA')) || ventanas[0];
  }
  if (norm.startsWith('MEDIA')) {
    return ventanas.find((v) => v.prioridad_texto.startsWith('MEDIA')) || ventanas[1];
  }
  return ventanas.find((v) => v.prioridad_texto === 'BAJA') || ventanas[2];
}

/**
 * Genera metas semanales enteras propuestas para cada fila de INVENTARIO_AREAS con aplica = TRUE.
 * Garantía matemática (T7): suma(meta_cantidad) = CANTIDAD exacta por sede y categoría.
 * Semana 7 (Repaso) NO genera metas de áreas.
 */
export function generarMetasSemanalesPropuesta(
  inventario: InventarioArea[],
  ventanas: VentanaPrioridad[] = VENTANAS_PRIORIDAD_BASE
): MetaSemanal[] {
  const metas: MetaSemanal[] = [];

  for (const item of inventario) {
    if (!item.aplica || item.cantidad <= 0) continue;

    const ventana = encontrarVentanaParaPrioridad(item.prioridad_texto, ventanas);
    const semInicio = Math.max(1, Math.min(6, ventana.semana_inicio));
    const semFin = Math.max(semInicio, Math.min(6, ventana.semana_fin));
    const n = semFin - semInicio + 1;
    const base = Math.floor(item.cantidad / n);
    const rem = item.cantidad % n;

    for (let k = 0; k < n; k++) {
      const semNum = semInicio + k;
      const meta_cantidad = base + (k < rem ? 1 : 0);
      metas.push({
        id_sede: item.id_sede,
        semana_id: `S${semNum}`,
        area: item.area,
        meta_cantidad,
        origen: ventana.origen === 'ARCHIVO' ? 'PROPUESTA' : ventana.origen,
        validada: false, // Siempre PROPUESTA hasta validación explícita del cliente (E1)
      });
    }
  }

  return metas;
}

/**
 * Acumulado de avance válido por (id_sede, area) y hasta cada semana.
 * Deduplica por avance_id para garantizar idempotencia (T9).
 */
export function deduplicarEventosAvance(eventos: AvanceEvento[]): AvanceEvento[] {
  const map = new Map<string, AvanceEvento>();
  for (const ev of eventos) {
    map.set(ev.avance_id, ev);
  }
  return Array.from(map.values());
}

export function semanaIndex(semanaId: string): number {
  const m = String(semanaId).match(/([1-7])/);
  return m ? Number(m[1]) : 0;
}

export function calcularAcumuladoSedeArea(
  eventos: AvanceEvento[],
  idSede: number,
  area: string,
  hastaSemanaNum = 7
): number {
  const unique = deduplicarEventosAvance(eventos);
  let total = 0;
  for (const ev of unique) {
    if (ev.id_sede !== idSede) continue;
    if (normalizarTextoClave(ev.area) !== normalizarTextoClave(area)) continue;
    if (semanaIndex(ev.semana_id) <= hastaSemanaNum) {
      total += Number(ev.cantidad_intervenida) || 0;
    }
  }
  return total;
}

/**
 * Evalúa el cumplimiento de una sede en una semana específica según RF4 y T8.
 * cumplimiento = sum(min(acumulado, meta_acumulada)) / sum(meta_acumulada)
 * sobre las categorías con meta_acumulada > 0 hasta esa semana.
 */
export function calcularEstadoSemanaSede(params: {
  id_sede: number;
  semana_id: string;
  inventario: InventarioArea[];
  metas: MetaSemanal[];
  eventos: AvanceEvento[];
  config?: AppConfig;
  habilitadaManualS7?: boolean;
}): EstadoSemanaSede {
  const {
    id_sede,
    semana_id,
    inventario,
    metas,
    eventos,
    config = DEFAULT_CONFIG,
    habilitadaManualS7 = false,
  } = params;

  if (semana_id === 'S7') {
    return {
      id_sede,
      semana_id,
      metaAcumuladaTotal: 0,
      acumuladoLimitado: 0,
      pctCumplimiento: 0,
      estado: 'SIN_META_DEFINIDA',
      cumplida: false,
      habilitadaManualS7,
      puedeReportar: habilitadaManualS7,
    };
  }

  const semNum = semanaIndex(semana_id);
  const invSede = inventario.filter((i) => i.id_sede === id_sede && i.aplica);
  const metasSede = metas.filter((m) => m.id_sede === id_sede);

  let metaAcumuladaTotal = 0;
  let acumuladoLimitado = 0;

  for (const cat of invSede) {
    const metaCatAcum = metasSede
      .filter(
        (m) =>
          normalizarTextoClave(m.area) === normalizarTextoClave(cat.area) &&
          semanaIndex(m.semana_id) <= semNum
      )
      .reduce((acc, m) => acc + m.meta_cantidad, 0);

    if (metaCatAcum <= 0) continue;

    const acumCat = calcularAcumuladoSedeArea(eventos, id_sede, cat.area, semNum);
    metaAcumuladaTotal += metaCatAcum;
    acumuladoLimitado += Math.min(acumCat, metaCatAcum);
  }

  if (metaAcumuladaTotal <= 0) {
    const esS7 = semana_id === 'S7';
    return {
      id_sede,
      semana_id,
      metaAcumuladaTotal: 0,
      acumuladoLimitado: 0,
      pctCumplimiento: 0,
      estado: 'SIN_META_DEFINIDA',
      cumplida: false,
      habilitadaManualS7: esS7 && habilitadaManualS7,
      puedeReportar: esS7 && habilitadaManualS7,
    };
  }

  const pctCumplimiento = Math.round((acumuladoLimitado / metaAcumuladaTotal) * 1000) / 10;
  const cumplida = pctCumplimiento >= config.umbral_semana_pct;

  return {
    id_sede,
    semana_id,
    metaAcumuladaTotal,
    acumuladoLimitado,
    pctCumplimiento,
    estado: cumplida ? 'CUMPLIDA' : 'EN_PROGRESO',
    cumplida,
    habilitadaManualS7: false,
    puedeReportar: cumplida,
  };
}

/**
 * Calificación RF3: suma(peso * SI) / suma(peso aplicables donde resultado != NA)
 */
export function calcularCalificacionEvaluacion(
  evaluaciones: EvaluacionItem[],
  criterios: CriterioEvaluacion[]
): {pct: number | null; aplicables: number} {
  const critMap = new Map(criterios.map((c) => [c.criterio_id, c]));
  // Última evaluación por (id_sede, semana_id, area, criterio_id)
  const latest = new Map<string, EvaluacionItem>();
  for (const ev of evaluaciones) {
    const k = `${ev.id_sede}|${ev.semana_id}|${ev.area}|${ev.criterio_id}`;
    const prev = latest.get(k);
    const prevTs = prev ? prev.server_ts || prev.ts : '';
    const curTs = ev.server_ts || ev.ts;
    if (!prev || curTs >= prevTs) {
      latest.set(k, ev);
    }
  }

  let siPeso = 0;
  let totalPeso = 0;
  let aplicables = 0;
  for (const ev of latest.values()) {
    const c = critMap.get(ev.criterio_id);
    if (!c || !c.activo || ev.resultado === 'NA') continue;
    aplicables++;
    totalPeso += c.peso;
    if (ev.resultado === 'SI') siPeso += c.peso;
  }

  if (totalPeso <= 0) return {pct: null, aplicables};
  return {pct: Math.round((siPeso / totalPeso) * 1000) / 10, aplicables};
}

export function obtenerSemanaActualPorFecha(
  semanas: SemanaPlan[] = SEMANAS_OFICIALES,
  hoyOverride?: string
): string {
  const hoy = hoyOverride || getHoyBogotaISO();
  for (const s of semanas) {
    if (hoy >= s.fecha_inicio && hoy <= s.fecha_fin) {
      return s.semana_id;
    }
  }
  if (hoy < semanas[0].fecha_inicio) return 'S1';
  return 'S7';
}

export interface SupervisorDashboardMetrics {
  totalSedesAsignadas: number;
  totalAreasAsignadas: number;
  areasIntervenidas: number;
  pctAvanceTotal: number;
  sedesCumplidasSemanaActual: number;
  semanaActualId: string;
  calificacionPromedioPct: number | null;
  sedesSinAvance: Sede[];
  sedesBajoMetaAFecha: Array<{sede: Sede; pct: number; faltante: number}>;
  avancePorCategoria: Array<{area: string; intervenidas: number; total: number; pct: number}>;
  avancePorSemana: Array<{semana: SemanaPlan; intervenidasSemana: number; metaSemana: number; fotos: number}>;
  rankingSedes: Array<{sede: Sede; intervenidas: number; total: number; pct: number}>;
}

export function calcularMetricasSupervisor(params: {
  sedesSupervisor: Sede[];
  inventario: InventarioArea[];
  metas: MetaSemanal[];
  eventos: AvanceEvento[];
  evaluaciones: EvaluacionItem[];
  criterios: CriterioEvaluacion[];
  fotosCountBySemana: Record<string, number>;
  config: AppConfig;
  hoyOverride?: string;
}): SupervisorDashboardMetrics {
  const {
    sedesSupervisor,
    inventario,
    metas,
    eventos,
    evaluaciones,
    criterios,
    fotosCountBySemana,
    config,
    hoyOverride,
  } = params;

  const sedeIds = new Set(sedesSupervisor.map((s) => s.id_sede));
  const invSup = inventario.filter((i) => sedeIds.has(i.id_sede) && i.aplica);
  const eventosSup = deduplicarEventosAvance(eventos).filter((e) => sedeIds.has(e.id_sede));
  const evalsSup = evaluaciones.filter((e) => sedeIds.has(e.id_sede));

  const totalAreasAsignadas = invSup.reduce((acc, i) => acc + i.cantidad, 0);
  const areasIntervenidas = eventosSup.reduce((acc, e) => acc + e.cantidad_intervenida, 0);
  const pctAvanceTotal =
    totalAreasAsignadas > 0
      ? Math.min(100, Math.round((areasIntervenidas / totalAreasAsignadas) * 1000) / 10)
      : 0;

  const semanaActualId = obtenerSemanaActualPorFecha(SEMANAS_OFICIALES, hoyOverride);
  let sedesCumplidasSemanaActual = 0;
  const sedesSinAvance: Sede[] = [];
  const sedesBajoMetaAFecha: Array<{sede: Sede; pct: number; faltante: number}> = [];
  const rankingSedes: Array<{sede: Sede; intervenidas: number; total: number; pct: number}> = [];

  for (const sede of sedesSupervisor) {
    const invSede = invSup.filter((i) => i.id_sede === sede.id_sede);
    const totalSede = invSede.reduce((a, b) => a + b.cantidad, 0);
    const intervSede = eventosSup
      .filter((e) => e.id_sede === sede.id_sede)
      .reduce((a, b) => a + b.cantidad_intervenida, 0);

    if (intervSede === 0 && totalSede > 0) {
      sedesSinAvance.push(sede);
    }

    const pctSede = totalSede > 0 ? Math.min(100, Math.round((intervSede / totalSede) * 1000) / 10) : 0;
    rankingSedes.push({sede, intervenidas: intervSede, total: totalSede, pct: pctSede});

    const estSem = calcularEstadoSemanaSede({
      id_sede: sede.id_sede,
      semana_id: semanaActualId,
      inventario,
      metas,
      eventos: eventosSup,
      config,
    });
    if (estSem.cumplida) {
      sedesCumplidasSemanaActual++;
    } else if (estSem.metaAcumuladaTotal > 0 && estSem.acumuladoLimitado < estSem.metaAcumuladaTotal) {
      sedesBajoMetaAFecha.push({
        sede,
        pct: estSem.pctCumplimiento,
        faltante: estSem.metaAcumuladaTotal - estSem.acumuladoLimitado,
      });
    }
  }

  rankingSedes.sort((a, b) => b.pct - a.pct || b.intervenidas - a.intervenidas);

  // Avance por categoría
  const catTotals = new Map<string, {intervenidas: number; total: number}>();
  for (const item of invSup) {
    const prev = catTotals.get(item.area) || {intervenidas: 0, total: 0};
    prev.total += item.cantidad;
    catTotals.set(item.area, prev);
  }
  for (const ev of eventosSup) {
    const prev = catTotals.get(ev.area) || {intervenidas: 0, total: 0};
    prev.intervenidas += ev.cantidad_intervenida;
    catTotals.set(ev.area, prev);
  }
  const avancePorCategoria = Array.from(catTotals.entries()).map(([area, v]) => ({
    area,
    intervenidas: v.intervenidas,
    total: v.total,
    pct: v.total > 0 ? Math.min(100, Math.round((v.intervenidas / v.total) * 1000) / 10) : 0,
  }));

  // Avance por semana (7 semanas de C)
  const avancePorSemana = SEMANAS_OFICIALES.map((sem) => {
    const intervSem = eventosSup
      .filter((e) => e.semana_id === sem.semana_id)
      .reduce((a, b) => a + b.cantidad_intervenida, 0);
    const metaSem = metas
      .filter((m) => sedeIds.has(m.id_sede) && m.semana_id === sem.semana_id)
      .reduce((a, b) => a + b.meta_cantidad, 0);
    return {
      semana: sem,
      intervenidasSemana: intervSem,
      metaSemana: metaSem,
      fotos: fotosCountBySemana[sem.semana_id] || 0,
    };
  });

  const evalRes = calcularCalificacionEvaluacion(evalsSup, criterios);

  return {
    totalSedesAsignadas: sedesSupervisor.length,
    totalAreasAsignadas,
    areasIntervenidas,
    pctAvanceTotal,
    sedesCumplidasSemanaActual,
    semanaActualId,
    calificacionPromedioPct: evalRes.pct,
    sedesSinAvance,
    sedesBajoMetaAFecha,
    avancePorCategoria,
    avancePorSemana,
    rankingSedes,
  };
}
