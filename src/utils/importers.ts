import * as XLSX from 'xlsx';
import {BD18_INVARIANTS} from '../data/verifiedSources';
import {
  AsignacionSede,
  InventarioArea,
  MetaSemanal,
  Sede,
  ValidacionBd18,
} from '../types/domain';
import {generarMetasSemanalesPropuesta, normalizarTextoClave} from './calculations';

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function getField(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const found = keys.find((k) => normalizeHeader(k) === cand);
    if (found && row[found] !== undefined && row[found] !== null) {
      return String(row[found]).trim();
    }
  }
  return '';
}

export interface Bd18ImportResult {
  sedes: Sede[];
  inventario: InventarioArea[];
  metasPropuestas: MetaSemanal[];
  asignaciones: AsignacionSede[];
  validacion: ValidacionBd18;
}

export function validarBd18(sedes: Sede[], inventario: InventarioArea[]): ValidacionBd18 {
  const totalFilas = inventario.length;
  const totalSedes = sedes.length;
  const institucionesSet = new Set(sedes.map((s) => normalizarTextoClave(s.institucion)));
  const totalInstituciones = institucionesSet.size;
  const todasKennedy = sedes.every(
    (s) => normalizarTextoClave(s.localidad) === BD18_INVARIANTS.LOCALIDAD_ESPERADA
  );

  // Filas por sede
  const filasPorSedeMap = new Map<number, number>();
  for (const item of inventario) {
    filasPorSedeMap.set(item.id_sede, (filasPorSedeMap.get(item.id_sede) || 0) + 1);
  }
  const filasPorSedeOk =
    totalSedes > 0 &&
    Array.from(filasPorSedeMap.values()).every((cnt) => cnt === BD18_INVARIANTS.FILAS_POR_SEDE);

  // Conteo ORD_SEDE
  const ordSedeConteo: Record<string, {filas: number; sedes: number}> = {};
  for (const s of sedes) {
    const ord = normalizarTextoClave(s.ord_sede);
    if (!ordSedeConteo[ord]) ordSedeConteo[ord] = {filas: 0, sedes: 0};
    ordSedeConteo[ord].sedes += 1;
    ordSedeConteo[ord].filas += filasPorSedeMap.get(s.id_sede) || 0;
  }

  // Conteo SUPERVISOR
  const supervisorConteo: Record<string, number> = {};
  for (const s of sedes) {
    const sup = normalizarTextoClave(s.supervisor_codigo) || 'INDETERMINADO';
    supervisorConteo[sup] = (supervisorConteo[sup] || 0) + 1;
  }

  // Sumas de cantidad y anomalías
  let sumaCantidadTotal = 0;
  const sumaPorCategoria: Record<string, number> = {};
  let filasNoAplica = 0;
  const anomalias: ValidacionBd18['anomalias'] = [];
  const sedeMap = new Map(sedes.map((s) => [s.id_sede, s]));

  for (const item of inventario) {
    sumaCantidadTotal += item.cantidad;
    const catKey = normalizarTextoClave(item.area);
    sumaPorCategoria[catKey] = (sumaPorCategoria[catKey] || 0) + item.cantidad;
    if (!item.aplica) {
      filasNoAplica += 1;
    }
    if (item.cantidad > 0 && item.m2_promedio === 0) {
      const sedeObj = sedeMap.get(item.id_sede);
      anomalias.push({
        id_sede: item.id_sede,
        institucion: sedeObj?.institucion || 'NO_DETERMINADO',
        area: item.area,
        detalle: `CANTIDAD=${item.cantidad} con METROS CUADRADO PROMEDIO=0 (no corregida).`,
      });
    }
  }

  const errores: string[] = [];
  if (totalFilas !== BD18_INVARIANTS.TOTAL_FILAS) {
    errores.push(`T1: esperadas ${BD18_INVARIANTS.TOTAL_FILAS} filas, obtenidas ${totalFilas}.`);
  }
  if (totalSedes !== BD18_INVARIANTS.TOTAL_SEDES) {
    errores.push(`T1: esperadas ${BD18_INVARIANTS.TOTAL_SEDES} sedes, obtenidas ${totalSedes}.`);
  }
  if (!filasPorSedeOk) {
    errores.push(`T1: no todas las sedes tienen ${BD18_INVARIANTS.FILAS_POR_SEDE} filas.`);
  }
  if (totalInstituciones !== BD18_INVARIANTS.TOTAL_INSTITUCIONES) {
    errores.push(
      `T1: esperadas ${BD18_INVARIANTS.TOTAL_INSTITUCIONES} instituciones, obtenidas ${totalInstituciones}.`
    );
  }
  if (!todasKennedy) {
    errores.push('T1: existen sedes con LOCALIDAD distinta de KENNEDY.');
  }
  if (sumaCantidadTotal !== BD18_INVARIANTS.TOTAL_CANTIDAD) {
    errores.push(
      `T2: suma total de CANTIDAD esperada ${BD18_INVARIANTS.TOTAL_CANTIDAD}, obtenida ${sumaCantidadTotal}.`
    );
  }
  for (const [cat, esperado] of Object.entries(BD18_INVARIANTS.SUMA_POR_CATEGORIA)) {
    const real = sumaPorCategoria[normalizarTextoClave(cat)] || 0;
    if (real !== esperado) {
      errores.push(`T2 (${cat}): esperado ${esperado}, obtenido ${real}.`);
    }
  }
  if (filasNoAplica !== BD18_INVARIANTS.FILAS_CANTIDAD_CERO) {
    errores.push(
      `T3: esperadas ${BD18_INVARIANTS.FILAS_CANTIDAD_CERO} filas con aplica=FALSE, obtenidas ${filasNoAplica}.`
    );
  }

  return {
    totalFilas,
    totalSedes,
    totalInstituciones,
    filasPorSedeOk,
    todasKennedy,
    ordSedeConteo,
    supervisorConteo,
    sumaCantidadTotal,
    sumaPorCategoria,
    filasNoAplica,
    anomalias,
    errores,
    pasaInvariantes: errores.length === 0,
  };
}

export function transformarFilasBd18(rows: Record<string, unknown>[]): Bd18ImportResult {
  const sedesMap = new Map<number, Sede>();
  const inventario: InventarioArea[] = [];

  for (const row of rows) {
    const idStr = getField(row, ['ID']);
    const idSede = Number(idStr);
    if (!idStr || !Number.isFinite(idSede)) continue;

    const localidad = getField(row, ['LOCALIDAD']) || 'NO_DETERMINADO';
    const institucion = getField(row, ['NOMBRE INSTITUCION EDUCATIVA']) || 'NO_DETERMINADO';
    const nombre_sede = getField(row, ['NOMBRE_SEDE']) || 'NO_DETERMINADO';
    const ord_sede = getField(row, ['ORD_SEDE']) || 'NO_DETERMINADO';
    const supervisorRaw = getField(row, ['SUPERVISOR']) || 'INDETERMINADO';

    if (!sedesMap.has(idSede)) {
      sedesMap.set(idSede, {
        id_sede: idSede,
        institucion,
        nombre_sede,
        ord_sede,
        localidad,
        supervisor_codigo: supervisorRaw,
      });
    }

    const grupo = getField(row, ['GRUPO']) || 'NO_DETERMINADO';
    const area = getField(row, ['AREAS']) || 'NO_DETERMINADO';
    const prioridad_texto = getField(row, ['PRIORIDAD']) || 'NO_DETERMINADO';
    const cantidad = Math.max(0, Math.round(Number(getField(row, ['CANTIDAD']).replace(',', '.')) || 0));
    const m2Str = getField(row, ['METROS CUADRADO PROMEDIO']).replace(',', '.');
    const m2_promedio = Number(m2Str) || 0;

    inventario.push({
      id_sede: idSede,
      grupo,
      area, // Copiado tal cual del Excel
      prioridad_texto, // Copiado tal cual del Excel
      cantidad,
      m2_promedio,
      aplica: cantidad > 0,
    });
  }

  const sedes = Array.from(sedesMap.values()).sort((a, b) => a.id_sede - b.id_sede);
  const asignaciones: AsignacionSede[] = sedes
    .filter((s) => normalizarTextoClave(s.supervisor_codigo) !== 'INDETERMINADO' && s.supervisor_codigo !== '')
    .map((s) => ({
      id_sede: s.id_sede,
      supervisor_codigo: s.supervisor_codigo,
      origen: 'EXCEL_BD18',
    }));

  const metasPropuestas = generarMetasSemanalesPropuesta(inventario);
  const validacion = validarBd18(sedes, inventario);

  return {
    sedes,
    inventario,
    metasPropuestas,
    asignaciones,
    validacion,
  };
}

function isSpreadsheetBinary(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // ZIP (.xlsx): 50 4B 03 04 ; OLE2 (.xls): D0 CF 11 E0
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOle = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  return isZip || isOle;
}

export function parseBdiedTextCsv(csvText: string): Bd18ImportResult {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const wb = XLSX.read(cleanText, {type: 'string'});
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('El archivo CSV no contiene datos legibles.');
  }
  const sheet = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {defval: ''});
  if (rows.length === 0) {
    throw new Error('El archivo CSV de BD_18 no contiene filas.');
  }
  return transformarFilasBd18(rows);
}

export function parseBdiedExcelCompleto(buffer: ArrayBuffer, fileName = ''): Bd18ImportResult {
  const bytes = new Uint8Array(buffer);
  const lowerName = fileName.toLowerCase();
  const treatAsCsv = lowerName.endsWith('.csv') || !isSpreadsheetBinary(bytes);

  if (treatAsCsv) {
    const csvText = new TextDecoder('utf-8').decode(bytes);
    return parseBdiedTextCsv(csvText);
  }

  const wb = XLSX.read(buffer, {type: 'array'});
  const sheetName = wb.SheetNames.find((n) => n.trim().toUpperCase() === 'BD_18');
  if (!sheetName) {
    throw new Error(
      `No se encontró la hoja "BD_18" en el archivo Excel. Hojas detectadas: ${wb.SheetNames.join(', ')}`
    );
  }
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {defval: ''});
  if (rows.length === 0) {
    throw new Error('La hoja BD_18 no contiene filas.');
  }
  return transformarFilasBd18(rows);
}
