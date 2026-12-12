import * as XLSX from 'xlsx';
import {
  DEFAULT_CONFIG,
  DEFAULT_CRITERIOS,
  SEMANAS_OFICIALES,
  VENTANAS_PRIORIDAD_BASE,
} from '../data/verifiedSources';
import {
  AppConfig,
  AsignacionSede,
  AvanceEvento,
  CriterioEvaluacion,
  EvaluacionItem,
  EvidenciaFoto,
  InventarioArea,
  MetaSemanal,
  ReporteSemanal,
  Sede,
  SemanaPlan,
  VentanaPrioridad,
} from '../types/domain';

export const SHEET_NAMES_13 = [
  'CONFIG',
  'SEDES',
  'INVENTARIO_AREAS',
  'SEMANAS',
  'VENTANAS_PRIORIDAD',
  'METAS_SEMANALES',
  'AVANCE',
  'CRITERIOS',
  'EVALUACION',
  'REPORTES_SEMANALES',
  'EVIDENCIAS',
  'USUARIOS',
  'ASIGNACION_SEDES',
] as const;

export interface BuildWorkbookParams {
  config?: AppConfig;
  sedes: Sede[];
  inventario: InventarioArea[];
  semanas?: SemanaPlan[];
  ventanas?: VentanaPrioridad[];
  metas: MetaSemanal[];
  criterios?: CriterioEvaluacion[];
  asignaciones: AsignacionSede[];
  avance?: AvanceEvento[];
  evaluaciones?: EvaluacionItem[];
  reportes?: ReporteSemanal[];
  evidencias?: EvidenciaFoto[];
}

function makeSheet(
  headers: string[],
  validationRow: string[],
  dataRows: Array<Array<string | number | boolean>>,
  colWidths: number[]
): XLSX.WorkSheet {
  const aoa: Array<Array<string | number | boolean>> = [headers, validationRow, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = colWidths.map((wch) => ({wch}));
  return ws;
}

export function buildGoogleSheet13Workbook(params: BuildWorkbookParams): XLSX.WorkBook {
  const cfg = params.config || DEFAULT_CONFIG;
  const semanas = params.semanas && params.semanas.length > 0 ? params.semanas : SEMANAS_OFICIALES;
  const ventanas =
    params.ventanas && params.ventanas.length > 0 ? params.ventanas : VENTANAS_PRIORIDAD_BASE;
  const criterios =
    params.criterios && params.criterios.length > 0 ? params.criterios : DEFAULT_CRITERIOS;

  const wb = XLSX.utils.book_new();

  // 1. CONFIG
  const cfgRows: Array<[string, string | number]> = [
    ['token_servidor', 'GENERAR_CON_inicializarHojas_EN_APPS_SCRIPT'],
    ['drive_folder_id', cfg.drive_folder_id || 'REEMPLAZAR_CON_ID_CARPETA_DRIVE'],
    ['fecha_inicio', cfg.fecha_inicio],
    ['fecha_fin', cfg.fecha_fin],
    ['festivos', cfg.festivos.join(', ')],
    ['umbral_semana_pct', String(cfg.umbral_semana_pct)],
    ['min_fotos_semana', String(cfg.min_fotos_semana)],
    ['max_fotos_semana', String(cfg.max_fotos_semana)],
    ['foto_lado_max_px', String(cfg.foto_lado_max_px)],
    ['foto_calidad_jpeg', String(cfg.foto_calidad_jpeg)],
    ['zona_horaria', cfg.zona_horaria],
  ];
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['clave', 'valor'],
      [
        'VALIDACION_REGLA: clave única',
        'Valor editable (token_servidor se genera en Apps Script inicializarHojas)',
      ],
      cfgRows,
      [26, 52]
    ),
    'CONFIG'
  );

  // 2. SEDES (76 filas)
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['id_sede', 'institucion', 'nombre_sede', 'ord_sede', 'localidad', 'supervisor_codigo'],
      [
        'VALIDACION_REGLA: entero único (76 sedes)',
        'Institución BD_18',
        'Nombre sede',
        'A|B|C|D',
        'KENNEDY',
        'Código supervisor o INDETERMINADO',
      ],
      params.sedes.map((s) => [
        s.id_sede,
        s.institucion,
        s.nombre_sede,
        s.ord_sede,
        s.localidad,
        s.supervisor_codigo,
      ]),
      [12, 42, 32, 12, 14, 22]
    ),
    'SEDES'
  );

  // 3. INVENTARIO_AREAS (532 filas)
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['id_sede', 'grupo', 'area', 'prioridad_texto', 'cantidad', 'm2_promedio', 'aplica'],
      [
        'VALIDACION_REGLA: id_sede válido (532 filas)',
        'Grupo BD_18',
        '7 categorías fijas',
        'Prioridad tal cual Excel',
        'Entero >= 0',
        'Número >= 0',
        'TRUE|FALSE (FALSE si cantidad=0)',
      ],
      params.inventario.map((i) => [
        i.id_sede,
        i.grupo,
        i.area,
        i.prioridad_texto,
        i.cantidad,
        i.m2_promedio,
        Boolean(i.aplica),
      ]),
      [12, 36, 22, 24, 12, 14, 12]
    ),
    'INVENTARIO_AREAS'
  );

  // 4. SEMANAS (7 filas oficiales)
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['semana_id', 'etiqueta', 'fecha_inicio', 'fecha_fin', 'actividad'],
      [
        'VALIDACION_REGLA: S1..S7',
        'dd/mm/aaaa - dd/mm/aaaa',
        'YYYY-MM-DD',
        'YYYY-MM-DD',
        'Brigadas|Repaso',
      ],
      semanas.map((s) => [s.semana_id, s.etiqueta, s.fecha_inicio, s.fecha_fin, s.actividad]),
      [14, 28, 16, 16, 14]
    ),
    'SEMANAS'
  );

  // 5. VENTANAS_PRIORIDAD
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['prioridad_texto', 'semana_inicio', 'semana_fin', 'origen', 'validada'],
      [
        'VALIDACION_REGLA: texto prioridad',
        'Entero 1..6',
        'Entero 1..6',
        'ARCHIVO|PROPUESTA',
        'TRUE|FALSE',
      ],
      ventanas.map((v) => [
        v.prioridad_texto,
        v.semana_inicio,
        v.semana_fin,
        v.origen,
        Boolean(v.validada),
      ]),
      [26, 16, 14, 16, 12]
    ),
    'VENTANAS_PRIORIDAD'
  );

  // 6. METAS_SEMANALES (PROPUESTA – validar)
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['id_sede', 'semana_id', 'area', 'meta_cantidad', 'origen', 'validada'],
      [
        'VALIDACION_REGLA: id_sede válido',
        'S1..S6',
        'Categoría con aplica=TRUE',
        'Entero >= 0 (suma = CANTIDAD)',
        'PROPUESTA|ARCHIVO',
        'TRUE|FALSE',
      ],
      params.metas.map((m) => [
        m.id_sede,
        m.semana_id,
        m.area,
        m.meta_cantidad,
        m.origen,
        Boolean(m.validada),
      ]),
      [12, 12, 22, 16, 16, 12]
    ),
    'METAS_SEMANALES'
  );

  // 7. AVANCE
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      [
        'avance_id',
        'id_sede',
        'semana_id',
        'area',
        'cantidad_intervenida',
        'observacion',
        'usuario',
        'device_id',
        'ts',
      ],
      [
        'VALIDACION_REGLA: UUID único',
        'id_sede asignado',
        'S1..S7',
        'Categoría válida',
        'Entero >= 0 (acumulado <= CANTIDAD)',
        'Texto',
        'supervisor_codigo',
        'device_id',
        'ISO timestamp servidor',
      ],
      (params.avance || []).map((a) => [
        a.avance_id,
        a.id_sede,
        a.semana_id,
        a.area,
        a.cantidad_intervenida,
        a.observacion,
        a.usuario,
        a.device_id,
        a.ts,
      ]),
      [36, 12, 12, 22, 20, 32, 18, 28, 24]
    ),
    'AVANCE'
  );

  // 8. CRITERIOS
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['criterio_id', 'nombre', 'descripcion', 'peso', 'activo'],
      ['VALIDACION_REGLA: C1..Cn', 'Nombre corto', 'Descripción', 'Número > 0', 'TRUE|FALSE'],
      criterios.map((c) => [c.criterio_id, c.nombre, c.descripcion, c.peso, Boolean(c.activo)]),
      [14, 30, 62, 10, 12]
    ),
    'CRITERIOS'
  );

  // 9. EVALUACION
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['eval_id', 'id_sede', 'semana_id', 'area', 'criterio_id', 'resultado', 'usuario', 'ts'],
      [
        'VALIDACION_REGLA: UUID único',
        'id_sede asignado',
        'S1..S7',
        'Categoría',
        'criterio_id activo',
        'SI|NO|NA',
        'supervisor_codigo',
        'ISO timestamp servidor',
      ],
      (params.evaluaciones || []).map((ev) => [
        ev.eval_id,
        ev.id_sede,
        ev.semana_id,
        ev.area,
        ev.criterio_id,
        ev.resultado,
        ev.usuario,
        ev.ts,
      ]),
      [36, 12, 12, 22, 14, 12, 18, 24]
    ),
    'EVALUACION'
  );

  // 10. REPORTES_SEMANALES
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      [
        'reporte_id',
        'id_sede',
        'semana_id',
        'observaciones',
        'pct_avance',
        'pct_evaluacion',
        'usuario',
        'ts',
      ],
      [
        'VALIDACION_REGLA: UUID único',
        'id_sede asignado',
        'S1..S7 (CUMPLIDA)',
        'Texto observaciones',
        '0..100',
        '0..100 o vacío',
        'supervisor_codigo',
        'ISO timestamp servidor',
      ],
      (params.reportes || []).map((r) => [
        r.reporte_id,
        r.id_sede,
        r.semana_id,
        r.observaciones,
        r.pct_avance,
        r.pct_evaluacion ?? '',
        r.usuario,
        r.ts,
      ]),
      [36, 12, 14, 42, 14, 16, 18, 24]
    ),
    'REPORTES_SEMANALES'
  );

  // 11. EVIDENCIAS
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      [
        'evidencia_id',
        'reporte_id',
        'id_sede',
        'semana_id',
        'drive_file_id',
        'url',
        'nombre_archivo',
        'mime',
        'bytes',
        'ts',
      ],
      [
        'VALIDACION_REGLA: UUID único',
        'reporte_id',
        'id_sede',
        'S1..S7',
        'Drive file ID',
        'URL Drive',
        'Nombre archivo',
        'image/*',
        'Entero > 0',
        'ISO timestamp servidor',
      ],
      (params.evidencias || []).map((e) => [
        e.evidencia_id,
        e.reporte_id,
        e.id_sede,
        e.semana_id,
        e.drive_file_id,
        e.url,
        e.nombre_archivo,
        e.mime,
        e.bytes,
        e.ts,
      ]),
      [36, 36, 12, 12, 28, 44, 28, 14, 12, 24]
    ),
    'EVIDENCIAS'
  );

  // 12. USUARIOS (sin secretos en texto plano; activar PIN vía Apps Script registrarPinSupervisor)
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['usuario_id', 'nombre', 'supervisor_codigo', 'pin_hash', 'activo'],
      [
        'VALIDACION_REGLA: único',
        'Nombre supervisor',
        'Código igual a SEDES.supervisor_codigo',
        'SHA-256 hex (nunca texto plano)',
        'TRUE|FALSE',
      ],
      [
        [
          'USR-SUP18',
          'Supervisor 18 (Configurar PIN con registrarPinSupervisor en Apps Script)',
          'SUPERVISOR18',
          'EJECUTAR_registrarPinSupervisor_EN_APPS_SCRIPT',
          false,
        ],
      ],
      [16, 56, 22, 48, 12]
    ),
    'USUARIOS'
  );

  // 13. ASIGNACION_SEDES (21 sedes de SUPERVISOR18; las 55 INDETERMINADO no van aquí)
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      ['id_sede', 'supervisor_codigo', 'origen'],
      [
        'VALIDACION_REGLA: id_sede único',
        'supervisor_codigo (sin INDETERMINADO)',
        'EXCEL_BD18|MANUAL',
      ],
      params.asignaciones.map((a) => [a.id_sede, a.supervisor_codigo, a.origen]),
      [14, 24, 18]
    ),
    'ASIGNACION_SEDES'
  );

  return wb;
}
