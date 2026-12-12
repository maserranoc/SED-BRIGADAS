/**
 * Backend Google Apps Script (Web App) - Control de Brigadas BD_18 (Kennedy, Bogotá)
 * Acceso exclusivo para SUPERVISORES.
 *
 * NOTAS DE AUDITORÍA (VERIFICAR en documentación oficial de Google Apps Script):
 * - POST desde PWA usa Content-Type: text/plain con cuerpo JSON (evita preflight CORS).
 * - doPost no expone encabezados HTTP en Apps Script; las credenciales viajan en el cuerpo JSON.
 * - Hash SHA-256 con Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ...).
 * - Sesiones temporales con CacheService.getScriptCache().
 * - Importación directa de .xlsx en Apps Script requiere habilitar el servicio avanzado Drive API
 *   (Drive.Files.copy con mimeType Google Sheets), o bien usar el importador integrado en la PWA (bootstrap_bd18).
 */

var ZONA_HORARIA = 'America/Bogota';
var RESULTADOS_PERMITIDOS = ['SI', 'NO', 'NA'];

var ESQUEMA_HOJAS = {
  CONFIG: {
    headers: ['clave', 'valor'],
    validacion: ['VALIDACION_REGLA: clave única', 'Valor editable (token_servidor no debe exponerse en cliente)']
  },
  SEDES: {
    headers: ['id_sede', 'institucion', 'nombre_sede', 'ord_sede', 'localidad', 'supervisor_codigo'],
    validacion: ['VALIDACION_REGLA: entero único (76 sedes)', 'Institución BD_18', 'Nombre sede', 'A|B|C|D', 'KENNEDY', 'Código supervisor o INDETERMINADO']
  },
  INVENTARIO_AREAS: {
    headers: ['id_sede', 'grupo', 'area', 'prioridad_texto', 'cantidad', 'm2_promedio', 'aplica'],
    validacion: ['VALIDACION_REGLA: id_sede válido (532 filas)', 'Grupo BD_18', '7 categorías fijas', 'Prioridad tal cual Excel', 'Entero >= 0', 'Número >= 0', 'TRUE|FALSE (FALSE si cantidad=0)']
  },
  SEMANAS: {
    headers: ['semana_id', 'etiqueta', 'fecha_inicio', 'fecha_fin', 'actividad'],
    validacion: ['VALIDACION_REGLA: S1..S7', 'dd/mm/aaaa - dd/mm/aaaa', 'YYYY-MM-DD', 'YYYY-MM-DD', 'Brigadas|Repaso']
  },
  VENTANAS_PRIORIDAD: {
    headers: ['prioridad_texto', 'semana_inicio', 'semana_fin', 'origen', 'validada'],
    validacion: ['VALIDACION_REGLA: texto prioridad', 'Entero 1..6', 'Entero 1..6', 'ARCHIVO|PROPUESTA', 'TRUE|FALSE']
  },
  METAS_SEMANALES: {
    headers: ['id_sede', 'semana_id', 'area', 'meta_cantidad', 'origen', 'validada'],
    validacion: ['VALIDACION_REGLA: id_sede válido', 'S1..S6', 'Categoría con aplica=TRUE', 'Entero >= 0 (suma = CANTIDAD)', 'PROPUESTA|ARCHIVO', 'TRUE|FALSE']
  },
  AVANCE: {
    headers: ['avance_id', 'id_sede', 'semana_id', 'area', 'cantidad_intervenida', 'observacion', 'usuario', 'device_id', 'ts'],
    validacion: ['VALIDACION_REGLA: UUID único', 'id_sede asignado', 'S1..S7', 'Categoría válida', 'Entero >= 0 (acumulado <= CANTIDAD)', 'Texto', 'supervisor_codigo', 'device_id', 'ISO timestamp servidor']
  },
  CRITERIOS: {
    headers: ['criterio_id', 'nombre', 'descripcion', 'peso', 'activo'],
    validacion: ['VALIDACION_REGLA: C1..Cn', 'Nombre corto', 'Descripción', 'Número > 0', 'TRUE|FALSE']
  },
  EVALUACION: {
    headers: ['eval_id', 'id_sede', 'semana_id', 'area', 'criterio_id', 'resultado', 'usuario', 'ts'],
    validacion: ['VALIDACION_REGLA: UUID único', 'id_sede asignado', 'S1..S7', 'Categoría', 'criterio_id activo', 'SI|NO|NA', 'supervisor_codigo', 'ISO timestamp servidor']
  },
  REPORTES_SEMANALES: {
    headers: ['reporte_id', 'id_sede', 'semana_id', 'observaciones', 'pct_avance', 'pct_evaluacion', 'usuario', 'ts'],
    validacion: ['VALIDACION_REGLA: UUID único', 'id_sede asignado', 'S1..S7 (CUMPLIDA)', 'Texto observaciones', '0..100', '0..100 o vacío', 'supervisor_codigo', 'ISO timestamp servidor']
  },
  EVIDENCIAS: {
    headers: ['evidencia_id', 'reporte_id', 'id_sede', 'semana_id', 'drive_file_id', 'url', 'nombre_archivo', 'mime', 'bytes', 'ts'],
    validacion: ['VALIDACION_REGLA: UUID único', 'reporte_id', 'id_sede', 'S1..S7', 'Drive file ID', 'URL Drive', 'Nombre archivo', 'image/*', 'Entero > 0', 'ISO timestamp servidor']
  },
  USUARIOS: {
    headers: ['usuario_id', 'nombre', 'supervisor_codigo', 'pin_hash', 'activo'],
    validacion: ['VALIDACION_REGLA: único', 'Nombre supervisor', 'Código igual a SEDES.supervisor_codigo', 'SHA-256 hex (nunca texto plano)', 'TRUE|FALSE']
  },
  ASIGNACION_SEDES: {
    headers: ['id_sede', 'supervisor_codigo', 'origen'],
    validacion: ['VALIDACION_REGLA: id_sede único', 'supervisor_codigo (sin INDETERMINADO)', 'EXCEL_BD18|MANUAL']
  }
};

/**
 * Inicializa las 13 pestañas, fila de validación y datos base verificados (Semanas C, Ventanas, Criterios, Config).
 */
function inicializarHojas() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var nombres = Object.keys(ESQUEMA_HOJAS);

  for (var i = 0; i < nombres.length; i++) {
    var nombre = nombres[i];
    var def = ESQUEMA_HOJAS[nombre];
    var sheet = ss.getSheetByName(nombre);
    if (!sheet) sheet = ss.insertSheet(nombre);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(def.headers);
      sheet.appendRow(def.validacion);
      sheet.setFrozenRows(2);
      sheet.getRange(1, 1, 1, def.headers.length).setFontWeight('bold').setBackground('#0F294A').setFontColor('#FFFFFF');
      sheet.getRange(2, 1, 1, def.validacion.length).setFontStyle('italic').setBackground('#F1F5F9').setFontColor('#475569');
    }
  }

  aplicarReglasDataValidation_(ss);
  cargarConfiguracionBase_(ss);
}

function aplicarReglasDataValidation_(ss) {
  var shEval = ss.getSheetByName('EVALUACION');
  if (shEval) {
    var ruleRes = SpreadsheetApp.newDataValidation().requireValueInList(RESULTADOS_PERMITIDOS, true).setAllowInvalid(false).build();
    shEval.getRange('F3:F10000').setDataValidation(ruleRes);
  }
}

function cargarConfiguracionBase_(ss) {
  var shConfig = ss.getSheetByName('CONFIG');
  if (shConfig.getLastRow() <= 2) {
    var tokenServidor = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    var cfgRows = [
      ['token_servidor', tokenServidor],
      ['drive_folder_id', 'REEMPLAZAR_CON_ID_CARPETA_DRIVE'],
      ['fecha_inicio', '2026-12-01'],
      ['fecha_fin', '2027-01-16'],
      ['festivos', ''],
      ['umbral_semana_pct', '100'],
      ['min_fotos_semana', '1'],
      ['max_fotos_semana', '10'],
      ['foto_lado_max_px', '1600'],
      ['foto_calidad_jpeg', '0.8'],
      ['zona_horaria', 'America/Bogota']
    ];
    shConfig.getRange(3, 1, cfgRows.length, 2).setValues(cfgRows);
  }

  var shSem = ss.getSheetByName('SEMANAS');
  if (shSem.getLastRow() <= 2) {
    var semRows = [
      ['S1', '01/12/2026 – 05/12/2026', '2026-12-01', '2026-12-05', 'Brigadas'],
      ['S2', '07/12/2026 – 12/12/2026', '2026-12-07', '2026-12-12', 'Brigadas'],
      ['S3', '14/12/2026 – 19/12/2026', '2026-12-14', '2026-12-19', 'Brigadas'],
      ['S4', '21/12/2026 – 26/12/2026', '2026-12-21', '2026-12-26', 'Brigadas'],
      ['S5', '28/12/2026 – 02/01/2027', '2026-12-28', '2027-01-02', 'Brigadas'],
      ['S6', '04/01/2027 – 09/01/2027', '2027-01-04', '2027-01-09', 'Brigadas'],
      ['S7', '11/01/2027 – 16/01/2027', '2027-01-11', '2027-01-16', 'Repaso']
    ];
    shSem.getRange(3, 1, semRows.length, 5).setValues(semRows);
  }

  var shVent = ss.getSheetByName('VENTANAS_PRIORIDAD');
  if (shVent.getLastRow() <= 2) {
    var ventRows = [
      ['ALTA (1 y 2 sem Dic)', 1, 2, 'ARCHIVO', false],
      ['MEDIA ( 2 Sem Dic )', 2, 2, 'ARCHIVO', false],
      ['BAJA', 3, 6, 'PROPUESTA', false]
    ];
    shVent.getRange(3, 1, ventRows.length, 5).setValues(ventRows);
  }

  var shCrit = ss.getSheetByName('CRITERIOS');
  if (shCrit.getLastRow() <= 2) {
    var critRows = [
      ['C1', 'Áreas intervenidas completas', 'Áreas intervenidas completas según el inventario (PROPUESTA - validar)', 1, true],
      ['C2', 'Resultado visual conforme', 'Resultado visual conforme: limpio, sin residuos (PROPUESTA - validar)', 1, true],
      ['C3', 'Jornada 06:00-14:00', 'Cumplió la franja horaria 06:00 a. m. - 02:00 p. m. (PROPUESTA - validar)', 1, true],
      ['C4', 'Novedades registradas', 'Novedades registradas en observación (PROPUESTA - validar)', 1, true]
    ];
    shCrit.getRange(3, 1, critRows.length, 5).setValues(critRows);
  }

  var shUsers = ss.getSheetByName('USUARIOS');
  if (shUsers.getLastRow() <= 2) {
    // Ejemplo de creación de supervisor con hash SHA-256 (cambiar PIN antes de producción)
    var pinHashDemo = sha256HexServer_('2026');
    shUsers.getRange(3, 1, 1, 5).setValues([
      ['USR-SUP18', 'Supervisor 18 (Cambiar PIN)', 'SUPERVISOR18', pinHashDemo, true]
    ]);
  }
}

/**
 * Helper administrativo para crear o actualizar el PIN de un supervisor guardando únicamente su hash SHA-256.
 */
function registrarPinSupervisor(supervisorCodigo, nombre, pinPlano) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('USUARIOS');
  var hash = sha256HexServer_(String(pinPlano));
  var rows = sh.getLastRow() > 2 ? sh.getRange(3, 1, sh.getLastRow() - 2, 5).getValues() : [];
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][2]).trim().toUpperCase() === String(supervisorCodigo).trim().toUpperCase()) {
      sh.getRange(i + 3, 2, 1, 4).setValues([[nombre, supervisorCodigo.toUpperCase(), hash, true]]);
      return;
    }
  }
  sh.appendRow(['USR-' + supervisorCodigo.toUpperCase(), nombre, supervisorCodigo.toUpperCase(), hash, true]);
}

function sha256HexServer_(texto) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < raw.length; i++) {
    var b = raw[i];
    if (b < 0) b += 256;
    var s = b.toString(16);
    if (s.length === 1) s = '0' + s;
    hex += s;
  }
  return hex;
}

/**
 * Importación opcional directa desde archivo bdied.xlsx almacenado en Google Drive.
 * VERIFICAR en documentación oficial: requiere activar el Servicio Avanzado "Drive API" (v2/v3) en Apps Script.
 */
function importarDesdeBdiedEnDrive(driveXlsxFileId) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!driveXlsxFileId) throw new Error('Debe indicar el ID del archivo bdied.xlsx en Google Drive.');
  // Convierte temporalmente el xlsx a Google Sheet usando Drive Advanced Service
  var tempFile = Drive.Files.copy(
    { title: 'TEMP_BD18_IMPORT_' + Date.now(), mimeType: MimeType.GOOGLE_SHEETS },
    driveXlsxFileId
  );
  try {
    var tempSs = SpreadsheetApp.openById(tempFile.id);
    var bd18 = tempSs.getSheetByName('BD_18');
    if (!bd18) throw new Error('No se encontró la hoja BD_18 en bdied.xlsx.');
    var values = bd18.getDataRange().getValues();
    if (values.length < 2) throw new Error('BD_18 está vacía.');
    var headers = values[0].map(function (h) { return String(h).trim().toUpperCase(); });
    var idx = {
      loc: headers.indexOf('LOCALIDAD'),
      id: headers.indexOf('ID'),
      inst: headers.indexOf('NOMBRE INSTITUCIÓN EDUCATIVA'),
      sede: headers.indexOf('NOMBRE_SEDE'),
      ord: headers.indexOf('ORD_SEDE'),
      grp: headers.indexOf('GRUPO'),
      area: headers.indexOf('ÁREAS'),
      prio: headers.indexOf('PRIORIDAD'),
      cant: headers.indexOf('CANTIDAD'),
      m2: headers.indexOf('METROS CUADRADO PROMEDIO'),
      sup: headers.indexOf('SUPERVISOR')
    };

    var sedesMap = {};
    var invRows = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var idSede = Number(row[idx.id]);
      if (!idSede) continue;
      var sup = String(row[idx.sup] || 'INDETERMINADO').trim();
      if (!sedesMap[idSede]) {
        sedesMap[idSede] = [
          idSede,
          String(row[idx.inst] || ''),
          String(row[idx.sede] || ''),
          String(row[idx.ord] || ''),
          String(row[idx.loc] || ''),
          sup
        ];
      }
      var cant = Number(row[idx.cant]) || 0;
      invRows.push([
        idSede,
        String(row[idx.grp] || ''),
        String(row[idx.area] || ''),
        String(row[idx.prio] || ''),
        cant,
        Number(row[idx.m2]) || 0,
        cant > 0
      ]);
    }
    aplicarImportacionNoDestructiva_(ss, Object.keys(sedesMap).map(function (k) { return sedesMap[k]; }), invRows);
  } finally {
    DriveApp.getFileById(tempFile.id).setTrashed(true);
  }
}

function aplicarImportacionNoDestructiva_(ss, sedeRows, invRows) {
  // T13: Actualiza SEDES, INVENTARIO_AREAS, ASIGNACION_SEDES y METAS propuestas SIN tocar AVANCE, EVALUACION ni EVIDENCIAS.
  var shSedes = ss.getSheetByName('SEDES');
  if (shSedes.getLastRow() > 2) shSedes.getRange(3, 1, shSedes.getLastRow() - 2, 6).clearContent();
  if (sedeRows.length > 0) shSedes.getRange(3, 1, sedeRows.length, 6).setValues(sedeRows);

  var shInv = ss.getSheetByName('INVENTARIO_AREAS');
  if (shInv.getLastRow() > 2) shInv.getRange(3, 1, shInv.getLastRow() - 2, 7).clearContent();
  if (invRows.length > 0) shInv.getRange(3, 1, invRows.length, 7).setValues(invRows);

  var asigRows = [];
  for (var i = 0; i < sedeRows.length; i++) {
    var sup = String(sedeRows[i][5] || '').trim().toUpperCase();
    if (sup && sup !== 'INDETERMINADO') {
      asigRows.push([sedeRows[i][0], sup, 'EXCEL_BD18']);
    }
  }
  var shAsig = ss.getSheetByName('ASIGNACION_SEDES');
  if (shAsig.getLastRow() > 2) shAsig.getRange(3, 1, shAsig.getLastRow() - 2, 3).clearContent();
  if (asigRows.length > 0) shAsig.getRange(3, 1, asigRows.length, 3).setValues(asigRows);
}

function doGet(e) {
  return jsonOut_({
    ok: true,
    service: 'Brigadas BD_18 Supervisores (Kennedy, Bogotá)',
    nota: 'Use POST con Content-Type: text/plain.'
  });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ ok: false, error: 'Payload vacío' });
    }
    var body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (err) {
      return jsonOut_({ ok: false, error: 'JSON inválido' });
    }
    if (!body || typeof body !== 'object') {
      return jsonOut_({ ok: false, error: 'Cuerpo JSON requerido' });
    }

    lock.waitLock(15000);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var cfg = leerConfig_(ss);
    var serverTs = Utilities.formatDate(new Date(), ZONA_HORARIA, "yyyy-MM-dd'T'HH:mm:ssXXX");
    var action = String(body.action || '');

    // Login exclusivo de supervisores (no requiere session_token previo)
    if (action === 'login_supervisor') {
      return handleLoginSupervisor_(ss, body, serverTs);
    }

    // Acciones administrativas con token_servidor
    if (action === 'ping' || action === 'bootstrap_bd18') {
      if (!cfg.token_servidor || String(body.token_servidor || '') !== String(cfg.token_servidor)) {
        return jsonOut_({ ok: false, error: 'token_servidor inválido' });
      }
      if (action === 'ping') return jsonOut_({ ok: true, server_ts: serverTs });
      return handleBootstrapBd18_(ss, body, serverTs);
    }

    // Acciones operativas: requieren session_token válido de supervisor
    var supCodigo = validarSesionSupervisor_(body.session_token, body.supervisor_codigo);
    if (!supCodigo) {
      return jsonOut_({ ok: false, error: 'Sesión de supervisor inválida o expirada' });
    }

    if (action === 'get_supervisor_state') {
      return handleGetSupervisorState_(ss, supCodigo, body, serverTs);
    }
    if (action === 'append_avance') {
      return handleAppendAvance_(ss, supCodigo, body.evento, serverTs);
    }
    if (action === 'append_evaluacion') {
      return handleAppendEvaluacion_(ss, supCodigo, body.evaluaciones, serverTs);
    }
    if (action === 'submit_reporte_semanal') {
      return handleSubmitReporte_(ss, cfg, supCodigo, body, serverTs);
    }

    return jsonOut_({ ok: false, error: 'Acción no reconocida: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

function handleLoginSupervisor_(ss, body, serverTs) {
  var codigo = String(body.supervisor_codigo || '').trim().toUpperCase();
  var pinHash = String(body.pin_hash || '').trim().toLowerCase();
  if (!codigo || !pinHash) {
    return jsonOut_({ ok: false, error: 'Código de supervisor y PIN requeridos' });
  }
  var sh = ss.getSheetByName('USUARIOS');
  if (!sh || sh.getLastRow() <= 2) {
    return jsonOut_({ ok: false, error: 'No hay supervisores registrados en USUARIOS' });
  }
  var rows = sh.getRange(3, 1, sh.getLastRow() - 2, 5).getValues();
  for (var i = 0; i < rows.length; i++) {
    var supRow = String(rows[i][2] || '').trim().toUpperCase();
    var hashRow = String(rows[i][3] || '').trim().toLowerCase();
    var activo = rows[i][4] === true || String(rows[i][4]).toUpperCase() === 'TRUE';
    if (supRow === codigo && activo && hashRow === pinHash) {
      var sessionToken = Utilities.getUuid();
      CacheService.getScriptCache().put('SES_' + sessionToken, codigo, 21600);
      return jsonOut_({
        ok: true,
        server_ts: serverTs,
        data: {
          supervisor_codigo: codigo,
          nombre: String(rows[i][1] || codigo),
          session_token: sessionToken
        }
      });
    }
  }
  return jsonOut_({ ok: false, error: 'Código o PIN de supervisor incorrecto' });
}

function validarSesionSupervisor_(sessionToken, supervisorCodigo) {
  if (!sessionToken || !supervisorCodigo) return null;
  var stored = CacheService.getScriptCache().get('SES_' + String(sessionToken));
  if (!stored) return null;
  if (stored !== String(supervisorCodigo).trim().toUpperCase()) return null;
  return stored;
}

function obtenerSedesAsignadasMap_(ss, supCodigo) {
  var map = {};
  var shAsig = ss.getSheetByName('ASIGNACION_SEDES');
  if (shAsig && shAsig.getLastRow() > 2) {
    var rows = shAsig.getRange(3, 1, shAsig.getLastRow() - 2, 3).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][1]).trim().toUpperCase() === supCodigo) {
        map[Number(rows[i][0])] = true;
      }
    }
  }
  return map;
}

function handleBootstrapBd18_(ss, body, serverTs) {
  var sedeRows = (body.sedes || []).map(function (s) {
    return [s.id_sede, s.institucion, s.nombre_sede, s.ord_sede, s.localidad, s.supervisor_codigo];
  });
  var invRows = (body.inventario || []).map(function (r) {
    return [r.id_sede, r.grupo, r.area, r.prioridad_texto, r.cantidad, r.m2_promedio, Boolean(r.aplica)];
  });
  aplicarImportacionNoDestructiva_(ss, sedeRows, invRows);

  if (Array.isArray(body.metas) && body.metas.length > 0) {
    var shMetas = ss.getSheetByName('METAS_SEMANALES');
    if (shMetas.getLastRow() > 2) shMetas.getRange(3, 1, shMetas.getLastRow() - 2, 6).clearContent();
    var mRows = body.metas.map(function (m) {
      return [m.id_sede, m.semana_id, m.area, m.meta_cantidad, m.origen, Boolean(m.validada)];
    });
    shMetas.getRange(3, 1, mRows.length, 6).setValues(mRows);
  }
  return jsonOut_({ ok: true, server_ts: serverTs, data: { sedes: sedeRows.length, inventario: invRows.length } });
}

function handleGetSupervisorState_(ss, supCodigo, body, serverTs) {
  var asignadasMap = obtenerSedesAsignadasMap_(ss, supCodigo);
  var todasSedes = leerTabla_(ss.getSheetByName('SEDES'), ['id_sede', 'institucion', 'nombre_sede', 'ord_sede', 'localidad', 'supervisor_codigo']);
  var sedesSup = todasSedes.filter(function (s) { return Boolean(asignadasMap[Number(s.id_sede)]); });

  var pagina = Math.max(1, Number(body.pagina) || 1);
  var pageSize = Math.min(50, Math.max(1, Number(body.page_size) || 25));
  var start = (pagina - 1) * pageSize;
  var sliceSedes = sedesSup.slice(start, start + pageSize);
  var sliceMap = {};
  for (var i = 0; i < sliceSedes.length; i++) sliceMap[Number(sliceSedes[i].id_sede)] = true;

  var filtrarPorSede = function (arr) {
    return arr.filter(function (r) { return Boolean(sliceMap[Number(r.id_sede)]); });
  };

  return jsonOut_({
    ok: true,
    server_ts: serverTs,
    data: {
      sedes: sliceSedes,
      inventario: filtrarPorSede(leerTabla_(ss.getSheetByName('INVENTARIO_AREAS'), ['id_sede', 'grupo', 'area', 'prioridad_texto', 'cantidad', 'm2_promedio', 'aplica'])),
      metas: filtrarPorSede(leerTabla_(ss.getSheetByName('METAS_SEMANALES'), ['id_sede', 'semana_id', 'area', 'meta_cantidad', 'origen', 'validada'])),
      avance: filtrarPorSede(leerTabla_(ss.getSheetByName('AVANCE'), ['avance_id', 'id_sede', 'semana_id', 'area', 'cantidad_intervenida', 'observacion', 'usuario', 'device_id', 'server_ts'], true)),
      evaluaciones: filtrarPorSede(leerTabla_(ss.getSheetByName('EVALUACION'), ['eval_id', 'id_sede', 'semana_id', 'area', 'criterio_id', 'resultado', 'usuario', 'server_ts'], true)),
      reportes: filtrarPorSede(leerTabla_(ss.getSheetByName('REPORTES_SEMANALES'), ['reporte_id', 'id_sede', 'semana_id', 'observaciones', 'pct_avance', 'pct_evaluacion', 'usuario', 'ts'], true)),
      evidencias: filtrarPorSede(leerTabla_(ss.getSheetByName('EVIDENCIAS'), ['evidencia_id', 'reporte_id', 'id_sede', 'semana_id', 'drive_file_id', 'url', 'nombre_archivo', 'mime', 'bytes', 'ts'], true)),
      criterios: pagina === 1 ? leerTabla_(ss.getSheetByName('CRITERIOS'), ['criterio_id', 'nombre', 'descripcion', 'peso', 'activo']) : [],
      pagina: pagina,
      totalSedes: sedesSup.length,
      hasMore: start + pageSize < sedesSup.length
    }
  });
}

function handleAppendAvance_(ss, supCodigo, ev, serverTs) {
  if (!ev || !ev.avance_id) return jsonOut_({ ok: false, error: 'avance_id UUID requerido' });
  var idSede = Number(ev.id_sede);
  var asignadas = obtenerSedesAsignadasMap_(ss, supCodigo);
  if (!asignadas[idSede]) {
    return jsonOut_({ ok: false, error: 'Acceso denegado: la sede ' + idSede + ' no está asignada a ' + supCodigo });
  }

  var cant = Number(ev.cantidad_intervenida);
  if (!Number.isInteger(cant) || cant < 0) {
    return jsonOut_({ ok: false, error: 'cantidad_intervenida debe ser un entero >= 0' });
  }

  var invRow = buscarInventario_(ss, idSede, ev.area);
  if (!invRow || !invRow.aplica) {
    return jsonOut_({ ok: false, error: 'Categoría inexistente o marcada No aplica (CANTIDAD=0)' });
  }

  var shAva = ss.getSheetByName('AVANCE');
  if (existeUuid_(shAva, 1, ev.avance_id)) {
    return jsonOut_({ ok: true, deduplicated: true, server_ts: serverTs });
  }

  // T6: Validar que el acumulado vigente + nueva cantidad no supere CANTIDAD
  var acumuladoActual = sumarAcumuladoSedeArea_(shAva, idSede, ev.area);
  if (acumuladoActual + cant > invRow.cantidad) {
    return jsonOut_({
      ok: false,
      error: 'Rechazado (T6): acumulado (' + (acumuladoActual + cant) + ') supera inventario (' + invRow.cantidad + ').'
    });
  }

  shAva.appendRow([
    ev.avance_id,
    idSede,
    String(ev.semana_id),
    invRow.area,
    cant,
    String(ev.observacion || ''),
    supCodigo,
    String(ev.device_id || ''),
    serverTs
  ]);
  return jsonOut_({ ok: true, server_ts: serverTs });
}

function handleAppendEvaluacion_(ss, supCodigo, items, serverTs) {
  if (!Array.isArray(items) || items.length === 0) return jsonOut_({ ok: false, error: 'Lista vacía' });
  var asignadas = obtenerSedesAsignadasMap_(ss, supCodigo);
  var shEval = ss.getSheetByName('EVALUACION');
  var inserted = 0;

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!asignadas[Number(it.id_sede)]) {
      return jsonOut_({ ok: false, error: 'Sede no asignada al supervisor: ' + it.id_sede });
    }
    if (!it.eval_id || RESULTADOS_PERMITIDOS.indexOf(it.resultado) === -1) {
      return jsonOut_({ ok: false, error: 'Resultado inválido en evaluación' });
    }
    if (existeUuid_(shEval, 1, it.eval_id)) continue;

    shEval.appendRow([
      it.eval_id,
      Number(it.id_sede),
      String(it.semana_id),
      String(it.area),
      String(it.criterio_id),
      it.resultado,
      supCodigo,
      serverTs
    ]);
    inserted++;
  }
  return jsonOut_({ ok: true, server_ts: serverTs, data: { inserted: inserted } });
}

function handleSubmitReporte_(ss, cfg, supCodigo, body, serverTs) {
  var rep = body.reporte;
  var evids = body.evidencias;
  if (!rep || !rep.reporte_id || !rep.id_sede || !rep.semana_id) {
    return jsonOut_({ ok: false, error: 'Datos de reporte incompletos' });
  }
  var idSede = Number(rep.id_sede);
  var asignadas = obtenerSedesAsignadasMap_(ss, supCodigo);
  if (!asignadas[idSede]) {
    return jsonOut_({ ok: false, error: 'Acceso denegado a sede ' + idSede });
  }

  var minFotos = Number(cfg.min_fotos_semana) || 1;
  var maxFotos = Number(cfg.max_fotos_semana) || 10;
  if (!Array.isArray(evids) || evids.length < minFotos || evids.length > maxFotos) {
    return jsonOut_({ ok: false, error: 'Cantidad de fotos fuera de rango (' + minFotos + '..' + maxFotos + ')' });
  }

  var shRep = ss.getSheetByName('REPORTES_SEMANALES');
  if (existeUuid_(shRep, 1, rep.reporte_id)) {
    return jsonOut_({ ok: true, deduplicated: true, server_ts: serverTs });
  }

  var folderId = String(body.drive_folder_id || cfg.drive_folder_id || '').trim();
  if (!folderId || folderId === 'NO_DETERMINADO' || folderId === 'REEMPLAZAR_CON_ID_CARPETA_DRIVE') {
    return jsonOut_({ ok: false, error: 'drive_folder_id no configurado' });
  }

  var rootFolder = DriveApp.getFolderById(folderId);
  var subFolderName = 'Sede_' + idSede;
  var iter = rootFolder.getFoldersByName(subFolderName);
  var sedeFolder = iter.hasNext() ? iter.next() : rootFolder.createFolder(subFolderName);

  var shEvi = ss.getSheetByName('EVIDENCIAS');
  var uploaded = [];

  for (var i = 0; i < evids.length; i++) {
    var ev = evids[i];
    if (!ev.mime || String(ev.mime).indexOf('image/') !== 0) {
      return jsonOut_({ ok: false, error: 'Archivo rechazado: no es imagen (' + ev.mime + ')' });
    }
    if (existeUuid_(shEvi, 1, ev.evidencia_id)) continue;
    var blob = Utilities.newBlob(Utilities.base64Decode(ev.base64), ev.mime, rep.semana_id + '_' + ev.nombre_archivo);
    var file = sedeFolder.createFile(blob);
    var fileId = file.getId();
    var fileUrl = file.getUrl();

    shEvi.appendRow([
      ev.evidencia_id,
      rep.reporte_id,
      idSede,
      rep.semana_id,
      fileId,
      fileUrl,
      ev.nombre_archivo,
      ev.mime,
      ev.bytes,
      serverTs
    ]);
    uploaded.push({ evidencia_id: ev.evidencia_id, drive_file_id: fileId, url: fileUrl });
  }

  shRep.appendRow([
    rep.reporte_id,
    idSede,
    rep.semana_id,
    String(rep.observaciones || ''),
    Number(rep.pct_avance) || 0,
    rep.pct_evaluacion !== null && rep.pct_evaluacion !== undefined ? Number(rep.pct_evaluacion) : '',
    supCodigo,
    serverTs
  ]);

  return jsonOut_({ ok: true, server_ts: serverTs, data: { uploadedEvidencias: uploaded } });
}

function leerConfig_(ss) {
  var sh = ss.getSheetByName('CONFIG');
  var cfg = {};
  if (!sh || sh.getLastRow() <= 2) return cfg;
  var vals = sh.getRange(3, 1, sh.getLastRow() - 2, 2).getValues();
  for (var i = 0; i < vals.length; i++) {
    var k = String(vals[i][0] || '').trim();
    if (k) cfg[k] = String(vals[i][1] || '').trim();
  }
  return cfg;
}

function leerTabla_(sheet, keys, markSynced) {
  if (!sheet || sheet.getLastRow() <= 2) return [];
  var vals = sheet.getRange(3, 1, sheet.getLastRow() - 2, keys.length).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var obj = {};
    for (var j = 0; j < keys.length; j++) obj[keys[j]] = vals[i][j];
    if (markSynced) obj.sincronizado = true;
    if (obj.server_ts && !obj.ts) obj.ts = obj.server_ts;
    out.push(obj);
  }
  return out;
}

function existeUuid_(sheet, col, uuid) {
  if (!sheet || sheet.getLastRow() <= 2) return false;
  var vals = sheet.getRange(3, col, sheet.getLastRow() - 2, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim() === String(uuid).trim()) return true;
  }
  return false;
}

function buscarInventario_(ss, idSede, area) {
  var sh = ss.getSheetByName('INVENTARIO_AREAS');
  if (!sh || sh.getLastRow() <= 2) return null;
  var rows = sh.getRange(3, 1, sh.getLastRow() - 2, 7).getValues();
  var target = String(area || '').trim().toUpperCase();
  for (var i = 0; i < rows.length; i++) {
    if (Number(rows[i][0]) === idSede && String(rows[i][2]).trim().toUpperCase() === target) {
      return {
        area: String(rows[i][2]),
        cantidad: Number(rows[i][4]) || 0,
        aplica: rows[i][6] === true || String(rows[i][6]).toUpperCase() === 'TRUE'
      };
    }
  }
  return null;
}

function sumarAcumuladoSedeArea_(shAva, idSede, area) {
  if (!shAva || shAva.getLastRow() <= 2) return 0;
  var rows = shAva.getRange(3, 1, shAva.getLastRow() - 2, 5).getValues();
  var target = String(area || '').trim().toUpperCase();
  var sum = 0;
  for (var i = 0; i < rows.length; i++) {
    if (Number(rows[i][1]) === idSede && String(rows[i][3]).trim().toUpperCase() === target) {
      sum += Number(rows[i][4]) || 0;
    }
  }
  return sum;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
