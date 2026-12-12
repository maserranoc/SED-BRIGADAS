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
  SupervisorSession,
  SyncQueueItem,
} from '../types/domain';
import {sha256Hex} from '../utils/auth';
import {blobToBase64} from '../utils/imageCompression';

export interface GasResponse<T = unknown> {
  ok: boolean;
  error?: string;
  server_ts?: string;
  data?: T;
}

/**
 * Envía petición POST con Content-Type: text/plain para evitar preflight CORS.
 * Credenciales (token_servidor / session_token) viajan en el cuerpo JSON.
 */
async function postToGas<T = unknown>(
  webAppUrl: string,
  body: Record<string, unknown>
): Promise<GasResponse<T>> {
  if (!webAppUrl) {
    throw new Error('URL de Web App de Google Apps Script no configurada.');
  }
  const res = await fetch(webAppUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} desde Apps Script.`);
  }
  const json = (await res.json()) as GasResponse<T>;
  if (!json.ok) {
    throw new Error(json.error || 'El servidor Apps Script rechazó la operación.');
  }
  return json;
}

export async function loginSupervisorGas(
  config: AppConfig,
  supervisorCodigo: string,
  pinPlano: string
): Promise<SupervisorSession> {
  const pin_hash = await sha256Hex(pinPlano.trim());
  const res = await postToGas<{
    supervisor_codigo: string;
    nombre: string;
    session_token: string;
  }>(config.webAppUrl, {
    action: 'login_supervisor',
    supervisor_codigo: supervisorCodigo.trim().toUpperCase(),
    pin_hash,
  });

  if (!res.data?.session_token) {
    throw new Error('Respuesta de inicio de sesión incompleta.');
  }

  return {
    supervisor_codigo: res.data.supervisor_codigo,
    nombre: res.data.nombre,
    session_token: res.data.session_token,
    logged_in_at: res.server_ts || new Date().toISOString(),
  };
}

export async function pingGasServer(config: AppConfig): Promise<GasResponse> {
  return postToGas(config.webAppUrl, {
    action: 'ping',
    token_servidor: config.token_servidor,
  });
}

export async function pushBootstrapBd18ToSheets(
  config: AppConfig,
  payload: {
    sedes: Sede[];
    inventario: InventarioArea[];
    metas: MetaSemanal[];
    asignaciones: AsignacionSede[];
  }
): Promise<GasResponse> {
  return postToGas(config.webAppUrl, {
    action: 'bootstrap_bd18',
    token_servidor: config.token_servidor,
    ...payload,
  });
}

export interface SupervisorRemoteState {
  sedes: Sede[];
  inventario: InventarioArea[];
  metas: MetaSemanal[];
  avance: AvanceEvento[];
  evaluaciones: EvaluacionItem[];
  reportes: ReporteSemanal[];
  evidencias: EvidenciaFoto[];
  criterios: CriterioEvaluacion[];
  pagina: number;
  totalSedes: number;
  hasMore: boolean;
}

/**
 * Descarga paginada ÚNICAMENTE de las sedes asignadas al supervisor autenticado.
 */
export async function pullSupervisorStatePaginated(
  config: AppConfig,
  session: SupervisorSession
): Promise<{
  sedes: Sede[];
  inventario: InventarioArea[];
  metas: MetaSemanal[];
  avance: AvanceEvento[];
  evaluaciones: EvaluacionItem[];
  reportes: ReporteSemanal[];
  evidencias: EvidenciaFoto[];
  criterios: CriterioEvaluacion[];
  server_ts: string;
}> {
  let pagina = 1;
  let hasMore = true;
  const sedes: Sede[] = [];
  const inventario: InventarioArea[] = [];
  const metas: MetaSemanal[] = [];
  const avance: AvanceEvento[] = [];
  const evaluaciones: EvaluacionItem[] = [];
  const reportes: ReporteSemanal[] = [];
  const evidencias: EvidenciaFoto[] = [];
  let criterios: CriterioEvaluacion[] = [];
  let server_ts = new Date().toISOString();

  while (hasMore) {
    const res = await postToGas<SupervisorRemoteState>(config.webAppUrl, {
      action: 'get_supervisor_state',
      session_token: session.session_token,
      supervisor_codigo: session.supervisor_codigo,
      pagina,
      page_size: 25,
    });
    const d = res.data!;
    server_ts = res.server_ts || server_ts;
    sedes.push(...(d.sedes || []));
    inventario.push(...(d.inventario || []));
    metas.push(...(d.metas || []));
    avance.push(...(d.avance || []));
    evaluaciones.push(...(d.evaluaciones || []));
    reportes.push(...(d.reportes || []));
    evidencias.push(...(d.evidencias || []));
    if (d.criterios && d.criterios.length > 0) criterios = d.criterios;
    hasMore = Boolean(d.hasMore);
    pagina += 1;
  }

  return {
    sedes,
    inventario,
    metas,
    avance,
    evaluaciones,
    reportes,
    evidencias,
    criterios,
    server_ts,
  };
}

export async function pushQueueItemToGas(
  config: AppConfig,
  session: SupervisorSession,
  item: SyncQueueItem
): Promise<GasResponse<{uploadedEvidencias?: Array<{evidencia_id: string; drive_file_id: string; url: string}>}>> {
  if (item.tipo === 'AVANCE') {
    return postToGas(config.webAppUrl, {
      action: 'append_avance',
      session_token: session.session_token,
      supervisor_codigo: session.supervisor_codigo,
      evento: item.payload,
    });
  }

  if (item.tipo === 'EVALUACION') {
    return postToGas(config.webAppUrl, {
      action: 'append_evaluacion',
      session_token: session.session_token,
      supervisor_codigo: session.supervisor_codigo,
      evaluaciones: item.payload,
    });
  }

  const evidenciasPayload = await Promise.all(
    item.payload.evidencias.map(async (ev) => {
      if (!ev.localBlob) {
        throw new Error(`Falta blob local para ${ev.nombre_archivo}.`);
      }
      const base64 = await blobToBase64(ev.localBlob);
      return {
        evidencia_id: ev.evidencia_id,
        reporte_id: ev.reporte_id,
        id_sede: ev.id_sede,
        semana_id: ev.semana_id,
        nombre_archivo: ev.nombre_archivo,
        mime: ev.mime,
        bytes: ev.bytes,
        ts: ev.ts,
        base64,
      };
    })
  );

  return postToGas(config.webAppUrl, {
    action: 'submit_reporte_semanal',
    session_token: session.session_token,
    supervisor_codigo: session.supervisor_codigo,
    drive_folder_id: config.drive_folder_id,
    reporte: item.payload.reporte,
    evidencias: evidenciasPayload,
  });
}
