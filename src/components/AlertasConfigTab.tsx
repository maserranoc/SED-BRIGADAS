import React, {useState} from 'react';
import {
  AlertTriangle,
  CloudUpload,
  Download,
  FileSpreadsheet,
  Play,
  ShieldAlert,
} from 'lucide-react';
import {DEFAULT_CONFIG, DEFAULT_CRITERIOS, PENDIENTES_E, SEMANAS_OFICIALES} from '../data/verifiedSources';
import {
  AppConfig,
  AvanceEvento,
  InventarioArea,
  MetaSemanal,
  Sede,
  ValidacionBd18,
} from '../types/domain';
import {
  calcularEstadoSemanaSede,
  generarMetasSemanalesPropuesta,
  SupervisorDashboardMetrics,
} from '../utils/calculations';
import {validarBd18} from '../utils/importers';

interface AlertasConfigTabProps {
  config: AppConfig;
  sedes: Sede[];
  inventario: InventarioArea[];
  metas: MetaSemanal[];
  validacionBd18: ValidacionBd18 | null;
  metrics: SupervisorDashboardMetrics;
  onImportExcel: (file: File) => Promise<void>;
  onSaveConfig: (cfg: AppConfig) => Promise<void>;
  onTestPing: () => Promise<string>;
  onBootstrapSheets: () => Promise<string>;
  onExportCsv: () => void;
}

export const AlertasConfigTab: React.FC<AlertasConfigTabProps> = ({
  config,
  sedes,
  inventario,
  metas,
  validacionBd18,
  metrics,
  onImportExcel,
  onSaveConfig,
  onTestPing,
  onBootstrapSheets,
  onExportCsv,
}) => {
  const [formCfg, setFormCfg] = useState<AppConfig>(config);
  const [festivosText, setFestivosText] = useState(config.festivos.join(', '));
  const [msg, setMsg] = useState<{ok: boolean; text: string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [auditOutput, setAuditOutput] = useState<Array<{id: string; ok: boolean; desc: string}> | null>(null);

  const sedesIndeterminado = sedes.filter(
    (s) => s.supervisor_codigo.trim().toUpperCase() === 'INDETERMINADO'
  );
  const filasNoAplica = inventario.filter((i) => !i.aplica);
  const anomalias = validacionBd18?.anomalias || [];
  const metasNoValidadas = metas.some((m) => !m.validada);

  const runSelfAudit = () => {
    const out: Array<{id: string; ok: boolean; desc: string}> = [];

    // T5: 7 semanas oficiales
    out.push({
      id: 'T5',
      ok: SEMANAS_OFICIALES.length === 7 && SEMANAS_OFICIALES[6].actividad === 'Repaso',
      desc: `SEMANAS_OFICIALES = ${SEMANAS_OFICIALES.length} filas; S7=${SEMANAS_OFICIALES[6].fecha_fin} (${SEMANAS_OFICIALES[6].actividad})`,
    });

    // T1-T4, T12 sobre BD_18 si fue importado
    if (validacionBd18) {
      out.push({
        id: 'T1–T3',
        ok: validacionBd18.pasaInvariantes,
        desc: `Filas=${validacionBd18.totalFilas}/532, Sedes=${validacionBd18.totalSedes}/76, Inst=${validacionBd18.totalInstituciones}/45, Suma=${validacionBd18.sumaCantidadTotal}/6159, NoAplica=${validacionBd18.filasNoAplica}/61`,
      });
      const has523 = validacionBd18.anomalias.some((a) => a.id_sede === 523);
      out.push({
        id: 'T4',
        ok: has523,
        desc: has523 ? 'Anomalía ID 523 comedor (m²=0) detectada en alertas' : 'No detectada anomalía ID 523',
      });
      out.push({
        id: 'T12',
        ok:
          (validacionBd18.supervisorConteo['SUPERVISOR18'] || 0) === 21 &&
          (validacionBd18.supervisorConteo['INDETERMINADO'] || 0) === 55,
        desc: `SUPERVISOR18=${validacionBd18.supervisorConteo['SUPERVISOR18'] || 0}/21, INDETERMINADO=${validacionBd18.supervisorConteo['INDETERMINADO'] || 0}/55`,
      });
    } else {
      out.push({
        id: 'T1–T4/T12',
        ok: false,
        desc: 'Importa bdied.xlsx arriba para validar las 532 filas reales.',
      });
    }

    // T7: Suma exacta de metas propuestas = CANTIDAD
    const sampleInv: InventarioArea[] = [
      {id_sede: 999, grupo: 'G', area: 'AULAS TEORICAS', prioridad_texto: 'BAJA', cantidad: 22, m2_promedio: 30, aplica: true},
      {id_sede: 999, grupo: 'G', area: 'COMEDOR', prioridad_texto: 'BAJA', cantidad: 0, m2_promedio: 0, aplica: false},
    ];
    const metasSample = generarMetasSemanalesPropuesta(sampleInv);
    const sumSample = metasSample.reduce((a, b) => a + b.meta_cantidad, 0);
    out.push({
      id: 'T7',
      ok: sumSample === 22 && metasSample.every((m) => m.area !== 'COMEDOR'),
      desc: `Reparto entero BAJA (22 en S3–S6) suma=${sumSample}; aplica=FALSE no genera meta.`,
    });

    // T8: Meta cumplida vs no cumplida vs sin meta
    const evCumple: AvanceEvento[] = [
      {
        avance_id: 'u1',
        id_sede: 999,
        semana_id: 'S3',
        area: 'AULAS TEORICAS',
        cantidad_intervenida: 6,
        observacion: '',
        usuario: 'SUPERVISOR18',
        device_id: 'd',
        ts: '2026-12-14T10:00:00Z',
        sincronizado: false,
      },
    ];
    const estCumple = calcularEstadoSemanaSede({
      id_sede: 999,
      semana_id: 'S3',
      inventario: sampleInv,
      metas: metasSample,
      eventos: evCumple,
      config: DEFAULT_CONFIG,
    });
    const estSinMeta = calcularEstadoSemanaSede({
      id_sede: 999,
      semana_id: 'S1',
      inventario: sampleInv,
      metas: metasSample,
      eventos: [],
      config: DEFAULT_CONFIG,
    });
    out.push({
      id: 'T8',
      ok: estCumple.cumplida && estSinMeta.estado === 'SIN_META_DEFINIDA',
      desc: `S3 con 6/6=${estCumple.estado}; S1 sin meta=${estSinMeta.estado}`,
    });

    // T13: validarBd18 puro
    const emptyVal = validarBd18([], []);
    out.push({
      id: 'ADV',
      ok: !emptyVal.pasaInvariantes && DEFAULT_CRITERIOS.length === 4,
      desc: 'Invariante rechaza hoja vacía y mantiene 4 criterios editables.',
    });

    setAuditOutput(out);
  };

  return (
    <div className="space-y-6">
      {/* Alertas RF7 */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-[#d97706]" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900">Alertas operativas y calidad de datos (RF7)</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
            <div className="font-bold text-amber-900">Sedes sin supervisor (INDETERMINADO)</div>
            <div className="mt-1 font-mono-tabular text-xl font-bold text-amber-950">
              {sedesIndeterminado.length}
            </div>
            <p className="mt-1 text-amber-800">
              Quedan sin asignar hasta resolver pendiente E2. No visibles para ningún supervisor.
            </p>
          </div>

          <div className="rounded-xl border border-red-200 bg-red-50 p-3.5">
            <div className="font-bold text-[#dc2626]">Anomalías BD_18 (ID 523 Comedor)</div>
            <div className="mt-1 font-mono-tabular text-xl font-bold text-[#dc2626]">
              {anomalias.length}
            </div>
            {anomalias.length > 0 ? (
              <p className="mt-1 text-red-900">
                ID {anomalias[0].id_sede} ({anomalias[0].institucion}): {anomalias[0].area} — {anomalias[0].detalle}
              </p>
            ) : (
              <p className="mt-1 text-red-800">Importa bdied.xlsx para verificar anomalía de ID 523.</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="font-bold text-slate-900">Categorías con CANTIDAD = 0 (aplica=FALSE)</div>
            <div className="mt-1 font-mono-tabular text-xl font-bold text-slate-900">
              {filasNoAplica.length}
            </div>
            <p className="mt-1 text-slate-600">Excluidas de denominadores y metas semanales.</p>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
            <div className="font-bold text-amber-900">Sedes bajo meta a la fecha ({metrics.semanaActualId})</div>
            <div className="mt-1 font-mono-tabular text-xl font-bold text-amber-950">
              {metrics.sedesBajoMetaAFecha.length}
            </div>
            <p className="mt-1 text-amber-800">
              Sedes asignadas con acumulado inferior a su meta acumulada a {metrics.semanaActualId}.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="font-bold text-slate-900">Sedes asignadas sin avance</div>
            <div className="mt-1 font-mono-tabular text-xl font-bold text-slate-900">
              {metrics.sedesSinAvance.length}
            </div>
            <p className="mt-1 text-slate-600">Con inventario &gt; 0 y 0 áreas registradas.</p>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
            <div className="font-bold text-amber-900">Estado de metas semanales</div>
            <div className="mt-1 text-sm font-bold text-amber-950">
              {metasNoValidadas ? 'PROPUESTA (validada = FALSE)' : metas.length > 0 ? 'Validadas' : 'Sin metas'}
            </div>
            <p className="mt-1 text-amber-800">Pendiente E1 editable en METAS_SEMANALES.</p>
          </div>
        </div>
      </section>

      {/* Importación BD_18 y Sincronización Administrativa */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Base maestra bdied.xlsx (BD_18) y Apps Script</h2>
            <p className="text-xs text-slate-500">
              Reimportar Excel actualiza inventario/sedes sin borrar AVANCE, EVALUACION ni EVIDENCIAS (T13).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/gas/Code.gs"
              download="Code.gs"
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Code.gs</span>
            </a>
            <button
              type="button"
              onClick={onExportCsv}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>

        <label className="flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#0f294a]/40 bg-slate-50 px-4 text-xs font-semibold text-[#0f294a] hover:bg-slate-100">
          <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
          <span>Importar / Reimportar bdied.xlsx (hoja BD_18) o CSV</span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setBusy(true);
              setMsg(null);
              try {
                await onImportExcel(f);
                setMsg({ok: true, text: `"${f.name}" importado sin borrar avances ni evidencias.`});
              } catch (err) {
                setMsg({ok: false, text: err instanceof Error ? err.message : 'Error al importar Excel.'});
              } finally {
                setBusy(false);
                e.target.value = '';
              }
            }}
            className="sr-only"
          />
        </label>

        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Seguridad:</strong> No dejes el <code className="font-mono">token_servidor</code> visible en código fuente público. Úsalo únicamente desde tu dispositivo para la carga inicial (<code className="font-mono">bootstrap_bd18</code>).
          </span>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const festivos = festivosText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            await onSaveConfig({...formCfg, festivos});
            setMsg({ok: true, text: 'CONFIG guardado en IndexedDB.'});
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">URL Web App Apps Script</label>
            <input
              type="url"
              value={formCfg.webAppUrl}
              onChange={(e) => setFormCfg({...formCfg, webAppUrl: e.target.value})}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">token_servidor (solo carga inicial)</label>
            <input
              type="password"
              value={formCfg.token_servidor}
              onChange={(e) => setFormCfg({...formCfg, token_servidor: e.target.value})}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">drive_folder_id (carpeta raíz Drive)</label>
            <input
              type="text"
              value={formCfg.drive_folder_id}
              onChange={(e) => setFormCfg({...formCfg, drive_folder_id: e.target.value})}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Festivos (E4 - verificar calendario oficial, YYYY-MM-DD)
            </label>
            <input
              type="text"
              value={festivosText}
              onChange={(e) => setFestivosText(e.target.value)}
              placeholder="Ej. 2026-12-08, 2026-12-25, 2027-01-01, 2027-01-11"
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-xs font-mono"
            />
          </div>

          <div className="sm:col-span-2 flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              className="min-h-[42px] rounded-lg bg-[#0f294a] px-4 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Guardar CONFIG
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  setMsg({ok: true, text: await onTestPing()});
                } catch (err) {
                  setMsg({ok: false, text: err instanceof Error ? err.message : 'Error ping'});
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-800"
            >
              Probar ping
            </button>
            <button
              type="button"
              disabled={busy || sedes.length === 0}
              onClick={async () => {
                setBusy(true);
                try {
                  setMsg({ok: true, text: await onBootstrapSheets()});
                } catch (err) {
                  setMsg({ok: false, text: err instanceof Error ? err.message : 'Error al subir BD_18'});
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#0d9488] px-4 text-xs font-semibold text-white disabled:opacity-50"
            >
              <CloudUpload className="h-4 w-4" aria-hidden="true" />
              <span>Subir BD_18 a Google Sheets</span>
            </button>
          </div>
        </form>

        {msg && (
          <div
            className={`rounded-lg border p-3 text-xs ${
              msg.ok ? 'border-emerald-200 bg-emerald-50 text-[#16a34a]' : 'border-red-200 bg-red-50 text-[#dc2626]'
            }`}
          >
            {msg.text}
          </div>
        )}
      </section>

      {/* Pendientes E1–E6 y autoverificación */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <h3 className="text-base font-bold text-slate-900">Pendientes de validación (Sección E)</h3>
          <ul className="divide-y divide-slate-100 text-xs">
            {PENDIENTES_E.map((p) => (
              <li key={p.id} className="py-2.5">
                <div className="flex items-center justify-between font-bold text-slate-800">
                  <span>{p.id}. {p.titulo}</span>
                  <span className="font-mono text-[#d97706]">{p.estado}</span>
                </div>
                <p className="mt-0.5 text-slate-600">{p.detalle}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">Autoverificación de reglas</h3>
            <button
              type="button"
              onClick={runSelfAudit}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#0f294a] px-3 text-xs font-semibold text-white"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ejecutar</span>
            </button>
          </div>

          {auditOutput && (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
              {auditOutput.map((r) => (
                <div key={r.id} className="p-2.5 flex items-start justify-between gap-2">
                  <div>
                    <strong className="font-mono">{r.id}</strong> · {r.desc}
                  </div>
                  <span className={`font-mono font-bold shrink-0 ${r.ok ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
                    {r.ok ? 'PASA' : 'PENDIENTE'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
