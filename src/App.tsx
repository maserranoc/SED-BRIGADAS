import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckSquare,
  Download,
  LogOut,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import {AlertasConfigTab} from './components/AlertasConfigTab';
import {AvanceSemanasTab} from './components/AvanceSemanasTab';
import {ControlTab} from './components/ControlTab';
import {LoginScreen} from './components/LoginScreen';
import {PWAInstallButton} from './components/PWAInstallButton';
import {useOnlineStatus} from './hooks/usePWAInstall';
import {
  loginSupervisorGas,
  pingGasServer,
  pullSupervisorStatePaginated,
  pushBootstrapBd18ToSheets,
  pushQueueItemToGas,
} from './services/syncClient';
import {idb, loadPersistedAppState, PersistedAppState} from './storage/idb';
import {
  AvanceEvento,
  EvaluacionItem,
  EvidenciaFoto,
  ReporteSemanal,
  ResultadoCriterio,
  Sede,
  SyncQueueItem,
} from './types/domain';
import {makeUuid, sha256Hex} from './utils/auth';
import {
  calcularCalificacionEvaluacion,
  calcularMetricasSupervisor,
  normalizarTextoClave,
  obtenerSemanaActualPorFecha,
} from './utils/calculations';
import {descargarArchivoTexto, generarCsvSupervisor} from './utils/csvExport';
import {CompressedImageResult} from './utils/imageCompression';
import {parseBdiedExcelCompleto, parseBdiedTextCsv} from './utils/importers';

type TabKey = 'control' | 'avance' | 'alertas';

export default function App() {
  const [state, setState] = useState<PersistedAppState | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('control');
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<{ok: boolean; msg: string} | null>(null);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    let active = true;
    loadPersistedAppState().then(async (loaded) => {
      if (!active) return;
      if (loaded.sedes.length === 0) {
        try {
          const resp = await fetch('/assets/aistudio/bdied_dceae954');
          if (resp.ok) {
            const csvText = await resp.text();
            const parsed = parseBdiedTextCsv(csvText);
            await idb.saveMasterBd18PreservingProgress({
              sedes: parsed.sedes,
              inventario: parsed.inventario,
              metas: parsed.metasPropuestas,
              asignaciones: parsed.asignaciones,
              validacion: parsed.validacion,
            });
            if (active) {
              setState({
                ...loaded,
                sedes: parsed.sedes,
                inventario: parsed.inventario,
                metas: parsed.metasPropuestas,
                asignaciones: parsed.asignaciones,
                validacionBd18: parsed.validacion,
              });
              return;
            }
          }
        } catch {
          // Si falla carga automática, usuario puede importar manualmente en Login o Alertas
        }
      }
      if (active) setState(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  const showToast = useCallback((ok: boolean, msg: string) => {
    setToast({ok, msg});
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  // Solo sedes asignadas al supervisor autenticado (T11, T12)
  const sedesSupervisor = useMemo(() => {
    if (!state?.session) return [];
    const sup = normalizarTextoClave(state.session.supervisor_codigo);
    if (!sup || sup === 'INDETERMINADO') return [];
    const asigSet = new Set(
      state.asignaciones
        .filter((a) => normalizarTextoClave(a.supervisor_codigo) === sup)
        .map((a) => a.id_sede)
    );
    return state.sedes.filter((s) => asigSet.has(s.id_sede));
  }, [state]);

  const fotosCountBySemana = useMemo(() => {
    const out: Record<string, number> = {};
    if (!state?.session) return out;
    const sedeIds = new Set(sedesSupervisor.map((s) => s.id_sede));
    for (const ev of state.evidencias) {
      if (!sedeIds.has(ev.id_sede)) continue;
      out[ev.semana_id] = (out[ev.semana_id] || 0) + 1;
    }
    return out;
  }, [state, sedesSupervisor]);

  const metrics = useMemo(() => {
    if (!state) {
      return {
        totalSedesAsignadas: 0,
        totalAreasAsignadas: 0,
        areasIntervenidas: 0,
        pctAvanceTotal: 0,
        sedesCumplidasSemanaActual: 0,
        semanaActualId: 'S1',
        calificacionPromedioPct: null,
        sedesSinAvance: [],
        sedesBajoMetaAFecha: [],
        avancePorCategoria: [],
        avancePorSemana: [],
        rankingSedes: [],
      };
    }
    return calcularMetricasSupervisor({
      sedesSupervisor,
      inventario: state.inventario,
      metas: state.metas,
      eventos: state.avance,
      evaluaciones: state.evaluaciones,
      criterios: state.criterios,
      fotosCountBySemana,
      config: state.config,
    });
  }, [state, sedesSupervisor, fotosCountBySemana]);

  const handleImportExcel = async (file: File) => {
    const buf = await file.arrayBuffer();
    const res = parseBdiedExcelCompleto(buf, file.name);
    // T13: Preserva avance, evaluaciones, reportes y evidencias
    await idb.saveMasterBd18PreservingProgress({
      sedes: res.sedes,
      inventario: res.inventario,
      metas: res.metasPropuestas,
      asignaciones: res.asignaciones,
      validacion: res.validacion,
    });
    setState((prev) =>
      prev
        ? {
            ...prev,
            sedes: res.sedes,
            inventario: res.inventario,
            metas: res.metasPropuestas,
            asignaciones: res.asignaciones,
            validacionBd18: res.validacion,
          }
        : prev
    );
  };

  const handleLogin = async (codigoRaw: string, pinPlano: string) => {
    if (!state) return;
    const codigo = codigoRaw.trim().toUpperCase();
    if (!codigo || codigo === 'INDETERMINADO') {
      throw new Error('Código de supervisor inválido.');
    }

    if (state.config.webAppUrl) {
      const session = await loginSupervisorGas(state.config, codigo, pinPlano);
      await idb.saveSession(session);
      setState((prev) => (prev ? {...prev, session} : prev));
      // Descarga paginada únicamente de las sedes del supervisor
      try {
        const remote = await pullSupervisorStatePaginated(state.config, session);
        await idb.replaceSedes(remote.sedes);
        await idb.replaceInventario(remote.inventario);
        await idb.replaceMetas(remote.metas);
        await idb.replaceAvances(remote.avance);
        await idb.replaceEvaluaciones(remote.evaluaciones);
        await idb.replaceReportes(remote.reportes);
        await idb.replaceEvidencias(remote.evidencias);
        if (remote.criterios.length > 0) await idb.replaceCriterios(remote.criterios);
        setState((prev) =>
          prev
            ? {
                ...prev,
                sedes: remote.sedes,
                inventario: remote.inventario,
                metas: remote.metas,
                avance: remote.avance,
                evaluaciones: remote.evaluaciones,
                reportes: remote.reportes,
                evidencias: remote.evidencias,
                criterios: remote.criterios.length > 0 ? remote.criterios : prev.criterios,
                asignaciones: remote.sedes.map((s) => ({
                  id_sede: s.id_sede,
                  supervisor_codigo: s.supervisor_codigo,
                  origen: 'SHEETS',
                })),
              }
            : prev
        );
      } catch (pullErr) {
        showToast(false, pullErr instanceof Error ? pullErr.message : 'Sesión iniciada; sincronización pendiente.');
      }
      return;
    }

    // Modo evaluación local (sin URL de Apps Script configurada aún)
    const pinHash = await sha256Hex(pinPlano.trim());
    const expectedDemoHash = await sha256Hex('2026');
    const supExists =
      codigo === 'SUPERVISOR18' ||
      state.asignaciones.some((a) => normalizarTextoClave(a.supervisor_codigo) === codigo);

    if (!supExists || pinHash !== expectedDemoHash) {
      throw new Error(
        'PIN o código incorrecto (sin URL Apps Script usa código asignado y PIN de prueba 2026).'
      );
    }

    const session = {
      supervisor_codigo: codigo,
      nombre: codigo,
      session_token: `local-${makeUuid()}`,
      logged_in_at: new Date().toISOString(),
    };
    await idb.saveSession(session);
    setState((prev) => (prev ? {...prev, session} : prev));
  };

  const handleLogout = async () => {
    await idb.saveSession(null);
    setState((prev) => (prev ? {...prev, session: null} : prev));
  };

  const handleRegistrarAvanceYEvaluacion = async ({
    sede,
    semanaId,
    area,
    cantidadIntervenida,
    observacion,
    respuestasCriterios,
  }: {
    sede: Sede;
    semanaId: string;
    area: string;
    cantidadIntervenida: number;
    observacion: string;
    respuestasCriterios: Record<string, ResultadoCriterio>;
  }) => {
    if (!state?.session) return;
    const nowIso = new Date().toISOString();

    const nuevoAvance: AvanceEvento = {
      avance_id: makeUuid(),
      id_sede: sede.id_sede,
      semana_id: semanaId,
      area,
      cantidad_intervenida: cantidadIntervenida,
      observacion,
      usuario: state.session.supervisor_codigo,
      device_id: state.deviceId,
      ts: nowIso,
      sincronizado: false,
    };

    const qAvance: SyncQueueItem = {
      queue_id: nuevoAvance.avance_id,
      tipo: 'AVANCE',
      payload: nuevoAvance,
      created_at: nowIso,
      intentos: 0,
    };

    const nuevasEvals: EvaluacionItem[] = state.criterios
      .filter((c) => c.activo)
      .map((c) => ({
        eval_id: makeUuid(),
        id_sede: sede.id_sede,
        semana_id: semanaId,
        area,
        criterio_id: c.criterio_id,
        resultado: respuestasCriterios[c.criterio_id] || 'SI',
        usuario: state.session!.supervisor_codigo,
        ts: nowIso,
        sincronizado: false,
      }));

    const qEval: SyncQueueItem = {
      queue_id: makeUuid(),
      tipo: 'EVALUACION',
      payload: nuevasEvals,
      created_at: nowIso,
      intentos: 0,
    };

    await idb.addAvance(nuevoAvance);
    await idb.addEvaluaciones(nuevasEvals);
    await idb.enqueueSync(qAvance);
    await idb.enqueueSync(qEval);

    setState((prev) =>
      prev
        ? {
            ...prev,
            avance: [...prev.avance, nuevoAvance],
            evaluaciones: [...prev.evaluaciones, ...nuevasEvals],
            syncQueue: [...prev.syncQueue, qAvance, qEval],
          }
        : prev
    );

    showToast(true, `Registro guardado (${area}: +${cantidadIntervenida}) en cola offline.`);
  };

  const handleEnviarReporteSemanal = async ({
    sede,
    semanaId,
    pctAvance,
    observaciones,
    fotos,
  }: {
    sede: Sede;
    semanaId: string;
    pctAvance: number;
    observaciones: string;
    fotos: CompressedImageResult[];
  }) => {
    if (!state?.session) return;
    const nowIso = new Date().toISOString();
    const reporteId = makeUuid();

    const evalsSedeSem = state.evaluaciones.filter(
      (e) => e.id_sede === sede.id_sede && e.semana_id === semanaId
    );
    const calif = calcularCalificacionEvaluacion(evalsSedeSem, state.criterios);

    const reporte: ReporteSemanal = {
      reporte_id: reporteId,
      id_sede: sede.id_sede,
      semana_id: semanaId,
      observaciones,
      pct_avance: pctAvance,
      pct_evaluacion: calif.pct,
      usuario: state.session.supervisor_codigo,
      ts: nowIso,
      sincronizado: false,
    };

    const evidencias: EvidenciaFoto[] = fotos.map((f) => ({
      evidencia_id: makeUuid(),
      reporte_id: reporteId,
      id_sede: sede.id_sede,
      semana_id: semanaId,
      drive_file_id: '',
      url: '',
      nombre_archivo: f.nombre_archivo,
      mime: f.mime,
      bytes: f.bytes,
      ts: nowIso,
      sincronizado: false,
      localBlob: f.blob,
      previewDataUrl: f.previewDataUrl,
    }));

    const qItem: SyncQueueItem = {
      queue_id: reporteId,
      tipo: 'REPORTE_CON_FOTOS',
      payload: {reporte, evidencias},
      created_at: nowIso,
      intentos: 0,
    };

    await idb.addReporte(reporte);
    for (const ev of evidencias) await idb.addEvidencia(ev);
    await idb.enqueueSync(qItem);

    setState((prev) =>
      prev
        ? {
            ...prev,
            reportes: [...prev.reportes, reporte],
            evidencias: [...prev.evidencias, ...evidencias],
            syncQueue: [...prev.syncQueue, qItem],
          }
        : prev
    );
  };

  const handleSyncNow = async () => {
    if (!state?.session) return;
    if (!isOnline) {
      showToast(false, 'Sin conexión. Eventos protegidos en IndexedDB.');
      return;
    }
    if (!state.config.webAppUrl) {
      showToast(false, 'Configura la URL Web App de Apps Script en la pestaña Alertas.');
      setActiveTab('alertas');
      return;
    }

    setIsSyncing(true);
    try {
      const syncedIds = new Set<string>();
      for (const item of state.syncQueue) {
        await pushQueueItemToGas(state.config, state.session, item);
        await idb.removeSyncItem(item.queue_id);
        syncedIds.add(item.queue_id);
      }

      const remote = await pullSupervisorStatePaginated(state.config, state.session);
      await idb.saveLastSyncTs(remote.server_ts);

      const avaMap = new Map(state.avance.map((a) => [a.avance_id, a]));
      for (const ra of remote.avance) avaMap.set(ra.avance_id, {...ra, sincronizado: true});
      const nextAvance = Array.from(avaMap.values());
      await idb.replaceAvances(nextAvance);

      const evalMap = new Map(state.evaluaciones.map((e) => [e.eval_id, e]));
      for (const re of remote.evaluaciones) evalMap.set(re.eval_id, {...re, sincronizado: true});
      const nextEval = Array.from(evalMap.values());
      await idb.replaceEvaluaciones(nextEval);

      const repMap = new Map(state.reportes.map((r) => [r.reporte_id, r]));
      for (const rr of remote.reportes) repMap.set(rr.reporte_id, {...rr, sincronizado: true});
      const nextRep = Array.from(repMap.values());
      await idb.replaceReportes(nextRep);

      const eviMap = new Map(state.evidencias.map((e) => [e.evidencia_id, e]));
      for (const rev of remote.evidencias) {
        const local = eviMap.get(rev.evidencia_id);
        eviMap.set(rev.evidencia_id, {
          ...rev,
          previewDataUrl: local?.previewDataUrl,
          localBlob: local?.localBlob,
          sincronizado: true,
        });
      }
      const nextEvi = Array.from(eviMap.values());
      await idb.replaceEvidencias(nextEvi);

      setState((prev) =>
        prev
          ? {
              ...prev,
              avance: nextAvance,
              evaluaciones: nextEval,
              reportes: nextRep,
              evidencias: nextEvi,
              syncQueue: prev.syncQueue.filter((q) => !syncedIds.has(q.queue_id)),
              lastSyncTs: remote.server_ts,
            }
          : prev
      );

      showToast(true, `Sincronización completada (${syncedIds.size} envío(s) procesado(s)).`);
    } catch (err) {
      showToast(false, err instanceof Error ? err.message : 'Error al sincronizar.');
    } finally {
      setIsSyncing(false);
    }
  };

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 text-sm text-slate-600">
        Cargando base local offline...
      </div>
    );
  }

  if (!state.session) {
    return (
      <LoginScreen
        config={state.config}
        sedesCount={state.sedes.length}
        validacion={state.validacionBd18}
        onLogin={handleLogin}
        onImportExcel={handleImportExcel}
        onSaveWebAppUrl={async (webAppUrl, token_servidor) => {
          const next = {...state.config, webAppUrl, token_servidor};
          await idb.saveConfig(next);
          setState((prev) => (prev ? {...prev, config: next} : prev));
        }}
      />
    );
  }

  const metasNoValidadas = state.metas.some((m) => !m.validada);
  const totalFotosSupervisor = Object.values(fotosCountBySemana).reduce((a, b) => a + b, 0);
  const pctCumplidas =
    metrics.totalSedesAsignadas > 0
      ? Math.round((metrics.sedesCumplidasSemanaActual / metrics.totalSedesAsignadas) * 100)
      : 0;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-20 md:pb-10">
      {/* Encabezado degradado azul oscuro (#0f294a) estilo referencia B */}
      <header className="bg-gradient-to-r from-[#0f294a] via-[#153661] to-[#0a1e38] text-white shadow-md">
        <div className="mx-auto max-w-7xl px-4 py-3.5 sm:px-6 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-base sm:text-lg font-bold tracking-tight truncate">
              Brigadas BD_18 · {state.session.supervisor_codigo}
            </div>
            <div className="text-[11px] text-slate-300">
              Kennedy, Bogotá · {metrics.totalSedesAsignadas} sedes asignadas · Lun–Sáb 06:00–14:00
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={handleSyncNow}
              disabled={isSyncing}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#0d9488] px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="font-mono-tabular">
                {state.syncQueue.length > 0 ? `Sincronizar (${state.syncQueue.length})` : 'Sincronizar'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const csv = generarCsvSupervisor({
                  sedes: sedesSupervisor,
                  inventario: state.inventario,
                  metas: state.metas,
                  eventos: state.avance,
                  evaluaciones: state.evaluaciones,
                  criterios: state.criterios,
                  semanaId: obtenerSemanaActualPorFecha(),
                });
                descargarArchivoTexto(`brigadas_${state.session!.supervisor_codigo}.csv`, csv);
              }}
              className="min-h-[40px] hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Exportar CSV</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[40px] inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
              aria-label="Cerrar sesión"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>

        {/* 3 Pestañas en escritorio */}
        <div className="hidden md:block border-t border-white/10">
          <nav className="mx-auto max-w-7xl px-6 flex gap-6 text-sm font-medium" aria-label="Navegación principal">
            {[
              {key: 'control' as TabKey, label: 'Control'},
              {key: 'avance' as TabKey, label: 'Avance por semana y frentes'},
              {key: 'alertas' as TabKey, label: 'Alertas'},
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`py-2.5 border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === t.key
                    ? 'border-[#0d9488] text-white font-semibold'
                    : 'border-transparent text-slate-300 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {!isOnline && (
        <div className="bg-[#d97706] text-white px-4 py-1.5 text-center text-xs font-medium flex items-center justify-center gap-2">
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Modo sin conexión activo · Cambios protegidos en IndexedDB</span>
        </div>
      )}

      {toast && (
        <div className="fixed top-16 right-4 z-50 max-w-sm rounded-xl bg-[#0f294a] px-4 py-3 text-xs font-medium text-white shadow-lg">
          {toast.msg}
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 space-y-5">
        {/* Banner obligatorio si validada = FALSE */}
        {metasNoValidadas && (
          <div className="rounded-xl border border-[#d97706]/40 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 flex items-center justify-between gap-2">
            <span>
              <strong>Metas en PROPUESTA, no validadas (E1):</strong> el reparto semanal en{' '}
              <code className="font-mono">METAS_SEMANALES</code> tiene <code className="font-mono">validada = FALSE</code> y es editable en Google Sheets.
            </span>
          </div>
        )}

        {/* 4 Tarjetas KPI con barra de progreso (referencia B) */}
        <section aria-label="Indicadores del supervisor" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="text-xs font-medium text-slate-500">Áreas intervenidas</div>
            <div className="font-mono-tabular text-xl sm:text-2xl font-bold text-[#0f294a]">
              {metrics.areasIntervenidas}{' '}
              <span className="text-xs font-normal text-slate-500">/ {metrics.totalAreasAsignadas}</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full rounded-full bg-[#0d9488]" style={{width: `${metrics.pctAvanceTotal}%`}} />
            </div>
            <div className="text-[11px] font-mono-tabular text-slate-500">{metrics.pctAvanceTotal}% del inventario</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="text-xs font-medium text-slate-500">Sedes cumplidas ({metrics.semanaActualId})</div>
            <div className="font-mono-tabular text-xl sm:text-2xl font-bold text-[#0f294a]">
              {metrics.sedesCumplidasSemanaActual}{' '}
              <span className="text-xs font-normal text-slate-500">/ {metrics.totalSedesAsignadas}</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full rounded-full bg-[#16a34a]" style={{width: `${pctCumplidas}%`}} />
            </div>
            <div className="text-[11px] font-mono-tabular text-slate-500">{pctCumplidas}% sedes al día</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="text-xs font-medium text-slate-500">Calificación promedio</div>
            <div className="font-mono-tabular text-xl sm:text-2xl font-bold text-[#0f294a]">
              {metrics.calificacionPromedioPct !== null ? `${metrics.calificacionPromedioPct}%` : '—'}
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0f294a]"
                style={{width: `${metrics.calificacionPromedioPct ?? 0}%`}}
              />
            </div>
            <div className="text-[11px] text-slate-500">Criterio de C1-C5</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="text-xs font-medium text-slate-500">Fotos y cola offline</div>
            <div className="font-mono-tabular text-xl sm:text-2xl font-bold text-[#0f294a]">
              {totalFotosSupervisor}{' '}
              <span className="text-xs font-normal text-slate-500">fotos</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#d97706]"
                style={{width: `${state.syncQueue.length > 0 ? 100 : 0}%`}}
              />
            </div>
            <div className="text-[11px] font-mono-tabular text-slate-500">
              Cola pendiente: {state.syncQueue.length} evento(s)
            </div>
          </div>
        </section>

        {/* Contenido de las 3 pestañas */}
        {activeTab === 'control' && (
          <ControlTab
            sedesSupervisor={sedesSupervisor}
            inventario={state.inventario}
            metas={state.metas}
            eventos={state.avance}
            evaluaciones={state.evaluaciones}
            criterios={state.criterios}
            reportes={state.reportes}
            evidencias={state.evidencias}
            config={state.config}
            habilitacionManualS7={state.habilitacionManualS7}
            onToggleHabilitacionS7={async (idSede) => {
              const next = {
                ...state.habilitacionManualS7,
                [idSede]: !state.habilitacionManualS7[idSede],
              };
              await idb.saveHabilitacionS7(next);
              setState((prev) => (prev ? {...prev, habilitacionManualS7: next} : prev));
            }}
            onRegistrarAvanceYEvaluacion={handleRegistrarAvanceYEvaluacion}
            onEnviarReporteSemanal={handleEnviarReporteSemanal}
          />
        )}

        {activeTab === 'avance' && <AvanceSemanasTab metrics={metrics} />}

        {activeTab === 'alertas' && (
          <AlertasConfigTab
            config={state.config}
            sedes={state.sedes}
            inventario={state.inventario}
            metas={state.metas}
            validacionBd18={state.validacionBd18}
            metrics={metrics}
            onImportExcel={handleImportExcel}
            onSaveConfig={async (cfg) => {
              await idb.saveConfig(cfg);
              setState((prev) => (prev ? {...prev, config: cfg} : prev));
            }}
            onTestPing={async () => {
              const res = await pingGasServer(state.config);
              return `Ping exitoso (${res.server_ts || 'OK'}).`;
            }}
            onBootstrapSheets={async () => {
              const res = await pushBootstrapBd18ToSheets(state.config, {
                sedes: state.sedes,
                inventario: state.inventario,
                metas: state.metas,
                asignaciones: state.asignaciones,
              });
              return `Base BD_18 subida a Google Sheets (${res.server_ts || 'OK'}).`;
            }}
            onExportCsv={() => {
              const csv = generarCsvSupervisor({
                sedes: sedesSupervisor,
                inventario: state.inventario,
                metas: state.metas,
                eventos: state.avance,
                evaluaciones: state.evaluaciones,
                criterios: state.criterios,
                semanaId: obtenerSemanaActualPorFecha(),
              });
              descargarArchivoTexto(`brigadas_${state.session!.supervisor_codigo}.csv`, csv);
            }}
          />
        )}
      </main>

      {/* Navegación inferior móvil (3 pestañas) */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden pb-safe"
        aria-label="Navegación móvil"
      >
        <div className="grid h-16 grid-cols-3 items-center">
          {[
            {key: 'control' as TabKey, label: 'Control', icon: CheckSquare},
            {key: 'avance' as TabKey, label: 'Semanas', icon: BarChart3},
            {key: 'alertas' as TabKey, label: 'Alertas', icon: AlertTriangle},
          ].map((it) => {
            const Icon = it.icon;
            const active = activeTab === it.key;
            return (
              <button
                key={it.key}
                type="button"
                onClick={() => setActiveTab(it.key)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  active ? 'text-[#0f294a] font-bold' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{it.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
