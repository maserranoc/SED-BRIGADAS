import {
  AppConfig,
  CriterioEvaluacion,
  PendienteValidacion,
  SemanaPlan,
  VentanaPrioridad,
} from '../types/domain';

export const BD18_INVARIANTS = {
  TOTAL_FILAS: 532,
  TOTAL_SEDES: 76,
  FILAS_POR_SEDE: 7,
  TOTAL_INSTITUCIONES: 45,
  LOCALIDAD_ESPERADA: 'KENNEDY',
  ORD_SEDE_FILAS: {A: 315, B: 140, C: 70, D: 7} as Record<string, number>,
  ORD_SEDE_SEDES: {A: 45, B: 20, C: 10, D: 1} as Record<string, number>,
  SUPERVISOR_SEDES: {INDETERMINADO: 55, SUPERVISOR18: 21} as Record<string, number>,
  TOTAL_CANTIDAD: 6159,
  FILAS_CANTIDAD_CERO: 61,
  SUMA_POR_CATEGORIA: {
    'AULAS TEORICAS': 1672,
    'AULAS ESPECIALES': 649,
    'AREAS COMUNES': 1248,
    'BAÑOS ALUMNOS': 1062,
    'CUARTOS ESPECIALES': 777,
    COMEDOR: 30,
    OFICINAS: 721,
  } as Record<string, number>,
} as const;

export const SEMANAS_OFICIALES: SemanaPlan[] = [
  {
    semana_id: 'S1',
    etiqueta: '01/12/2026 – 05/12/2026',
    fecha_inicio: '2026-12-01',
    fecha_fin: '2026-12-05',
    actividad: 'Brigadas',
  },
  {
    semana_id: 'S2',
    etiqueta: '07/12/2026 – 12/12/2026',
    fecha_inicio: '2026-12-07',
    fecha_fin: '2026-12-12',
    actividad: 'Brigadas',
  },
  {
    semana_id: 'S3',
    etiqueta: '14/12/2026 – 19/12/2026',
    fecha_inicio: '2026-12-14',
    fecha_fin: '2026-12-19',
    actividad: 'Brigadas',
  },
  {
    semana_id: 'S4',
    etiqueta: '21/12/2026 – 26/12/2026',
    fecha_inicio: '2026-12-21',
    fecha_fin: '2026-12-26',
    actividad: 'Brigadas',
  },
  {
    semana_id: 'S5',
    etiqueta: '28/12/2026 – 02/01/2027',
    fecha_inicio: '2026-12-28',
    fecha_fin: '2027-01-02',
    actividad: 'Brigadas',
  },
  {
    semana_id: 'S6',
    etiqueta: '04/01/2027 – 09/01/2027',
    fecha_inicio: '2027-01-04',
    fecha_fin: '2027-01-09',
    actividad: 'Brigadas',
  },
  {
    semana_id: 'S7',
    etiqueta: '11/01/2027 – 16/01/2027',
    fecha_inicio: '2027-01-11',
    fecha_fin: '2027-01-16',
    actividad: 'Repaso',
  },
];

export const VENTANAS_PRIORIDAD_BASE: VentanaPrioridad[] = [
  {
    prioridad_texto: 'ALTA (1 y 2 sem Dic)',
    semana_inicio: 1,
    semana_fin: 2,
    origen: 'ARCHIVO',
    validada: false, // Confirmar interpretación con tabla C
  },
  {
    prioridad_texto: 'MEDIA ( 2 Sem Dic )',
    semana_inicio: 2,
    semana_fin: 2,
    origen: 'ARCHIVO',
    validada: false,
  },
  {
    prioridad_texto: 'BAJA',
    semana_inicio: 3,
    semana_fin: 6,
    origen: 'PROPUESTA',
    validada: false,
  },
];

export const DEFAULT_CONFIG: AppConfig = {
  webAppUrl: '',
  token_servidor: '',
  drive_folder_id: 'NO_DETERMINADO',
  fecha_inicio: '2026-12-01',
  fecha_fin: '2027-01-16', // Pendiente E3: 12/01/2027 vs 16/01/2027
  festivos: [], // Vacía hasta verificar contra calendario oficial (E4)
  umbral_semana_pct: 100, // PROPUESTA – validar
  min_fotos_semana: 1, // PROPUESTA – validar
  max_fotos_semana: 10, // PROPUESTA – validar
  foto_lado_max_px: 1600, // PROPUESTA – validar
  foto_calidad_jpeg: 0.8, // PROPUESTA – validar
  max_foto_bytes_post_compresion: 2 * 1024 * 1024, // PROPUESTA – validar
  zona_horaria: 'America/Bogota',
};

export const DEFAULT_CRITERIOS: CriterioEvaluacion[] = [
  {
    criterio_id: 'C1',
    nombre: 'Áreas intervenidas completas',
    descripcion: 'Áreas intervenidas completas según el inventario (PROPUESTA – validar).',
    peso: 1,
    activo: true,
    validada: false,
  },
  {
    criterio_id: 'C2',
    nombre: 'Resultado visual conforme',
    descripcion: 'Resultado visual conforme: limpio, sin residuos (PROPUESTA – validar).',
    peso: 1,
    activo: true,
    validada: false,
  },
  {
    criterio_id: 'C3',
    nombre: 'Jornada 06:00–14:00',
    descripcion: 'Cumplió la franja horaria 06:00 a. m. – 02:00 p. m. (PROPUESTA – validar).',
    peso: 1,
    activo: true,
    validada: false,
  },
  {
    criterio_id: 'C4',
    nombre: 'Novedades registradas',
    descripcion: 'Novedades registradas en observación (PROPUESTA – validar).',
    peso: 1,
    activo: true,
    validada: false,
  },
];

export const PENDIENTES_E: PendienteValidacion[] = [
  {
    id: 'E1',
    titulo: 'Meta semanal por sede y categoría (PROPUESTA, validada = FALSE)',
    detalle:
      'Ni bdied.xlsx ni las semanas definen la distribución semanal. Se genera reparto entero en METAS_SEMANALES (ALTA: S1–S2, MEDIA: S2, BAJA: S3–S6) editable hasta aprobación.',
    estado: 'PENDIENTE',
  },
  {
    id: 'E2',
    titulo: '55 sedes con SUPERVISOR = INDETERMINADO',
    detalle:
      'En BD_18 hay 55 sedes marcadas como INDETERMINADO y 21 asignadas a SUPERVISOR18. Las 55 sedes quedan sin asignar hasta recibir responsable oficial.',
    estado: 'PENDIENTE',
  },
  {
    id: 'E3',
    titulo: 'Fecha de cierre del periodo (12/01/2027 vs 16/01/2027)',
    detalle:
      'Existe referencia previa al 12/01/2027 frente a la Semana 7 oficial que termina el 16/01/2027. Se usa 2027-01-16 según la tabla de semanas y queda editable en CONFIG.',
    estado: 'PENDIENTE',
  },
  {
    id: 'E4',
    titulo: 'Festivos dentro de las semanas (8 y 25 dic, 1 y 11 ene)',
    detalle:
      'VERIFICAR contra calendario oficial colombiano. La lista CONFIG.festivos inicia vacía y es editable.',
    estado: 'PENDIENTE',
  },
  {
    id: 'E5',
    titulo: 'Criterios de evaluación definitivos',
    detalle:
      'Los criterios C1–C4 con peso 1 son una PROPUESTA (validada = FALSE) sujeta a validación de supervisión/interventoría.',
    estado: 'PENDIENTE',
  },
  {
    id: 'E6',
    titulo: 'Mecanismo definitivo de autenticación y PINs de supervisores',
    detalle:
      'Acceso mediante supervisor_codigo + PIN con hash SHA-256 en USUARIOS y token temporal de sesión.',
    estado: 'PENDIENTE',
  },
];
