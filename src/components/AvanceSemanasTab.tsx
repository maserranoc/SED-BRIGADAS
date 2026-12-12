import React from 'react';
import {SupervisorDashboardMetrics} from '../utils/calculations';

interface AvanceSemanasTabProps {
  metrics: SupervisorDashboardMetrics;
}

export const AvanceSemanasTab: React.FC<AvanceSemanasTabProps> = ({metrics}) => {
  const maxSemanaVal = Math.max(
    ...metrics.avancePorSemana.map((s) => Math.max(s.metaSemana, s.intervenidasSemana)),
    10
  );

  return (
    <div className="space-y-6">
      {/* Gráfico SVG nativo por las 7 semanas oficiales (C) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Avance por semana (S1–S7 · Jornada Lun–Sáb 06:00–14:00)
            </h2>
            <p className="text-xs text-slate-500">
              Áreas intervenidas frente a meta semanal propuesta en tus {metrics.totalSedesAsignadas} sedes.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-200 inline-block" /> Meta propuesta
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#0d9488] inline-block" /> Intervenidas
            </span>
          </div>
        </div>

        <svg
          viewBox="0 0 640 230"
          className="w-full h-auto"
          role="img"
          aria-label="Barras de avance por semana S1 a S7"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((f, idx) => {
            const y = 185 - f * 155;
            return (
              <g key={idx}>
                <line x1="48" y1={y} x2="625" y2={y} stroke="#E2E8F0" strokeWidth="1" />
                <text x="40" y={y + 4} textAnchor="end" fontSize="10" fill="#64748B" fontFamily="monospace">
                  {Math.round(maxSemanaVal * f)}
                </text>
              </g>
            );
          })}

          {metrics.avancePorSemana.map((item, i) => {
            const x = 58 + i * 81;
            const hMeta = (item.metaSemana / maxSemanaVal) * 155;
            const hReal = (item.intervenidasSemana / maxSemanaVal) * 155;
            return (
              <g key={item.semana.semana_id}>
                <rect x={x} y={185 - hMeta} width="24" height={Math.max(2, hMeta)} rx="3" fill="#E2E8F0" />
                <rect x={x + 28} y={185 - hReal} width="24" height={Math.max(2, hReal)} rx="3" fill="#0d9488" />
                <text x={x + 26} y="203" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f294a">
                  {item.semana.semana_id}
                </text>
                <text x={x + 26} y="218" textAnchor="middle" fontSize="9.5" fill="#64748B" fontFamily="monospace">
                  {item.fotos} fotos
                </text>
              </g>
            );
          })}
        </svg>

        {/* Tarjetas apilables de las 7 semanas */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 pt-2 border-t border-slate-100">
          {metrics.avancePorSemana.map((s) => (
            <div key={s.semana.semana_id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="flex items-center justify-between font-bold text-[#0f294a]">
                <span>{s.semana.semana_id} · {s.semana.actividad}</span>
                <span className="font-mono-tabular">{s.fotos} fotos</span>
              </div>
              <div className="text-slate-500 mt-0.5">{s.semana.etiqueta}</div>
              <div className="mt-1.5 font-mono-tabular text-slate-800">
                Intervenidas: <strong>{s.intervenidasSemana}</strong> / Meta: <strong>{s.metaSemana}</strong>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Avance por categoría y Ranking de sedes */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <h3 className="text-base font-bold text-slate-900">Avance por categoría (frentes)</h3>
          <div className="space-y-3">
            {metrics.avancePorCategoria.length === 0 ? (
              <p className="text-xs text-slate-500">Sin categorías cargadas para tu usuario.</p>
            ) : (
              metrics.avancePorCategoria.map((c) => (
                <div key={c.area} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">{c.area}</span>
                    <span className="font-mono-tabular text-slate-700">
                      {c.intervenidas} / {c.total} ({c.pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0f294a]"
                      style={{width: `${c.pct}%`}}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Ranking de sedes asignadas</h3>
            <span className="text-xs text-slate-500 font-mono-tabular">
              Sin avance: {metrics.sedesSinAvance.length}
            </span>
          </div>

          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {metrics.rankingSedes.length === 0 ? (
              <p className="text-xs text-slate-500">No hay sedes asignadas.</p>
            ) : (
              metrics.rankingSedes.map((r, idx) => (
                <div
                  key={r.sede.id_sede}
                  className="rounded-lg border border-slate-200 p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">
                      #{idx + 1} · ID {r.sede.id_sede} · {r.sede.institucion} ({r.sede.nombre_sede})
                    </span>
                    <span className="font-mono-tabular font-bold text-[#0d9488] shrink-0">
                      {r.pct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-[#0d9488]" style={{width: `${r.pct}%`}} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
