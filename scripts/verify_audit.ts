import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {BD18_INVARIANTS, DEFAULT_CONFIG, DEFAULT_CRITERIOS, SEMANAS_OFICIALES} from '../src/data/verifiedSources';
import {AvanceEvento} from '../src/types/domain';
import {sha256Hex} from '../src/utils/auth';
import {
  calcularAcumuladoSedeArea,
  calcularCalificacionEvaluacion,
  calcularEstadoSemanaSede,
  deduplicarEventosAvance,
  normalizarTextoClave,
} from '../src/utils/calculations';
import {parseBdiedTextCsv} from '../src/utils/importers';
import {SHEET_NAMES_13} from '../src/utils/sheetsWorkbook';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`FALLA: ${msg}`);
}

async function main() {
  const realCsvPath = path.resolve(process.cwd(), 'public/assets/aistudio/bdied_dceae954');
  const xlsxPath = path.resolve(process.cwd(), 'public/estructura_google_sheet_13_pestanas.xlsx');

  const csvText = fs.readFileSync(realCsvPath, 'utf8');
  const res = parseBdiedTextCsv(csvText);

  // T1: 532 filas, 76 sedes, 7 filas/sede, 45 instituciones, KENNEDY, ORD_SEDE exactos
  assert(res.validacion.totalFilas === 532, 'T1 filas');
  assert(res.validacion.totalSedes === 76, 'T1 sedes');
  assert(res.validacion.filasPorSedeOk, 'T1 7 filas por sede');
  assert(res.validacion.totalInstituciones === 45, 'T1 instituciones');
  assert(res.validacion.todasKennedy, 'T1 todas KENNEDY');
  for (const [ord, espSedes] of Object.entries(BD18_INVARIANTS.ORD_SEDE_SEDES)) {
    assert(res.validacion.ordSedeConteo[ord]?.sedes === espSedes, `T1 ORD_SEDE ${ord} sedes`);
    assert(
      res.validacion.ordSedeConteo[ord]?.filas === BD18_INVARIANTS.ORD_SEDE_FILAS[ord],
      `T1 ORD_SEDE ${ord} filas`
    );
  }
  console.log('PASA T1 (archivo real bdied_dceae954): 532 filas, 76 sedes, 7/sede, 45 inst, KENNEDY, ORD_SEDE A/B/C/D.');

  // T2: Suma CANTIDAD = 6159 y por categoría
  assert(res.validacion.sumaCantidadTotal === 6159, 'T2 total 6159');
  for (const [cat, esp] of Object.entries(BD18_INVARIANTS.SUMA_POR_CATEGORIA)) {
    assert(res.validacion.sumaPorCategoria[normalizarTextoClave(cat)] === esp, `T2 ${cat}`);
  }
  console.log('PASA T2: suma CANTIDAD = 6159 y subtotales exactos por las 7 categorías.');

  // T3: 61 filas aplica = FALSE
  assert(res.validacion.filasNoAplica === 61, 'T3 aplica=FALSE');
  console.log('PASA T3: 61 filas con aplica = FALSE.');

  // T4: ID 523 comedor aparece en alertas sin corregir m2
  const anom523 = res.validacion.anomalias.find((a) => a.id_sede === 523 && a.area === 'COMEDOR');
  assert(Boolean(anom523), 'T4 anomalía ID 523');
  const inv523 = res.inventario.find((i) => i.id_sede === 523 && i.area === 'COMEDOR');
  assert(inv523?.cantidad === 1 && inv523?.m2_promedio === 0, 'T4 conserva m2=0');
  console.log(`PASA T4: anomalía ID 523 detectada sin auto-corregir (${anom523?.detalle}).`);

  // T5: SEMANAS = 7 filas exactas
  assert(
    SEMANAS_OFICIALES.length === 7 &&
      SEMANAS_OFICIALES[0].fecha_inicio === '2026-12-01' &&
      SEMANAS_OFICIALES[6].fecha_fin === '2027-01-16' &&
      SEMANAS_OFICIALES[6].actividad === 'Repaso',
    'T5 semanas'
  );
  console.log('PASA T5: SEMANAS contiene las 7 filas oficiales.');

  // T7: Suma metas semanales = CANTIDAD exacta por sede y categoría con aplica=TRUE
  const invBySedeCat = new Map<string, number>();
  for (const i of res.inventario) {
    if (i.aplica) invBySedeCat.set(`${i.id_sede}|${i.area}`, i.cantidad);
  }
  const metasSumBySedeCat = new Map<string, number>();
  let sumaTotalMetas = 0;
  for (const m of res.metasPropuestas) {
    assert(!m.validada, 'T7 validada debe iniciar FALSE');
    const k = `${m.id_sede}|${m.area}`;
    metasSumBySedeCat.set(k, (metasSumBySedeCat.get(k) || 0) + m.meta_cantidad);
    sumaTotalMetas += m.meta_cantidad;
  }
  for (const [k, cant] of invBySedeCat.entries()) {
    assert(metasSumBySedeCat.get(k) === cant, `T7 suma metas != cantidad en ${k}`);
  }
  assert(sumaTotalMetas === 6159, 'T7 suma global metas = 6159');
  console.log(`PASA T7: ${invBySedeCat.size} combinaciones (sede, categoría) suman exactamente su CANTIDAD (total ${sumaTotalMetas}).`);

  // T8: Meta cumplida -> reporte habilitado; no cumplida -> bloqueado; S7 sin meta -> SIN_META_DEFINIDA
  const sedePrueba = res.asignaciones[0].id_sede;
  const metasS2 = res.metasPropuestas.filter((m) => m.id_sede === sedePrueba && (m.semana_id === 'S1' || m.semana_id === 'S2'));
  const eventosCumplenS2: AvanceEvento[] = metasS2.map((m, idx) => ({
    avance_id: `ev-${idx}`,
    id_sede: m.id_sede,
    semana_id: m.semana_id,
    area: m.area,
    cantidad_intervenida: m.meta_cantidad,
    observacion: '',
    usuario: 'SUPERVISOR18',
    device_id: 'd1',
    ts: '2026-12-12T12:00:00Z',
    sincronizado: false,
  }));

  const estCumplida = calcularEstadoSemanaSede({
    id_sede: sedePrueba,
    semana_id: 'S2',
    inventario: res.inventario,
    metas: res.metasPropuestas,
    eventos: eventosCumplenS2,
    config: DEFAULT_CONFIG,
  });
  assert(estCumplida.cumplida && estCumplida.puedeReportar, 'T8 cumplida');

  const estParcial = calcularEstadoSemanaSede({
    id_sede: sedePrueba,
    semana_id: 'S2',
    inventario: res.inventario,
    metas: res.metasPropuestas,
    eventos: eventosCumplenS2.slice(0, 1),
    config: DEFAULT_CONFIG,
  });
  assert(!estParcial.cumplida && !estParcial.puedeReportar, 'T8 bloqueada');

  const estSinMetaS7 = calcularEstadoSemanaSede({
    id_sede: sedePrueba,
    semana_id: 'S7',
    inventario: res.inventario,
    metas: res.metasPropuestas,
    eventos: [],
    config: DEFAULT_CONFIG,
  });
  assert(estSinMetaS7.estado === 'SIN_META_DEFINIDA' && !estSinMetaS7.puedeReportar, 'T8 sin meta S7');
  console.log('PASA T8: CUMPLIDA habilita reporte; parcial bloquea; S7 sin metas = SIN_META_DEFINIDA.');

  // T9: Deduplicación UUID
  const dupEventos = [...eventosCumplenS2, eventosCumplenS2[0]];
  assert(deduplicarEventosAvance(dupEventos).length === eventosCumplenS2.length, 'T9 dedup UUID');
  const acumDedup = calcularAcumuladoSedeArea(dupEventos, sedePrueba, metasS2[0].area, 2);
  const esperadoArea = metasS2
    .filter((m) => m.area === metasS2[0].area)
    .reduce((a, b) => a + b.meta_cantidad, 0);
  assert(acumDedup === esperadoArea, 'T9 acumulado no duplica UUID');
  console.log('PASA T9: deduplicación por UUID conserva conteo exacto.');

  // T11 / Hash PIN
  const h1 = await sha256Hex('2026');
  const h2 = await sha256Hex('9999');
  assert(h1.length === 64 && h1 !== h2, 'T11 SHA-256');
  console.log('PASA T11 (cliente hash): SHA-256 determinístico rechaza PIN distinto.');

  // T12: SUPERVISOR18 ve 21 sedes; 55 INDETERMINADO sin asignar
  const sup18Count = res.asignaciones.filter((a) => a.supervisor_codigo === 'SUPERVISOR18').length;
  const indetAsig = res.asignaciones.filter((a) => a.supervisor_codigo === 'INDETERMINADO').length;
  assert(sup18Count === 21 && indetAsig === 0, 'T12 asignaciones');
  assert(res.validacion.supervisorConteo['INDETERMINADO'] === 55, 'T12 55 indeterminado');
  console.log('PASA T12: SUPERVISOR18 tiene 21 sedes asignadas; 55 INDETERMINADO quedan sin asignar.');

  // RF3 calificación
  const score = calcularCalificacionEvaluacion(
    [
      {eval_id: '1', id_sede: 530, semana_id: 'S1', area: 'AULAS', criterio_id: 'C1', resultado: 'SI', usuario: 'SUPERVISOR18', ts: '1', sincronizado: false},
      {eval_id: '2', id_sede: 530, semana_id: 'S1', area: 'AULAS', criterio_id: 'C2', resultado: 'NA', usuario: 'SUPERVISOR18', ts: '1', sincronizado: false},
      {eval_id: '3', id_sede: 530, semana_id: 'S1', area: 'AULAS', criterio_id: 'C3', resultado: 'NO', usuario: 'SUPERVISOR18', ts: '1', sincronizado: false},
      {eval_id: '4', id_sede: 530, semana_id: 'S1', area: 'AULAS', criterio_id: 'C4', resultado: 'SI', usuario: 'SUPERVISOR18', ts: '1', sincronizado: false},
    ],
    DEFAULT_CRITERIOS
  );
  assert(score.pct === 66.7, 'RF3 66.7%');
  console.log('PASA RF3: calificación ponderada = 66.7%.');

  // Verificación archivo Excel generado con 13 pestañas
  const wbBuf = fs.readFileSync(xlsxPath);
  const wb = XLSX.read(wbBuf, {type: 'buffer'});
  assert(wb.SheetNames.length === 13, '13 pestañas');
  assert(wb.SheetNames.join(',') === SHEET_NAMES_13.join(','), 'Nombres exactos de las 13 pestañas');
  const getRows = (name: string) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], {header: 1});
  assert(getRows('SEDES').length === 2 + 76, 'SEDES: encabezado + fila validación + 76 filas');
  assert(getRows('INVENTARIO_AREAS').length === 2 + 532, 'INVENTARIO_AREAS: encabezado + validación + 532 filas');
  assert(getRows('SEMANAS').length === 2 + 7, 'SEMANAS: encabezado + validación + 7 filas');
  assert(getRows('CRITERIOS').length === 2 + 4, 'CRITERIOS: encabezado + validación + 4 filas');
  assert(getRows('ASIGNACION_SEDES').length === 2 + 21, 'ASIGNACION_SEDES: encabezado + validación + 21 filas');
  assert(String(getRows('AVANCE')[1][0]).startsWith('VALIDACION_REGLA'), 'AVANCE fila 2 validación');
  console.log('PASA XLSX 13 pestañas: estructura, encabezados, fila de validación y conteos verificados.');
}

main();
