/**
 * Mis Visitas — servidor gratis en Google Apps Script.
 * Guarda cada visita en la hoja "Visitas" (una fila por visita, sin duplicar)
 * y las fotos en la carpeta de Drive "Mis Visitas - Fotos".
 * Pegar este código en Extensiones > Apps Script de tu Google Sheet nuevo.
 */
var HOJA = 'Visitas';
var CARPETA = 'Mis Visitas - Fotos';
var COLS = ['id', 'Fecha visita', 'Segmento', 'Canal', 'Cliente', 'Código', 'Ciudad', 'Pareto', 'Posición Pareto', 'KPI 4PM',
  'Exhibición barra', 'Menú', 'RRSS', 'Implementación imagen', 'Activación', 'Capacitación FBD',
  'Mueble de piso', 'Letrero exterior', 'Material POP', 'Degustación',
  'Fernet Branca', 'Branca Menta', 'Sernova', 'Carpano', 'Borghetti', 'Punt e Mes',
  'Precio Fernet 750', 'Precio Fernet 1000', 'Precio Carpano', 'Precio Sernova', 'Vaso Fernet', 'Vaso Carpano', 'Vaso Sernova',
  'Competencia', 'Acuerdo', 'Brandeo', 'Marca foco', 'Relacionamiento', 'Reporte stock', 'Observaciones', 'Próxima acción',
  'Fotos', 'Cliente nuevo', 'Borrada', 'Actualizada', 'JSON',
  'Latitud', 'Longitud', 'Precisión GPS (m)', 'Google Maps'];
// La columna JSON se queda en su lugar (46) para no mover tus visitas viejas; la ubicación va después.
var COL_JSON = COLS.indexOf('JSON') + 1;

var LIBRO = 'Mis Visitas'; // nombre de tu Google Sheet

// Sirve tanto si el script está dentro del Sheet como si es un proyecto aparte:
// busca el Sheet "Mis Visitas" en tu Drive (o lo crea) y recuerda su ID.
function libro_() {
  var act = SpreadsheetApp.getActiveSpreadsheet();
  if (act) return act;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (x) {} }
  var it = DriveApp.getFilesByType(MimeType.GOOGLE_SHEETS), ss = null;
  while (it.hasNext()) { var f = it.next(); if (f.getName() === LIBRO && !f.isTrashed()) { ss = SpreadsheetApp.open(f); break; } }
  if (!ss) ss = SpreadsheetApp.create(LIBRO);
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function hoja_() {
  var ss = libro_();
  var sh = ss.getSheetByName(HOJA);
  if (!sh) { sh = ss.insertSheet(HOJA); sh.appendRow(COLS); sh.setFrozenRows(1); sh.hideColumns(COL_JSON); }
  // Hoja vieja sin las columnas de ubicación: se agregan los títulos (no toca ninguna visita)
  if (sh.getMaxColumns() < COLS.length) sh.insertColumnsAfter(sh.getMaxColumns(), COLS.length - sh.getMaxColumns());
  if (sh.getRange(1, COLS.length).getValue() !== COLS[COLS.length - 1]) sh.getRange(1, 1, 1, COLS.length).setValues([COLS]);
  return sh;
}
function carpeta_() {
  var it = DriveApp.getFoldersByName(CARPETA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CARPETA);
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function fila_(v) {
  var e = v.ejec || {}, p = v.precios || {}, d = v.det || {}, o = v.porta || {}, u = v.ubic;
  var k4 = v.seg === 'ON' && e.barra === 'SI' && e.menu === 'SI' && e.imagen === 'SI' ? 'SI' : '';
  return [v.id, v.fecha, v.seg, v.canal, v.cliente, v.codigo || '', v.ciudad, v.pareto, v.pareto_pos || '', k4,
    e.barra, e.menu, e.rrss, e.imagen, e.activacion, e.capacitacion, e.mueble, e.letrero, e.pop, e.degustacion,
    o['Fernet Branca'], o['Branca Menta'], o['Sernova'], o['Carpano'], o['Borghetti'], o['Punt e Mes'],
    p.f750, p.f1000, p.carpano, p.sernova, p.v_fernet, p.v_carpano, p.v_sernova,
    (v.comp || []).map(function (c) { return c.m + (c.pres ? ' ' + c.pres : '') + (c.p != null ? ' (bot. ' + c.p + ')' : '') + (c.v != null ? ' (vaso ' + c.v + ')' : ''); }).join(' | '),
    d.acuerdo, d.brandeo, d.marca_foco, d.relacionamiento, d.reporte_stock, d.observaciones, d.proxima,
    (v.fotos || []).map(function (f) { return f.url || ''; }).filter(String).join(' '),
    v.nuevo ? 'SI' : '', v.deleted ? 'SI' : '', new Date(v.updatedAt || Date.now()), JSON.stringify(v),
    u ? u.lat : '', u ? u.lng : '', u ? u.prec : '',
    u ? 'https://www.google.com/maps/search/?api=1&query=' + u.lat + ',' + u.lng : '']
    .map(function (x) { return x == null ? '' : x; });
}


// ---------- Bajas (hoja "Bajas": una fila por baja, sin duplicar) ----------
var HOJA_BAJAS = 'Bajas';
var COLS_BAJAS = ['id', 'Fecha', 'ItemCode', 'ItemName', 'Cantidad', 'Motivo', 'Cliente', 'Código cliente', 'Nota', 'Borrada', 'Actualizada', 'JSON'];
function hojaBajas_() {
  var ss = libro_(); var sh = ss.getSheetByName(HOJA_BAJAS);
  if (!sh) { sh = ss.insertSheet(HOJA_BAJAS); sh.appendRow(COLS_BAJAS); sh.setFrozenRows(1); sh.hideColumns(COLS_BAJAS.length); }
  return sh;
}
function filaBaja_(b) {
  return [b.id, b.fecha, b.codigo, b.nombre, b.cant, b.motivo, b.cliente, b.cliCodigo, b.obs, b.deleted ? 'SI' : '',
    new Date(b.updatedAt || Date.now()), JSON.stringify(b)].map(function (x) { return x == null ? '' : x; });
}

function doPost(e) {
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var b = JSON.parse(e.postData.contents);
    if (b.action === 'upsert') {
      var sh = hoja_(); var n = sh.getLastRow();
      var ids = n > 1 ? sh.getRange(2, 1, n - 1, 1).getValues().map(function (r) { return r[0]; }) : [];
      var nuevas = [];
      b.visitas.forEach(function (v) {
        delete v.synced;
        var i = ids.indexOf(v.id);
        if (i >= 0) sh.getRange(i + 2, 1, 1, COLS.length).setValues([fila_(v)]);
        else nuevas.push(fila_(v));
      });
      if (nuevas.length) sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, COLS.length).setValues(nuevas);
      return json_({ ok: true, n: b.visitas.length });
    }
    if (b.action === 'foto') {
      var f = carpeta_();
      var existe = f.getFilesByName(b.id + '.jpg');
      var file = existe.hasNext() ? existe.next()
        : f.createFile(Utilities.newBlob(Utilities.base64Decode(b.data.split(',')[1]), 'image/jpeg', b.id + '.jpg'));
      return json_({ ok: true, url: file.getUrl() });
    }
    if (b.action === 'bajas') {
      var shb = hojaBajas_(); var nb = shb.getLastRow();
      var idsb = nb > 1 ? shb.getRange(2, 1, nb - 1, 1).getValues().map(function (r) { return r[0]; }) : [];
      var nuevasb = [];
      b.bajas.forEach(function (x) {
        var i = idsb.indexOf(x.id);
        if (i >= 0) shb.getRange(i + 2, 1, 1, COLS_BAJAS.length).setValues([filaBaja_(x)]);
        else nuevasb.push(filaBaja_(x));
      });
      if (nuevasb.length) shb.getRange(shb.getLastRow() + 1, 1, nuevasb.length, COLS_BAJAS.length).setValues(nuevasb);
      return json_({ ok: true, n: b.bajas.length });
    }
    return json_({ ok: false, error: 'acción desconocida' });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally { lock.releaseLock(); }
}

// Recuperar todas las visitas (por si cambias de celular)
function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'list') {
    var sh = hoja_(); var n = sh.getLastRow();
    var vs = n > 1 ? sh.getRange(2, COL_JSON, n - 1, 1).getValues().map(function (r) { try { return JSON.parse(r[0]); } catch (x) { return null; } }).filter(Boolean) : [];
    return json_({ ok: true, visitas: vs });
  }
  if (e && e.parameter && e.parameter.action === 'bajas') {
    var shb = hojaBajas_(); var nb = shb.getLastRow();
    var bs = nb > 1 ? shb.getRange(2, COLS_BAJAS.length, nb - 1, 1).getValues().map(function (r) { try { return JSON.parse(r[0]); } catch (x) { return null; } }).filter(Boolean) : [];
    return json_({ ok: true, bajas: bs });
  }
  return json_({ ok: true, app: 'Mis Visitas' });
}

// Carga tus visitas históricas desde el archivo "historico-visitas-2026.json" de tu Drive (sin duplicar).
function importarHistorico() {
  var it = DriveApp.getFilesByName('historico-visitas-2026.json');
  if (!it.hasNext()) throw new Error('No encuentro historico-visitas-2026.json en tu Drive');
  var data = JSON.parse(it.next().getBlob().getDataAsString('UTF-8'));
  var vs = data.visitas || [];
  for (var i = 0; i < vs.length; i += 100) {
    doPost({ postData: { contents: JSON.stringify({ action: 'upsert', visitas: vs.slice(i, i + 100) }) } });
  }
  Logger.log('Importadas ' + vs.length + ' visitas en la hoja "' + HOJA + '" de "' + libro_().getName() + '".');
}

// Ejecuta esta función UNA vez desde el editor (botón ▶ Ejecutar) para dar permisos y crear la hoja y la carpeta.
function probar() {
  hoja_(); carpeta_();
  Logger.log('Todo listo: hoja "' + HOJA + '" y carpeta "' + CARPETA + '" creadas.');
}
