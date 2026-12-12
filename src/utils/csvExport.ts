import {
  AvanceEvento,
  CriterioEvaluacion,
  EvaluacionItem,
  InventarioArea,
  MetaSemanal,
  Sede,
} from '../types/domain';
import {
  calcularAcumuladoSedeArea,
  calcularCalificacionEvaluacion,
  normalizarTextoClave,
  semanaIndex,
} from './calculations';

function escapeCsv(val: string | number | boolean | null | undefined): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generarCsvSupervisor(params: {
  sedes: Sede[];
  inventario: InventarioArea[];
  metas: MetaSemanal[];
  eventos: AvanceEvento[];
  evaluaciones: EvaluacionItem[];
  criterios: CriterioEvaluacion[];
  semanaId: string;
}): string {
  const {sedes, inventario, metas, eventos, evaluaciones, criterios, semanaId} = params;
  const semNum = semanaIndex(semanaId);

  const headers = [
    'id_sede',
    'institucion',
    'nombre_sede',
    'ord_sede',
    'supervisor_codigo',
    'semana_consulta',
    'area',
    'prioridad_texto',
    'aplica',
    'cantidad_inventario',
    'm2_promedio',
    'meta_acumulada_propuesta',
    'meta_validada',
    'acumulado_intervenido',
    'pct_avance_categoria',
    'calificacion_eval_pct',
  ];

  const lines = [headers.join(',')];

  for (const sede of sedes) {
    const invSede = inventario.filter((i) => i.id_sede === sede.id_sede);
    for (const cat of invSede) {
      const metaAcum = metas
        .filter(
          (m) =>
            m.id_sede === sede.id_sede &&
            normalizarTextoClave(m.area) === normalizarTextoClave(cat.area) &&
            semanaIndex(m.semana_id) <= semNum
        )
        .reduce((a, b) => a + b.meta_cantidad, 0);

      const metaValidada = metas.some(
        (m) =>
          m.id_sede === sede.id_sede &&
          normalizarTextoClave(m.area) === normalizarTextoClave(cat.area) &&
          m.validada
      );

      const acum = cat.aplica
        ? calcularAcumuladoSedeArea(eventos, sede.id_sede, cat.area, semNum)
        : 0;
      const pct = cat.aplica && cat.cantidad > 0 ? Math.round((acum / cat.cantidad) * 1000) / 10 : '';

      const evalCat = evaluaciones.filter(
        (e) =>
          e.id_sede === sede.id_sede &&
          normalizarTextoClave(e.area) === normalizarTextoClave(cat.area) &&
          semanaIndex(e.semana_id) <= semNum
      );
      const calif = calcularCalificacionEvaluacion(evalCat, criterios);

      const row = [
        sede.id_sede,
        sede.institucion,
        sede.nombre_sede,
        sede.ord_sede,
        sede.supervisor_codigo,
        semanaId,
        cat.area,
        cat.prioridad_texto,
        cat.aplica ? 'TRUE' : 'FALSE',
        cat.cantidad,
        cat.m2_promedio,
        metaAcum,
        metaValidada ? 'TRUE' : 'FALSE',
        acum,
        pct,
        calif.pct !== null ? calif.pct : '',
      ].map(escapeCsv);

      lines.push(row.join(','));
    }
  }

  return '\uFEFF' + lines.join('\r\n');
}

export function descargarArchivoTexto(filename: string, content: string, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], {type: mime});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
