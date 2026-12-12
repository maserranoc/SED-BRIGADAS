import React, {useMemo, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Lock,
  PlusCircle,
  Search,
  Send,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {SEMANAS_OFICIALES} from '../data/verifiedSources';
import {
  AppConfig,
  AvanceEvento,
  CriterioEvaluacion,
  EvaluacionItem,
  EvidenciaFoto,
  InventarioArea,
  MetaSemanal,
  ReporteSemanal,
  ResultadoCriterio,
  Sede,
} from '../types/domain';
import {
  calcularAcumuladoSedeArea,
  calcularCalificacionEvaluacion,
  calcularEstadoSemanaSede,
  normalizarTextoClave,
  semanaIndex,
} from '../utils/calculations';
import {CompressedImageResult, comprimirImagenGaleria} from '../utils/imageCompression';

interface ControlTabProps {
  sedesSupervisor: Sede[];
  inventario: InventarioArea[];
  metas: MetaSemanal[];
  eventos: AvanceEvento[];
  evaluaciones: EvaluacionItem[];
  criterios: CriterioEvaluacion[];
  reportes: ReporteSemanal[];
  evidencias: EvidenciaFoto[];
  config: AppConfig;
  habilitacionManualS7: Record<number, boolean>;
  onToggleHabilitacionS7: (idSede: number) => Promise<void>;
  onRegistrarAvanceYEvaluacion: (params: {
    sede: Sede;
    semanaId: string;
    area: string;
    cantidadIntervenida: number;
    observacion: string;
    respuestasCriterios: Record<string, ResultadoCriterio>;
  }) => Promise<void>;
  onEnviarReporteSemanal: (params: {
    sede: Sede;
    semanaId: string;
    pctAvance: number;
    observaciones: string;
    fotos: CompressedImageResult[];
  }) => Promise<void>;
}

export const ControlTab: React.FC<ControlTabProps> = ({
  sedesSupervisor,
  inventario,
  metas,
  eventos,
  evaluaciones,
  criterios,
  reportes,
  evidencias,
  config,
  habilitacionManualS7,
  onToggleHabilitacionS7,
  onRegistrarAvanceYEvaluacion,
  onEnviarReporteSemanal,
}) => {
  const [busqueda, setBusqueda] = useState('');
  const [filtroOrd, setFiltroOrd] = useState<string>('Todos');
  const [sedeActivaId, setSedeActivaId] = useState<number | null>(null);
  const [semanaActivaId, setSemanaActivaId] = useState<string>('S1');
  const [verInventarioSede, setVerInventarioSede] = useState(true);

  // Drawer para registrar avance + criterios
  const [areaEditando, setAreaEditando] = useState<InventarioArea | null>(null);
  const [cantidadInput, setCantidadInput] = useState<string>('0');
  const [obsInput, setObsInput] = useState<string>('');
  const [evalInputs, setEvalInputs] = useState<Record<string, ResultadoCriterio>>({});
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [savingAvance, setSavingAvance] = useState(false);

  // Reporte semanal con fotos
  const [obsReporte, setObsReporte] = useState('');
  const [fotosReporte, setFotosReporte] = useState<CompressedImageResult[]>([]);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);
  const [okReporte, setOkReporte] = useState<string | null>(null);
  const [enviandoReporte, setEnviandoReporte] = useState(false);

  const sedesFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return sedesSupervisor.filter((s) => {
      if (filtroOrd !== 'Todos' && normalizarTextoClave(s.ord_sede) !== filtroOrd) return false;
      if (!q) return true;
      const hay = `${s.id_sede} ${s.institucion} ${s.nombre_sede} ${s.ord_sede}`.toLowerCase();
      return hay.includes(q);
    });
  }, [sedesSupervisor, busqueda, filtroOrd]);

  const sedeActiva = useMemo(
    () => sedesSupervisor.find((s) => s.id_sede === sedeActivaId) || null,
    [sedesSupervisor, sedeActivaId]
  );

  const invSedeActiva = useMemo(
    () => (sedeActiva ? inventario.filter((i) => i.id_sede === sedeActiva.id_sede) : []),
    [inventario, sedeActiva]
  );

  const estadoSemana = useMemo(() => {
    if (!sedeActiva) return null;
    return calcularEstadoSemanaSede({
      id_sede: sedeActiva.id_sede,
      semana_id: semanaActivaId,
      inventario,
      metas,
      eventos,
      config,
      habilitadaManualS7: Boolean(habilitacionManualS7[sedeActiva.id_sede]),
    });
  }, [sedeActiva, semanaActivaId, inventario, metas, eventos, config, habilitacionManualS7]);

  const criteriosActivos = useMemo(() => criterios.filter((c) => c.activo), [criterios]);

  const openRegistroArea = (cat: InventarioArea) => {
    if (!cat.aplica) return;
    setAreaEditando(cat);
    setCantidadInput('1');
    setObsInput('');
    setErrorForm(null);
    const initEval: Record<string, ResultadoCriterio> = {};
    for (const c of criteriosActivos) initEval[c.criterio_id] = 'SI';
    setEvalInputs(initEval);
  };

  const handleSaveAvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sedeActiva || !areaEditando) return;
    setErrorForm(null);

    const cant = Number(cantidadInput);
    if (!Number.isInteger(cant) || cant < 0) {
      setErrorForm('La cantidad intervenida debe ser un número entero >= 0.');
      return;
    }

    const acumActual = calcularAcumuladoSedeArea(eventos, sedeActiva.id_sede, areaEditando.area, 7);
    if (acumActual + cant > areaEditando.cantidad) {
      setErrorForm(
        `Supera el inventario: ya llevas ${acumActual} de ${areaEditando.cantidad}. Máximo permitido ahora: ${areaEditando.cantidad - acumActual}.`
      );
      return;
    }

    setSavingAvance(true);
    try {
      await onRegistrarAvanceYEvaluacion({
        sede: sedeActiva,
        semanaId: semanaActivaId,
        area: areaEditando.area,
        cantidadIntervenida: cant,
        observacion: obsInput.trim(),
        respuestasCriterios: evalInputs,
      });
      setAreaEditando(null);
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'Error al guardar registro.');
    } finally {
      setSavingAvance(false);
    }
  };

  const handleSelectFotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorFoto(null);
    setOkReporte(null);
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const disp = config.max_fotos_semana - fotosReporte.length;
    if (files.length > disp) {
      setErrorFoto(`Máximo ${config.max_fotos_semana} fotos (PROPUESTA – validar). Disponibles: ${Math.max(0, disp)}.`);
      e.target.value = '';
      return;
    }

    const nuevas: CompressedImageResult[] = [];
    for (const f of files) {
      try {
        const res = await comprimirImagenGaleria(
          f,
          config.foto_lado_max_px,
          config.foto_calidad_jpeg,
          config.max_foto_bytes_post_compresion
        );
        nuevas.push(res);
      } catch (err) {
        setErrorFoto(err instanceof Error ? err.message : 'Archivo de imagen inválido.');
      }
    }
    if (nuevas.length > 0) setFotosReporte((prev) => [...prev, ...nuevas]);
    e.target.value = '';
  };

  const handleSubmitReporte = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sedeActiva || !estadoSemana || enviandoReporte) return;
    setErrorFoto(null);
    setOkReporte(null);

    if (!estadoSemana.puedeReportar) {
      setErrorFoto('La sede aún no cumple la meta semanal.');
      return;
    }
    if (fotosReporte.length < config.min_fotos_semana || fotosReporte.length > config.max_fotos_semana) {
      setErrorFoto(`Debes adjuntar entre ${config.min_fotos_semana} y ${config.max_fotos_semana} fotos.`);
      return;
    }

    setEnviandoReporte(true);
    try {
      await onEnviarReporteSemanal({
        sede: sedeActiva,
        semanaId: semanaActivaId,
        pctAvance: estadoSemana.pctCumplimiento,
        observaciones: obsReporte.trim(),
        fotos: fotosReporte,
      });
      setObsReporte('');
      setFotosReporte([]);
      setOkReporte(`Reporte semanal ${semanaActivaId} guardado en cola offline para Drive y Sheets.`);
    } catch (err) {
      setErrorFoto(err instanceof Error ? err.message : 'No se pudo enviar el reporte.');
    } finally {
      setEnviandoReporte(false);
    }
  };

  if (sedesSupervisor.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h2 className="text-base font-bold text-slate-900">Sin sedes asignadas</h2>
        <p className="mt-2 text-sm text-slate-600">
          No hay sedes asignadas a tu código de supervisor en la base local. Importa <code className="font-mono">bdied.xlsx</code> o sincroniza con Google Sheets en la pestaña <strong>Alertas</strong>.
        </p>
      </div>
    );
  }

  // Vista 1: Listado de sedes del supervisor
  if (!sedeActiva) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar sede por nombre, institución, ID o ORD_SEDE..."
              className="w-full min-h-[44px] rounded-lg border border-slate-300 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0d9488] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por ORD_SEDE">
              {['Todos', 'A', 'B', 'C', 'D'].map((ord) => (
                <button
                  key={ord}
                  type="button"
                  onClick={() => setFiltroOrd(ord)}
                  className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                    filtroOrd === ord
                      ? 'bg-[#0f294a] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {ord === 'Todos' ? 'Todas' : `ORD ${ord}`}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-500 font-mono-tabular">
              {sedesFiltradas.length} de {sedesSupervisor.length} sedes asignadas
            </span>
          </div>
        </div>

        {/* Tarjetas apilables móvil-first */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {sedesFiltradas.map((s) => {
            const invS = inventario.filter((i) => i.id_sede === s.id_sede && i.aplica);
            const totalS = invS.reduce((a, b) => a + b.cantidad, 0);
            const acumS = invS.reduce(
              (a, b) => a + calcularAcumuladoSedeArea(eventos, s.id_sede, b.area, 7),
              0
            );
            const pct = totalS > 0 ? Math.min(100, Math.round((acumS / totalS) * 1000) / 10) : 0;

            return (
              <button
                key={s.id_sede}
                type="button"
                onClick={() => setSedeActivaId(s.id_sede)}
                className="w-full text-left rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-[#0d9488] hover:bg-slate-50/70 active:bg-slate-100 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-mono-tabular font-bold text-[#0f294a]">ID {s.id_sede}</span>
                    <span>ORD {s.ord_sede} · {s.localidad}</span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900 leading-snug">
                    {s.institucion}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">{s.nombre_sede}</div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Avance áreas</span>
                    <span className="font-mono-tabular font-semibold text-slate-900">
                      {acumS} / {totalS} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0d9488] transition-all"
                      style={{width: `${pct}%`}}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end text-xs font-semibold text-[#0d9488]">
                  <span>Abrir registro</span>
                  <ChevronRight className="h-4 w-4 ml-0.5" aria-hidden="true" />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Vista 2: Detalle de Sede + 7 Categorías + Reporte Semanal
  const semNum = semanaIndex(semanaActivaId);
  const reportesSedeSem = reportes.filter(
    (r) => r.id_sede === sedeActiva.id_sede && r.semana_id === semanaActivaId
  );
  const evidenciasSedeSem = evidencias.filter(
    (e) => e.id_sede === sedeActiva.id_sede && e.semana_id === semanaActivaId
  );

  return (
    <div className="space-y-5">
      {/* Cabecera de la sede seleccionada */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSedeActivaId(null);
              setFotosReporte([]);
              setErrorFoto(null);
              setOkReporte(null);
            }}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Mis sedes</span>
          </button>
          <span className="font-mono-tabular text-xs font-bold text-[#0f294a]">
            ID {sedeActiva.id_sede} · ORD {sedeActiva.ord_sede}
          </span>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            {sedeActiva.institucion} — {sedeActiva.nombre_sede}
          </h2>
          <p className="text-xs text-slate-600">
            {sedeActiva.localidad} · Supervisor: {sedeActiva.supervisor_codigo}
          </p>

          {/* INVENTARIO_AREAS por áreas para la sede seleccionada */}
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#0f294a]">
                INVENTARIO_AREAS de la sede ({invSedeActiva.length} categorías ·{' '}
                <span className="font-mono-tabular">
                  {invSedeActiva.reduce((acc, i) => acc + i.cantidad, 0)} áreas totales
                </span>
                )
              </div>
              <button
                type="button"
                onClick={() => setVerInventarioSede((v) => !v)}
                className="text-xs font-semibold text-[#0d9488] hover:underline"
              >
                {verInventarioSede ? 'Ocultar inventario' : 'Ver inventario'}
              </button>
            </div>

            {verInventarioSede && (
              <>
                {/* Vista tabla en escritorio/tablet */}
                <div className="hidden sm:block overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-2.5 py-2">Área</th>
                        <th className="px-2.5 py-2">Grupo</th>
                        <th className="px-2.5 py-2">Prioridad</th>
                        <th className="px-2.5 py-2 text-right">Cantidad</th>
                        <th className="px-2.5 py-2 text-right">m² prom.</th>
                        <th className="px-2.5 py-2 text-center">Aplica</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {invSedeActiva.map((item) => {
                        const anomaliaM2 = item.cantidad > 0 && item.m2_promedio === 0;
                        return (
                          <tr key={item.area} className={!item.aplica ? 'bg-slate-50/60 text-slate-400' : ''}>
                            <td className="px-2.5 py-1.5 font-semibold text-slate-800">{item.area}</td>
                            <td className="px-2.5 py-1.5 text-slate-600">{item.grupo}</td>
                            <td className="px-2.5 py-1.5 text-slate-600">{item.prioridad_texto}</td>
                            <td className="px-2.5 py-1.5 text-right font-mono-tabular font-bold text-slate-900">
                              {item.cantidad}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono-tabular">
                              {anomaliaM2 ? (
                                <span className="font-semibold text-[#dc2626]" title="Anomalía BD_18: CANTIDAD > 0 con m² = 0">
                                  0.00 (Anomalía)
                                </span>
                              ) : (
                                item.m2_promedio.toFixed(2)
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 text-center font-mono text-[11px]">
                              {item.aplica ? (
                                <span className="text-[#16a34a] font-semibold">SI</span>
                              ) : (
                                <span className="text-slate-500">NO (0)</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Vista tarjetas compactas en móvil */}
                <div className="grid grid-cols-1 gap-1.5 sm:hidden">
                  {invSedeActiva.map((item) => {
                    const anomaliaM2 = item.cantidad > 0 && item.m2_promedio === 0;
                    return (
                      <div
                        key={item.area}
                        className={`rounded-lg border px-2.5 py-2 text-xs ${
                          item.aplica ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-100/70 text-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{item.area}</span>
                          <span className="font-mono-tabular font-bold text-[#0f294a]">
                            Cant: {item.cantidad}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 truncate">{item.grupo}</div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span>{item.prioridad_texto}</span>
                          <span className="font-mono-tabular">
                            {anomaliaM2 ? (
                              <span className="text-[#dc2626] font-semibold">0.00 m² (Anomalía)</span>
                            ) : (
                              `${item.m2_promedio.toFixed(2)} m²`
                            )}
                            {' · '}
                            {item.aplica ? 'Aplica' : 'No aplica'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Selector de las 7 semanas oficiales (C) */}
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Seleccionar semana">
          {SEMANAS_OFICIALES.map((sem) => (
            <button
              key={sem.semana_id}
              type="button"
              onClick={() => {
                setSemanaActivaId(sem.semana_id);
                setErrorFoto(null);
                setOkReporte(null);
              }}
              className={`min-h-[44px] rounded-lg px-3 py-1.5 text-left shrink-0 border transition-colors ${
                semanaActivaId === sem.semana_id
                  ? 'border-[#0f294a] bg-[#0f294a] text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <div className="text-xs font-bold">{sem.semana_id} · {sem.actividad}</div>
              <div className="text-[10px] opacity-80">{sem.etiqueta}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Estado de Meta Semanal de la sede (RF4) */}
      {estadoSemana && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <span>Cumplimiento {semanaActivaId}:</span>
              {estadoSemana.estado === 'CUMPLIDA' ? (
                <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold bg-emerald-100 text-[#16a34a]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  CUMPLIDA ({estadoSemana.pctCumplimiento}%)
                </span>
              ) : estadoSemana.estado === 'SIN_META_DEFINIDA' ? (
                <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold bg-amber-100 text-[#d97706]">
                  SIN META DEFINIDA
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold bg-slate-100 text-slate-700">
                  EN PROGRESO ({estadoSemana.pctCumplimiento}%)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 font-mono-tabular">
              {estadoSemana.metaAcumuladaTotal > 0
                ? `Acumulado limitado: ${estadoSemana.acumuladoLimitado} / Meta acumulada hasta ${semanaActivaId}: ${estadoSemana.metaAcumuladaTotal}`
                : semanaActivaId === 'S7'
                  ? 'Semana 7 (Repaso) no genera metas automáticas de áreas.'
                  : 'Sin metas acumuladas definidas hasta esta semana.'}
            </p>
          </div>

          {semanaActivaId === 'S7' && (
            <button
              type="button"
              onClick={() => onToggleHabilitacionS7(sedeActiva.id_sede)}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 shrink-0"
            >
              {habilitacionManualS7[sedeActiva.id_sede] ? (
                <>
                  <Lock className="h-3.5 w-3.5 text-[#d97706]" aria-hidden="true" />
                  <span>Bloquear reporte S7</span>
                </>
              ) : (
                <>
                  <Unlock className="h-3.5 w-3.5 text-[#0d9488]" aria-hidden="true" />
                  <span>Habilitar reporte S7 (Propuesta)</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* 7 Categorías apilables (RF1, RF2) */}
      <section className="space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900">
          Categorías de áreas (registro por conteo · m² promedio es solo referencia)
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {invSedeActiva.map((cat) => {
            const acumTotal = calcularAcumuladoSedeArea(eventos, sedeActiva.id_sede, cat.area, 7);
            const acumHastaSem = calcularAcumuladoSedeArea(
              eventos,
              sedeActiva.id_sede,
              cat.area,
              semNum
            );
            const metaSem = metas
              .filter(
                (m) =>
                  m.id_sede === sedeActiva.id_sede &&
                  m.semana_id === semanaActivaId &&
                  normalizarTextoClave(m.area) === normalizarTextoClave(cat.area)
              )
              .reduce((a, b) => a + b.meta_cantidad, 0);
            const metaAcum = metas
              .filter(
                (m) =>
                  m.id_sede === sedeActiva.id_sede &&
                  semanaIndex(m.semana_id) <= semNum &&
                  normalizarTextoClave(m.area) === normalizarTextoClave(cat.area)
              )
              .reduce((a, b) => a + b.meta_cantidad, 0);

            const evalCat = evaluaciones.filter(
              (e) =>
                e.id_sede === sedeActiva.id_sede &&
                normalizarTextoClave(e.area) === normalizarTextoClave(cat.area)
            );
            const calif = calcularCalificacionEvaluacion(evalCat, criterios);

            const prioNorm = normalizarTextoClave(cat.prioridad_texto);
            const prioColor = prioNorm.startsWith('ALTA')
              ? 'bg-red-50 text-[#dc2626] border-red-200'
              : prioNorm.startsWith('MEDIA')
                ? 'bg-amber-50 text-[#d97706] border-amber-200'
                : 'bg-slate-100 text-slate-700 border-slate-200';

            const pctCat =
              cat.aplica && cat.cantidad > 0
                ? Math.min(100, Math.round((acumTotal / cat.cantidad) * 1000) / 10)
                : 0;

            return (
              <div
                key={cat.area}
                className={`rounded-xl border p-4 space-y-3 ${
                  cat.aplica ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{cat.area}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                      <span className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${prioColor}`}>
                        {cat.prioridad_texto}
                      </span>
                      <span className="text-slate-500 font-mono-tabular">
                        m² prom: {cat.m2_promedio.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {cat.aplica ? (
                    <button
                      type="button"
                      onClick={() => openRegistroArea(cat)}
                      disabled={acumTotal >= cat.cantidad}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#0d9488] px-3 text-xs font-semibold text-white hover:bg-teal-700 disabled:bg-slate-300 disabled:text-slate-600 shrink-0"
                    >
                      <PlusCircle className="h-4 w-4" aria-hidden="true" />
                      <span>{acumTotal >= cat.cantidad ? 'Completo' : 'Registrar'}</span>
                    </button>
                  ) : (
                    <span className="rounded bg-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600">
                      No aplica (0)
                    </span>
                  )}
                </div>

                {cat.aplica && (
                  <div className="space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                      <span>
                        Acumulado: <strong className="font-mono-tabular text-slate-900">{acumTotal} / {cat.cantidad}</strong>
                      </span>
                      <span className="font-mono-tabular">
                        Meta {semanaActivaId}: {metaSem} (Acum: {acumHastaSem}/{metaAcum})
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0d9488]"
                        style={{width: `${pctCat}%`}}
                      />
                    </div>
                    {calif.pct !== null && (
                      <div className="text-[11px] font-semibold text-[#16a34a] font-mono-tabular">
                        Evaluación criterios: {calif.pct}%
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Reporte semanal con fotos desde galería (RF5) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Reporte semanal {semanaActivaId} · Sede {sedeActiva.id_sede}
            </h3>
            <p className="text-xs text-slate-500">
              Solo habilitado al cumplir la meta semanal. Carpeta Drive: subcarpeta Sede_{sedeActiva.id_sede}.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-slate-600">
            Reportes enviados: {reportesSedeSem.length} · Fotos: {evidenciasSedeSem.length}
          </span>
        </div>

        {!estadoSemana?.puedeReportar ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-600">
            <Lock className="mx-auto h-6 w-6 text-slate-400 mb-1.5" aria-hidden="true" />
            {estadoSemana?.estado === 'SIN_META_DEFINIDA'
              ? 'SIN META DEFINIDA para esta sede/semana. Reporte bloqueado.'
              : `Meta no cumplida (${estadoSemana?.pctCumplimiento ?? 0}% / ${config.umbral_semana_pct}%). Completa las áreas pendientes para habilitar el reporte con fotos.`}
          </div>
        ) : (
          <form onSubmit={handleSubmitReporte} className="space-y-4">
            {/* Input SIN atributo capture para abrir galería del móvil */}
            <div>
              <input
                id="input-galeria-sede"
                type="file"
                accept="image/*"
                multiple
                onChange={handleSelectFotos}
                className="sr-only"
              />
              <label
                htmlFor="input-galeria-sede"
                className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[#0d9488] bg-teal-50/50 px-4 py-2.5 text-xs font-semibold text-[#0d9488] hover:bg-teal-50"
              >
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                <span>
                  Elegir fotos de galería ({fotosReporte.length}/{config.max_fotos_semana})
                </span>
              </label>
              <p className="mt-1 text-[11px] text-slate-500">
                Mínimo {config.min_fotos_semana}, máximo {config.max_fotos_semana} fotos (PROPUESTA – validar). Compresión cliente máx {config.foto_lado_max_px}px / JPEG {config.foto_calidad_jpeg}.
              </p>

              {fotosReporte.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {fotosReporte.map((f, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50">
                      <img src={f.previewDataUrl} alt={f.nombre_archivo} className="h-24 w-full object-cover" />
                      <div className="p-1.5 flex items-center justify-between gap-1 text-[10px] text-slate-600">
                        <span className="truncate">{Math.round(f.bytes / 1024)} KB</span>
                        <button
                          type="button"
                          onClick={() => setFotosReporte((prev) => prev.filter((_, i) => i !== idx))}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center text-[#dc2626]"
                          aria-label="Quitar foto"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="obs-rep-sede" className="block text-xs font-semibold text-slate-700 mb-1">
                Observaciones del reporte semanal
              </label>
              <textarea
                id="obs-rep-sede"
                rows={2}
                value={obsReporte}
                onChange={(e) => setObsReporte(e.target.value)}
                className="w-full rounded-xl border border-slate-300 p-2.5 text-sm focus:border-[#0d9488] focus:outline-none"
                placeholder="Novedades de cierre semanal en la sede..."
              />
            </div>

            {errorFoto && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-[#dc2626]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorFoto}</span>
              </div>
            )}
            {okReporte && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-[#16a34a]">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{okReporte}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={enviandoReporte}
              className="min-h-[48px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0f294a] px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{enviandoReporte ? 'Guardando reporte...' : 'Guardar reporte semanal'}</span>
            </button>
          </form>
        )}
      </section>

      {/* Drawer de registro de avance + evaluación (RF2 + RF3) */}
      {areaEditando && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#0d9488]">
                  Sede {sedeActiva.id_sede} · {semanaActivaId}
                </div>
                <h3 className="text-base font-bold text-slate-900">{areaEditando.area}</h3>
                <p className="text-xs text-slate-500">
                  Inventario total: {areaEditando.cantidad} · Acumulado actual:{' '}
                  {calcularAcumuladoSedeArea(eventos, sedeActiva.id_sede, areaEditando.area, 7)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAreaEditando(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAvance} className="space-y-4">
              <div>
                <label htmlFor="cant-interv" className="block text-xs font-semibold text-slate-700 mb-1">
                  Cantidad intervenida en este registro (entero &ge; 0)
                </label>
                <input
                  id="cant-interv"
                  type="number"
                  step="1"
                  min="0"
                  max={
                    areaEditando.cantidad -
                    calcularAcumuladoSedeArea(eventos, sedeActiva.id_sede, areaEditando.area, 7)
                  }
                  value={cantidadInput}
                  onChange={(e) => setCantidadInput(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3 text-base font-mono-tabular text-slate-900 focus:border-[#0d9488] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="obs-area" className="block text-xs font-semibold text-slate-700 mb-1">
                  Observación / novedades
                </label>
                <textarea
                  id="obs-area"
                  rows={2}
                  value={obsInput}
                  onChange={(e) => setObsInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-sm focus:border-[#0d9488] focus:outline-none"
                  placeholder="Observaciones de jornada 06:00–14:00..."
                />
              </div>

              {/* RF3 Criterios */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="text-xs font-bold text-slate-900">
                  Criterios de evaluación (PROPUESTA – validar)
                </div>
                {criteriosActivos.map((c) => {
                  const val = evalInputs[c.criterio_id] || 'SI';
                  return (
                    <div key={c.criterio_id} className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-xs font-semibold text-slate-800">
                        {c.criterio_id}. {c.nombre}
                      </div>
                      <p className="text-[11px] text-slate-500">{c.descripcion}</p>
                      <div className="mt-2 grid grid-cols-3 gap-1.5">
                        {(['SI', 'NO', 'NA'] as ResultadoCriterio[]).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              setEvalInputs((prev) => ({...prev, [c.criterio_id]: opt}))
                            }
                            className={`min-h-[40px] rounded-lg border text-xs font-semibold ${
                              val === opt
                                ? opt === 'SI'
                                  ? 'border-[#16a34a] bg-[#16a34a] text-white'
                                  : opt === 'NO'
                                    ? 'border-[#dc2626] bg-[#dc2626] text-white'
                                    : 'border-[#0f294a] bg-[#0f294a] text-white'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {errorForm && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-[#dc2626]">
                  {errorForm}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAreaEditando(null)}
                  className="min-h-[46px] flex-1 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingAvance}
                  className="min-h-[46px] flex-[2] rounded-xl bg-[#0d9488] text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {savingAvance ? 'Guardando...' : 'Guardar offline'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
