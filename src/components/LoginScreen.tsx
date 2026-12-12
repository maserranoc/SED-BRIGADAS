import React, {useState} from 'react';
import {AlertCircle, Download, FileSpreadsheet, KeyRound, Lock, ShieldCheck, Upload} from 'lucide-react';
import {AppConfig, ValidacionBd18} from '../types/domain';
import {PWAInstallButton} from './PWAInstallButton';

interface LoginScreenProps {
  config: AppConfig;
  sedesCount: number;
  validacion: ValidacionBd18 | null;
  onLogin: (supervisorCodigo: string, pin: string) => Promise<void>;
  onImportExcel: (file: File) => Promise<void>;
  onSaveWebAppUrl: (url: string, tokenServidor: string) => Promise<void>;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  config,
  sedesCount,
  validacion,
  onLogin,
  onImportExcel,
  onSaveWebAppUrl,
}) => {
  const [codigo, setCodigo] = useState('SUPERVISOR18');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [showSetup, setShowSetup] = useState(false);
  const [webAppUrl, setWebAppUrl] = useState(config.webAppUrl);
  const [tokenSrv, setTokenSrv] = useState(config.token_servidor);
  const [setupMsg, setSetupMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await onLogin(codigo, pin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al iniciar sesión.');
    } finally {
      setLoading(false);
    }
  };

  const handleExcelChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setError(null);
    setSetupMsg(null);
    try {
      await onImportExcel(f);
      setSetupMsg(`"${f.name}" importado correctamente.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo importar el archivo BD_18.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {/* Encabezado degradado azul oscuro (#0f294a) */}
      <header className="bg-gradient-to-r from-[#0f294a] via-[#153661] to-[#0a1e38] text-white px-4 py-5 shadow-md">
        <div className="mx-auto max-w-4xl flex items-center justify-between gap-4">
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">
              Control de Brigadas · Kennedy BD_18
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Receso dic 2026 – ene 2027 · Acceso exclusivo supervisores
            </p>
          </div>
          <PWAInstallButton />
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-md px-4 py-6 space-y-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0f294a] text-white">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Ingreso de Supervisor</h2>
              <p className="text-xs text-slate-500">
                Solo verás las sedes asignadas a tu código.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="sup-code" className="block text-xs font-semibold text-slate-700 mb-1">
                Código de supervisor
              </label>
              <input
                id="sup-code"
                type="text"
                required
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                placeholder="Ej. SUPERVISOR18"
                className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 text-sm font-mono uppercase text-slate-900 focus:border-[#0d9488] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sup-pin" className="block text-xs font-semibold text-slate-700 mb-1">
                PIN de acceso
              </label>
              <div className="relative">
                <KeyRound
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="sup-pin"
                  type="password"
                  inputMode="numeric"
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Ingresa tu PIN"
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 pl-9 pr-3.5 text-sm text-slate-900 focus:border-[#0d9488] focus:outline-none"
                />
              </div>
              {!config.webAppUrl && (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Sin URL de Apps Script configurada: validación local SHA-256 (PIN inicial de prueba{' '}
                  <code className="font-mono bg-slate-100 px-1 rounded">2026</code> para{' '}
                  <code className="font-mono bg-slate-100 px-1 rounded">SUPERVISOR18</code>, cambiar en producción).
                </p>
              )}
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-[#dc2626]/30 bg-red-50 p-3 text-xs text-[#dc2626]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-xl bg-[#0d9488] px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-50"
            >
              {loading ? 'Verificando credenciales...' : 'Ingresar'}
            </button>
          </form>
        </section>

        {/* Configuración inicial rápida (importar bdied.xlsx/CSV / descargar plantilla 13 pestañas / conectar Apps Script) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-700">
              Base maestra BD_18: <span className="font-mono-tabular">{sedesCount} sedes</span>
              {validacion ? (validacion.pasaInvariantes ? ' · Invariantes OK' : ' · Con alertas') : ' · Cargando...'}
            </div>
            <button
              type="button"
              onClick={() => setShowSetup((v) => !v)}
              className="text-xs font-semibold text-[#0f294a] underline underline-offset-2"
            >
              {showSetup ? 'Ocultar configuración' : 'Importar / Conectar'}
            </button>
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#0f294a]/40 bg-slate-50 px-3 py-2 text-xs font-semibold text-[#0f294a] hover:bg-slate-100">
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            <span>Importar bdied.xlsx (BD_18) o CSV</span>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleExcelChange} className="sr-only" />
          </label>

          <a
            href="/estructura_google_sheet_13_pestanas.xlsx"
            download="estructura_google_sheet_13_pestanas.xlsx"
            className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-[#0d9488]" aria-hidden="true" />
            <span>Descargar Google Sheet (13 pestañas .xlsx)</span>
          </a>

          {setupMsg && (
            <div className="flex items-center gap-1.5 text-xs text-[#16a34a] font-medium">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{setupMsg}</span>
            </div>
          )}

          {showSetup && (
            <div className="space-y-2.5 border-t border-slate-100 pt-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  URL Web App Google Apps Script (opcional para modo offline inicial)
                </label>
                <input
                  type="url"
                  value={webAppUrl}
                  onChange={(e) => setWebAppUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  token_servidor (solo para carga administrativa inicial)
                </label>
                <input
                  type="password"
                  value={tokenSrv}
                  onChange={(e) => setTokenSrv(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  await onSaveWebAppUrl(webAppUrl.trim(), tokenSrv.trim());
                  setSetupMsg('Parámetros de conexión guardados en IndexedDB.');
                }}
                className="min-h-[42px] w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0f294a] px-3 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Guardar URL de conexión</span>
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
