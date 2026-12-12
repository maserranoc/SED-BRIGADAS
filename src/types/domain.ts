export type ResultadoCriterio = 'SI' | 'NO' | 'NA';
export type OrigenDato = 'ARCHIVO' | 'PROPUESTA';
export type ActividadSemana = 'Brigadas' | 'Repaso';

export interface AppConfig {
  webAppUrl: string;
  token_servidor: string;
  drive_folder_id: string;
  fecha_inicio: string; // 2026-12-01
  fecha_fin: string; // 2027-01-16 (pendiente E3: 12/01 vs 16/01)
  festivos: string[]; // editable hasta verificar calendario oficial (E4)
  umbral_semana_pct: number; // def. 100 (PROPUESTA – validar)
  min_fotos_semana: number; // def. 1 (PROPUESTA – validar)
  max_fotos_semana: number; // def. 10 (PROPUESTA – validar)
  foto_lado_max_px: number; // def. 1600 (PROPUESTA – validar)
  foto_calidad_jpeg: number; // def. 0.8 (PROPUESTA – validar)
  max_foto_bytes_post_compresion: number; // def. 2MB (PROPUESTA – validar)
  zona_horaria: string; // America/Bogota
}

export interface Sede {
  id_sede: number;
  institucion: string;
  nombre_sede: string;
  ord_sede: string;
  localidad: string;
  supervisor_codigo: string; // ej. SUPERVISOR18 o INDETERMINADO
}

export interface InventarioArea {
  id_sede: number;
  grupo: string;
  area: string;
  prioridad_texto: string;
  cantidad: number;
  m2_promedio: number;
  aplica: boolean; // FALSE si cantidad === 0
}

export interface SemanaPlan {
  semana_id: string; // S1..S7
  etiqueta: string;
  fecha_inicio: string; // YYYY-MM-DD
  fecha_fin: string; // YYYY-MM-DD
  actividad: ActividadSemana;
}

export interface VentanaPrioridad {
  prioridad_texto: string;
  semana_inicio: number;
  semana_fin: number;
  origen: OrigenDato;
  validada: boolean;
}

export interface MetaSemanal {
  id_sede: number;
  semana_id: string; // S1..S6 (S7 Repaso no genera metas de áreas)
  area: string;
  meta_cantidad: number;
  origen: OrigenDato;
  validada: boolean;
}

export interface AvanceEvento {
  avance_id: string; // UUID cliente
  id_sede: number;
  semana_id: string;
  area: string;
  cantidad_intervenida: number; // entero >= 0
  observacion: string;
  usuario: string; // supervisor_codigo
  device_id: string;
  ts: string;
  server_ts?: string;
  sincronizado: boolean;
}

export interface CriterioEvaluacion {
  criterio_id: string;
  nombre: string;
  descripcion: string;
  peso: number;
  activo: boolean;
  validada: boolean;
}

export interface EvaluacionItem {
  eval_id: string; // UUID cliente
  id_sede: number;
  semana_id: string;
  area: string;
  criterio_id: string;
  resultado: ResultadoCriterio;
  usuario: string;
  ts: string;
  server_ts?: string;
  sincronizado: boolean;
}

export interface ReporteSemanal {
  reporte_id: string; // UUID
  id_sede: number;
  semana_id: string;
  observaciones: string;
  pct_avance: number;
  pct_evaluacion: number | null;
  usuario: string;
  ts: string;
  sincronizado: boolean;
}

export interface EvidenciaFoto {
  evidencia_id: string; // UUID
  reporte_id: string;
  id_sede: number;
  semana_id: string;
  drive_file_id: string;
  url: string;
  nombre_archivo: string;
  mime: string;
  bytes: number;
  ts: string;
  sincronizado: boolean;
  localBlob?: Blob;
  previewDataUrl?: string;
}

export interface UsuarioSupervisor {
  usuario_id: string;
  nombre: string;
  supervisor_codigo: string;
  pin_hash: string; // SHA-256 hex (nunca texto plano)
  activo: boolean;
}

export interface AsignacionSede {
  id_sede: number;
  supervisor_codigo: string;
  origen: string;
}

export interface SupervisorSession {
  supervisor_codigo: string;
  nombre: string;
  session_token: string;
  logged_in_at: string;
}

export type SyncQueueItem =
  | {
      queue_id: string;
      tipo: 'AVANCE';
      payload: AvanceEvento;
      created_at: string;
      intentos: number;
    }
  | {
      queue_id: string;
      tipo: 'EVALUACION';
      payload: EvaluacionItem[];
      created_at: string;
      intentos: number;
    }
  | {
      queue_id: string;
      tipo: 'REPORTE_CON_FOTOS';
      payload: {
        reporte: ReporteSemanal;
        evidencias: EvidenciaFoto[];
      };
      created_at: string;
      intentos: number;
    };

export interface ValidacionBd18 {
  totalFilas: number;
  totalSedes: number;
  totalInstituciones: number;
  filasPorSedeOk: boolean;
  todasKennedy: boolean;
  ordSedeConteo: Record<string, {filas: number; sedes: number}>;
  supervisorConteo: Record<string, number>;
  sumaCantidadTotal: number;
  sumaPorCategoria: Record<string, number>;
  filasNoAplica: number;
  anomalias: Array<{id_sede: number; institucion: string; area: string; detalle: string}>;
  errores: string[];
  pasaInvariantes: boolean;
}

export interface PendienteValidacion {
  id: string;
  titulo: string;
  detalle: string;
  estado: 'PENDIENTE';
}

export interface EstadoSemanaSede {
  id_sede: number;
  semana_id: string;
  metaAcumuladaTotal: number;
  acumuladoLimitado: number;
  pctCumplimiento: number;
  estado: 'CUMPLIDA' | 'EN_PROGRESO' | 'SIN_META_DEFINIDA';
  cumplida: boolean;
  habilitadaManualS7: boolean;
  puedeReportar: boolean;
}
