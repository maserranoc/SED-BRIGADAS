const MESES_ES: Record<string, string> = {
  ene: '01',
  feb: '02',
  mar: '03',
  abr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  ago: '08',
  sep: '09',
  set: '09',
  oct: '10',
  nov: '11',
  dic: '12',
};

// getUTCDay(): 0=Dom, 1=Lun, 2=Mar, 3=Mié, 4=Jue, 5=Vie, 6=Sáb
const DIAS_POR_INDEX: Record<number, string[]> = {
  0: ['dom', 'domingo'],
  1: ['lun', 'lunes'],
  2: ['mar', 'martes'],
  3: ['mie', 'mié', 'miercoles', 'miércoles'],
  4: ['jue', 'jueves'],
  5: ['vie', 'viernes'],
  6: ['sab', 'sáb', 'sabado', 'sábado'],
};

const NOMBRE_DIA_OFICIAL: Record<number, string> = {
  0: 'Dom',
  1: 'Lun',
  2: 'Mar',
  3: 'Mié',
  4: 'Jue',
  5: 'Vie',
  6: 'Sáb',
};

function normalizarTexto(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export interface ParsedFechaResult {
  fecha_iso: string | null;
  alerta: string | null;
}

/**
 * Convierte texto ej. "Mar 01/Dic/2026" -> { fecha_iso: "2026-12-01", alerta: null }.
 * Valida que el día de la semana coincida con la fecha real del calendario.
 * Si NO coincide, reporta la alerta y NO corrige la fecha ni el texto.
 */
export function parseFechaTextoOriginal(fechaTexto: string): ParsedFechaResult {
  const clean = (fechaTexto || '').trim();
  if (!clean) {
    return {fecha_iso: null, alerta: 'Fecha vacía en registro fuente.'};
  }

  // Formato esperado: "[Dia] DD/Mes/YYYY" o "DD/Mes/YYYY"
  const match = clean.match(/^(?:([A-Za-zÁÉÍÓÚáéíóúñÑ]+)\s+)?(\d{1,2})\/([A-Za-zÁÉÍÓÚáéíóú]+)\/(\d{4})$/);
  if (!match) {
    return {
      fecha_iso: null,
      alerta: `Formato de fecha no estándar ("${clean}"). Requiere revisión manual.`,
    };
  }

  const [, diaTextoRaw, diaNumRaw, mesTextoRaw, anioRaw] = match;
  const mesKey = normalizarTexto(mesTextoRaw).slice(0, 3);
  const mesNum = MESES_ES[mesKey];
  if (!mesNum) {
    return {
      fecha_iso: null,
      alerta: `Mes no reconocido en "${clean}".`,
    };
  }

  const anio = parseInt(anioRaw, 10);
  const mes = parseInt(mesNum, 10);
  const dia = parseInt(diaNumRaw, 10);

  const fechaUtc = new Date(Date.UTC(anio, mes - 1, dia));
  const esFechaValida =
    fechaUtc.getUTCFullYear() === anio &&
    fechaUtc.getUTCMonth() === mes - 1 &&
    fechaUtc.getUTCDate() === dia;

  if (!esFechaValida) {
    return {
      fecha_iso: null,
      alerta: `Fecha de calendario inexistente en "${clean}".`,
    };
  }

  const mm = String(mes).padStart(2, '0');
  const dd = String(dia).padStart(2, '0');
  const fecha_iso = `${anio}-${mm}-${dd}`;

  if (diaTextoRaw) {
    const diaNorm = normalizarTexto(diaTextoRaw);
    const utcDay = fechaUtc.getUTCDay();
    const esperados = DIAS_POR_INDEX[utcDay] || [];
    const coincide = esperados.some((e) => normalizarTexto(e) === diaNorm);
    if (!coincide) {
      return {
        fecha_iso,
        alerta: `Discrepancia de día de semana: texto indica "${diaTextoRaw}" pero ${fecha_iso} corresponde a ${NOMBRE_DIA_OFICIAL[utcDay]}. No corregida automáticamente.`,
      };
    }
  }

  return {fecha_iso, alerta: null};
}

export function parseFranjaHoraria(horaTexto: string): {hora_inicio: string; hora_fin: string} {
  const clean = (horaTexto || '').trim();
  if (!clean) return {hora_inicio: 'NO_DETERMINADO', hora_fin: 'NO_DETERMINADO'};
  const parts = clean.split(/\s*[-–—a]\s*/i);
  if (parts.length >= 2) {
    return {
      hora_inicio: parts[0].trim() || 'NO_DETERMINADO',
      hora_fin: parts[1].trim() || 'NO_DETERMINADO',
    };
  }
  return {hora_inicio: clean, hora_fin: 'NO_DETERMINADO'};
}

/**
 * Obtiene la fecha actual YYYY-MM-DD en la zona horaria America/Bogota.
 */
export function getHoyBogotaISO(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}
