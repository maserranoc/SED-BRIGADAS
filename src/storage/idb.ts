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
  SupervisorSession,
  SyncQueueItem,
  ValidacionBd18,
  VentanaPrioridad,
} from '../types/domain';
import {makeUuid} from '../utils/auth';

const DB_NAME = 'brigadas_bd18_supervisores_db';
const DB_VERSION = 2;

const STORES = [
  'meta',
  'sedes',
  'inventario',
  'semanas',
  'ventanas',
  'metas',
  'asignaciones',
  'avance',
  'criterios',
  'evaluaciones',
  'reportes',
  'evidencias',
  'syncQueue',
] as const;

type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const createIfMissing = (name: string, keyPath: string | string[], autoIncrement = false) => {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, {keyPath, autoIncrement});
        }
      };
      createIfMissing('meta', 'key');
      createIfMissing('sedes', 'id_sede');
      createIfMissing('inventario', ['id_sede', 'area']);
      createIfMissing('semanas', 'semana_id');
      createIfMissing('ventanas', 'prioridad_texto');
      createIfMissing('metas', ['id_sede', 'semana_id', 'area']);
      createIfMissing('asignaciones', 'id_sede');
      createIfMissing('avance', 'avance_id');
      createIfMissing('criterios', 'criterio_id');
      createIfMissing('evaluaciones', 'eval_id');
      createIfMissing('reportes', 'reporte_id');
      createIfMissing('evidencias', 'evidencia_id');
      createIfMissing('syncQueue', 'queue_id');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function getAll<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function getMeta<T>(key: string): Promise<T | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readonly');
    const req = tx.objectStore('meta').get(key);
    req.onsuccess = () => resolve(req.result ? (req.result.value as T) : null);
    req.onerror = () => reject(req.error);
  });
}

async function setMeta<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({key, value});
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function putItem<T>(storeName: StoreName, item: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function replaceAll<T>(storeName: StoreName, items: T[]): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteItem(storeName: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export interface PersistedAppState {
  config: AppConfig;
  deviceId: string;
  session: SupervisorSession | null;
  sedes: Sede[];
  inventario: InventarioArea[];
  semanas: SemanaPlan[];
  ventanas: VentanaPrioridad[];
  metas: MetaSemanal[];
  asignaciones: AsignacionSede[];
  avance: AvanceEvento[];
  criterios: CriterioEvaluacion[];
  evaluaciones: EvaluacionItem[];
  reportes: ReporteSemanal[];
  evidencias: EvidenciaFoto[];
  syncQueue: SyncQueueItem[];
  habilitacionManualS7: Record<number, boolean>;
  validacionBd18: ValidacionBd18 | null;
  lastSyncTs: string | null;
}

export async function loadPersistedAppState(): Promise<PersistedAppState> {
  let deviceId = await getMeta<string>('device_id');
  if (!deviceId) {
    deviceId = makeUuid();
    await setMeta('device_id', deviceId);
  }

  const savedCfg = await getMeta<AppConfig>('config');
  const config: AppConfig = {...DEFAULT_CONFIG, ...(savedCfg || {})};
  const session = await getMeta<SupervisorSession | null>('session');
  const habilitacionManualS7 = (await getMeta<Record<number, boolean>>('habilitacion_s7')) || {};
  const validacionBd18 = await getMeta<ValidacionBd18>('validacion_bd18');
  const lastSyncTs = await getMeta<string>('last_sync_ts');

  let semanas = await getAll<SemanaPlan>('semanas');
  if (semanas.length === 0) {
    semanas = SEMANAS_OFICIALES;
    await replaceAll('semanas', semanas);
  }
  semanas.sort((a, b) => a.semana_id.localeCompare(b.semana_id));

  let ventanas = await getAll<VentanaPrioridad>('ventanas');
  if (ventanas.length === 0) {
    ventanas = VENTANAS_PRIORIDAD_BASE;
    await replaceAll('ventanas', ventanas);
  }

  let criterios = await getAll<CriterioEvaluacion>('criterios');
  if (criterios.length === 0) {
    criterios = DEFAULT_CRITERIOS;
    await replaceAll('criterios', criterios);
  } else if (await getMeta<boolean>('criterios_c5_added')) {
    criterios = criterios.filter((c) => c.criterio_id !== 'C5');
    await replaceAll('criterios', criterios);
    await setMeta('criterios_c5_added', false);
  }

  const [
    sedes,
    inventario,
    metas,
    asignaciones,
    avance,
    evaluaciones,
    reportes,
    evidencias,
    syncQueue,
  ] = await Promise.all([
    getAll<Sede>('sedes'),
    getAll<InventarioArea>('inventario'),
    getAll<MetaSemanal>('metas'),
    getAll<AsignacionSede>('asignaciones'),
    getAll<AvanceEvento>('avance'),
    getAll<EvaluacionItem>('evaluaciones'),
    getAll<ReporteSemanal>('reportes'),
    getAll<EvidenciaFoto>('evidencias'),
    getAll<SyncQueueItem>('syncQueue'),
  ]);

  sedes.sort((a, b) => a.id_sede - b.id_sede);

  return {
    config,
    deviceId,
    session,
    sedes,
    inventario,
    semanas,
    ventanas,
    metas,
    asignaciones,
    avance,
    criterios,
    evaluaciones,
    reportes,
    evidencias,
    syncQueue,
    habilitacionManualS7,
    validacionBd18,
    lastSyncTs,
  };
}

export const idb = {
  saveConfig: (c: AppConfig) => setMeta('config', c),
  saveSession: (s: SupervisorSession | null) => setMeta('session', s),
  saveHabilitacionS7: (m: Record<number, boolean>) => setMeta('habilitacion_s7', m),
  saveValidacionBd18: (v: ValidacionBd18) => setMeta('validacion_bd18', v),
  saveLastSyncTs: (ts: string) => setMeta('last_sync_ts', ts),
  /**
   * T13: Reimportar Excel actualiza SEDES, INVENTARIO_AREAS, ASIGNACION_SEDES y METAS propuestas,
   * sin borrar AVANCE, EVALUACION, REPORTES_SEMANALES ni EVIDENCIAS.
   */
  saveMasterBd18PreservingProgress: async (params: {
    sedes: Sede[];
    inventario: InventarioArea[];
    metas: MetaSemanal[];
    asignaciones: AsignacionSede[];
    validacion: ValidacionBd18;
  }) => {
    await Promise.all([
      replaceAll('sedes', params.sedes),
      replaceAll('inventario', params.inventario),
      replaceAll('metas', params.metas),
      replaceAll('asignaciones', params.asignaciones),
      setMeta('validacion_bd18', params.validacion),
    ]);
  },
  replaceMetas: (items: MetaSemanal[]) => replaceAll('metas', items),
  replaceSedes: (items: Sede[]) => replaceAll('sedes', items),
  replaceInventario: (items: InventarioArea[]) => replaceAll('inventario', items),
  replaceCriterios: (items: CriterioEvaluacion[]) => replaceAll('criterios', items),
  addAvance: (ev: AvanceEvento) => putItem('avance', ev),
  replaceAvances: (items: AvanceEvento[]) => replaceAll('avance', items),
  addEvaluaciones: async (items: EvaluacionItem[]) => {
    for (const item of items) await putItem('evaluaciones', item);
  },
  replaceEvaluaciones: (items: EvaluacionItem[]) => replaceAll('evaluaciones', items),
  addReporte: (r: ReporteSemanal) => putItem('reportes', r),
  replaceReportes: (items: ReporteSemanal[]) => replaceAll('reportes', items),
  addEvidencia: (e: EvidenciaFoto) => putItem('evidencias', e),
  replaceEvidencias: (items: EvidenciaFoto[]) => replaceAll('evidencias', items),
  enqueueSync: (item: SyncQueueItem) => putItem('syncQueue', item),
  removeSyncItem: (queueId: string) => deleteItem('syncQueue', queueId),
};
