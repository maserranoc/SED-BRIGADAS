import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {parseBdiedTextCsv} from '../src/utils/importers';
import {buildGoogleSheet13Workbook, SHEET_NAMES_13} from '../src/utils/sheetsWorkbook';

function main() {
  const srcPath = path.resolve(process.cwd(), 'public/assets/aistudio/bdied_dceae954');
  const outPath = path.resolve(process.cwd(), 'public/estructura_google_sheet_13_pestanas.xlsx');

  const csvText = fs.readFileSync(srcPath, 'utf8');
  const parsed = parseBdiedTextCsv(csvText);

  if (!parsed.validacion.pasaInvariantes) {
    console.error('Errores de invariantes:', parsed.validacion.errores);
    process.exit(1);
  }

  const wb = buildGoogleSheet13Workbook({
    sedes: parsed.sedes,
    inventario: parsed.inventario,
    metas: parsed.metasPropuestas,
    asignaciones: parsed.asignaciones,
  });

  XLSX.writeFile(wb, outPath);

  console.log(`Archivo generado: ${outPath}`);
  console.log(`Pestañas (${wb.SheetNames.length}): ${wb.SheetNames.join(', ')}`);
  console.log(
    `SEDES=${parsed.sedes.length}, INVENTARIO=${parsed.inventario.length}, METAS_PROPUESTAS=${parsed.metasPropuestas.length}, ASIGNACIONES=${parsed.asignaciones.length}`
  );
  console.log(`Anomalías detectadas=${parsed.validacion.anomalias.length}:`, parsed.validacion.anomalias);

  if (wb.SheetNames.join(',') !== SHEET_NAMES_13.join(',')) {
    throw new Error('Los nombres de las 13 pestañas no coinciden con el orden oficial.');
  }
}

main();
