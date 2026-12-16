/* Mis Visitas — app personal offline-first.
   Todo se guarda primero en el teléfono (IndexedDB) y después se sincroniza con Google Sheets. */
'use strict';

// ---------- Constantes ----------
const ON_CANALES = ['Night', 'HORECA', 'Eventos'];
const CIUDAD_DEF = 'Santa Cruz';
// Campos de ejecución según segmento (igual que tu Sheet)
const EJEC = {
  ON: [['barra', 'Exhibición en barra'], ['menu', 'Menú'], ['rrss', 'RRSS'], ['imagen', 'Implementación imagen'], ['activacion', 'Activación'], ['capacitacion', 'Capacitación FBD']],
  OFF: [['mueble', 'Mueble de piso'], ['letrero', 'Letrero exterior'], ['pop', 'Material POP'], ['degustacion', 'Degustación']],
};
const PORTA = ['Fernet Branca', 'Branca Menta', 'Sernova', 'Carpano', 'Borghetti', 'Punt e Mes'];
const RELAC = {
  ON: ['Dueños / Administradores', 'Staff (barstaff, meseros, guardias)', 'Comercial OFF-ON'],
  OFF: ['Reponedores / promotores PDV', 'Cliente / encargado', 'Distribución de exhibidores'],
};
const MARCAS_FOCO = ['Fernet Branca', 'Branca Menta', 'Carpano', 'Sernova', 'Borghetti', 'Punt e Mes'];
// KPI 4PM = visita ON con Exhibición en barra + Menú + Implementación imagen en SI (tu regla del Panel KPI)
const es4PM = (v) => v.seg === 'ON' && v.ejec?.barra === 'SI' && v.ejec?.menu === 'SI' && v.ejec?.imagen === 'SI';
const PRECIOS_BOT = [
  { k: 'f750', t: 'Fernet 750' }, { k: 'f1000', t: 'Fernet 1000' },
  { k: 'carpano', t: 'Carpano' }, { k: 'sernova', t: 'Sernova' },
];
const PRECIOS_VASO = [
  { k: 'v_fernet', t: 'Vaso Fernet' }, { k: 'v_carpano', t: 'Vaso Carpano' }, { k: 'v_sernova', t: 'Vaso Sernova' },
];
// Botones rápidos: las marcas que más aparecen en tu histórico
const COMPETENCIA = ['Buhero', 'Buhero Madero', 'Casa Real Etiqueta Negra', 'Ron Abuelo', 'Havana Club Reserva', 'Havana Club Especial',
  'Flor de Caña 4 años', 'Flor de Caña 5 años', '37 Lenguas', 'Fernet 1882', 'Fernet Capri', 'Fernet Rosemberg', 'Sky Vodka',
  'Stolichnaya', 'Cinzano', 'Martini Bianco'];
const RONES = ['havana', 'flor de cana', 'abuelo', 'bacardi', 'ron '];
const esRon = (m) => { const n = norm(m) + ' '; return RONES.some((r) => n.includes(r)) || n.startsWith('ron'); };
const CFG_DEF = {
  url: '',
  metas: { on: 40, off: 140, pareto: 20, k4pm: 40 },
  com: { basico: 4500, variable: 1125, w_on: 25, w_off: 25, w_pareto: 25, w_k4pm: 25, minimo: 0, tope: 100, tc: 6.96 },
};

// ---------- Utilidades ----------
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const hoy = () => { const d = new Date(); return ymd(d); };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtF = (s) => s ? s.split('-').reverse().join('/') : '';
const num = (v) => { if (v === '' || v == null) return null; const n = Number(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
const bs = (n) => 'Bs ' + (Math.round((n || 0) * 100) / 100).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n) => (isFinite(n) ? Math.round(n * 1000) / 10 : 0) + '%';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg, ms = 2500) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); }
function lunes(fechaStr) { const [y, m, d] = fechaStr.split('-').map(Number); const dt = new Date(y, m - 1, d); const w = (dt.getDay() + 6) % 7; dt.setDate(dt.getDate() - w); return ymd(dt); }

// ---------- Base local (IndexedDB) ----------
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('misvisitas', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('visitas', { keyPath: 'id' });
      d.createObjectStore('fotos', { keyPath: 'id' });
      d.createObjectStore('kv');
    };
    r.onsuccess = () => { db = r.result; res(db); };
    r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode); const s = t.objectStore(store); let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const dbAll = (store) => tx(store, 'readonly', (s) => reqP(s.getAll()));
const dbPut = (store, v, k) => tx(store, 'readwrite', (s) => reqP(k === undefined ? s.put(v) : s.put(v, k)));
const dbGet = (store, k) => tx(store, 'readonly', (s) => reqP(s.get(k)));

// ---------- Estado ----------
let CFG = structuredClone(CFG_DEF);
let BASE = { version: '', rows: [] };   // clientes
let byCode = new Map();
let VISITAS = [];                        // en memoria (sin fotos)
let form = null;                         // visita en edición

function setBase(b) {
  BASE = b; byCode = new Map();
  const c = b.cols;
  BASE.list = b.rows.map((r) => { const o = {}; c.forEach((k, i) => (o[k] = r[i])); o.busq = norm(o.nombre + ' ' + o.razon + ' ' + o.codigo); byCode.set(o.codigo, o); return o; });
}
function cliDe(v) { return v.codigo ? byCode.get(String(v.codigo).toUpperCase().trim()) : null; }
// Pareto SIEMPRE desde la base de ventas vigente (no se confía en el dato viejo)
function paretoDe(v) { const c = cliDe(v); return c ? { es: !!c.pareto, pos: c.pos, total: c.ptotal, canal: c.canal, ciudad: c.ciudad } : { es: false }; }
function ciudadDe(v) { const c = cliDe(v); return c ? c.ciudad : v.ciudad; }
function canalDe(v) { const c = cliDe(v); return c ? c.canal : v.canal; }
const segDeCanal = (canal) => (ON_CANALES.includes(canal) ? 'ON' : 'OFF');
function etiquetaPareto(c) { return c.pareto ? `Pareto #${c.pos} de ${c.canal} ${c.ciudad}` : 'No Pareto'; }

// ---------- Ubicación GPS (gratis: GPS del teléfono + enlace normal de Google Maps, sin llave de pago) ----------
const claveCli = (v) => (v.codigo ? String(v.codigo).toUpperCase().trim() : 'n:' + norm(v.cliente));
// Ubicación de cada cliente = la de su visita más reciente que tenga ubicación marcada
function ubicaciones() {
  const m = new Map();
  for (const v of VISITAS) if (!v.deleted && v.ubic && v.ubic.lat != null) {
    const k = claveCli(v), p = m.get(k);
    if (!p || v.fecha > p.fecha || (v.fecha === p.fecha && (v.createdAt || 0) > (p.createdAt || 0))) m.set(k, { ...v.ubic, fecha: v.fecha });
  }
  return m;
}
const mapsUrl = (u) => `https://www.google.com/maps/dir/?api=1&destination=${u.lat},${u.lng}`;
const btnMapa = (u, txt = '📍 Cómo llegar') => u ? `<a class="btn maps" href="${mapsUrl(u)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${txt}</a>` : '';
function leerGPS() {
  return new Promise((ok, mal) => {
    if (!navigator.geolocation) return mal(new Error('Este teléfono no permite GPS en la app'));
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, prec: Math.round(p.coords.accuracy || 0), t: Date.now() }),
      (e) => mal(new Error(e.code === 1 ? 'No diste permiso de ubicación a la app' : e.code === 3 ? 'El GPS tardó demasiado' : 'No se pudo leer el GPS')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
  });
}
// Ventana Sí / No (más clara que la del navegador)
function preguntar(titulo, texto, si = 'Sí', no = 'No') {
  return new Promise((ok) => {
    const d = document.createElement('div'); d.className = 'modal';
    d.innerHTML = `<div class="modal-box"><div class="modal-t">${titulo}</div><p>${texto}</p><div class="row2"><button class="btn ghost" data-r="0">${no}</button><button class="btn primary" data-r="1">${si}</button></div></div>`;
    d.querySelectorAll('button').forEach((b) => (b.onclick = () => { d.remove(); ok(b.dataset.r === '1'); }));
    document.body.appendChild(d);
  });
}

// ---------- Inicio ----------
async function init() {
  await openDB();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  const cfg = await dbGet('kv', 'config'); if (cfg) CFG = { ...CFG_DEF, ...cfg, metas: { ...CFG_DEF.metas, ...cfg.metas }, com: { ...CFG_DEF.com, ...cfg.com } };
  let base = await dbGet('kv', 'base');
  if (!base) base = { cols: [], rows: [] }; // la base de ventas NO se publica: se sube desde Ajustes (queda solo en el teléfono)
  setBase(base);
  VISITAS = await dbAll('visitas');
  RUTA = (await dbGet('kv', 'ruta')) || null;
  BAJAS = (await dbGet('kv', 'bajas')) || [];
  cargarProductos();
  await importarHistoricoSiHay();
  llenarSelects(); bindUI(); renderBusqueda(); renderSync(); bannerRuta();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.addEventListener('online', () => sincronizar());
  setInterval(() => sincronizar(true), 60000);
  if (CFG.url && !VISITAS.length) recuperar(); // celular nuevo: trae todo de tu Sheet
  sincronizar(true);
}

// Histórico migrado (historico.json se agrega en la Parte 2). Se importa una sola vez, sin duplicar.
async function importarHistoricoSiHay() {
  if (await dbGet('kv', 'historico_ok')) return;
  try {
    const r = await fetch('historico.json', { cache: 'no-store' }); if (!r.ok) return;
    const h = await r.json(); const ids = new Set(VISITAS.map((v) => v.id));
    for (const v of h.visitas) if (!ids.has(v.id)) { v.synced = false; await dbPut('visitas', v); }
    await dbPut('kv', true, 'historico_ok'); VISITAS = await dbAll('visitas');
    toast(`Histórico importado: ${h.visitas.length} visitas`);
  } catch (e) { /* sin histórico todavía */ }
}

function opciones(sel, vals, todos) { sel.innerHTML = (todos ? `<option value="">${todos}</option>` : '') + vals.map((v) => `<option>${esc(v)}</option>`).join(''); }
function llenarSelects() {
  const ciudades = [...new Set(BASE.list.map((c) => c.ciudad))].sort();
  const canales = [...new Set(BASE.list.map((c) => c.canal))].sort();
  opciones($('#fCiudad'), ciudades, 'Todas las ciudades'); $('#fCiudad').value = CIUDAD_DEF;
  opciones($('#fCanal'), canales, 'Todos los canales');
  opciones($('#nCiudad'), ciudades); $('#nCiudad').value = CIUDAD_DEF;
  opciones($('#nCanal'), canales);
  opciones($('#hCiudad'), ciudades, 'Todas las ciudades');
  opciones($('#pCiudad'), ciudades, 'Todas las ciudades');
  const mes = hoy().slice(0, 7); $('#hMes').value = mes; $('#pMes').value = mes;
  $('#baseInfo').textContent = `Base: ${BASE.version || '-'} · ${BASE.list.length} clientes · ${BASE.list.filter((c) => c.pareto).length} Pareto`;
}

// ---------- Navegación ----------
function ir(v) {
  $$('.view').forEach((x) => x.classList.remove('active')); $('#v-' + v).classList.add('active');
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  window.scrollTo(0, 0);
  if (v === 'historial') renderHistorial();
  if (v === 'panel') renderPanel();
  if (v === 'ajustes') renderAjustes();
  if (v === 'ruta') renderRuta();
  if (v === 'bajas') renderBajas();
}

function bindUI() {
  $$('#tabs button').forEach((b) => (b.onclick = () => ir(b.dataset.v)));
  ['#q', '#fCiudad', '#fCanal', '#fPareto'].forEach((s) => $(s).addEventListener('input', renderBusqueda));
  $('#btnNuevo').onclick = () => abrirVisita(null);
  $('#btnCancelar').onclick = () => { form = null; ir(volverA); volverA = 'registrar'; };
  $('#btnGuardar').onclick = guardarVisita;
  $$('#segBtns button').forEach((b) => (b.onclick = () => { form.seg = b.dataset.v; renderForm(); }));
  $('#fotoIn').onchange = agregarFoto;
  $('#compAdd').onclick = () => { const m = $('#compOtra').value.trim(); if (m) { toggleComp(m, true); $('#compOtra').value = ''; } };
  ['#hMes', '#hCiudad'].forEach((s) => $(s).addEventListener('input', renderHistorial));
  ['#pMes', '#pCiudad', '#prVista', '#prCanal'].forEach((s) => $(s).addEventListener('input', renderPanel));
  $('#btnSync').onclick = () => sincronizar(false);
  $('#btnRestore').onclick = recuperar;
  $('#cfgUrl').onchange = async () => { CFG.url = $('#cfgUrl').value.trim(); await guardarCfg(); if (!VISITAS.length) await recuperar(); sincronizar(false); };
  $('#baseIn').onchange = subirBase;
  $('#btnBackup').onclick = descargarRespaldo;
  $('#backupIn').onchange = cargarRespaldo;
  $('#btnReporte').onclick = reporteMensual;
  bindBajas();
}
async function guardarCfg() { await dbPut('kv', CFG, 'config'); }

// ---------- Buscador ----------
function renderBusqueda() {
  const q = norm($('#q').value), fc = $('#fCiudad').value, fca = $('#fCanal').value, fp = $('#fPareto').value;
  const box = $('#resultados');
  // Agregar por código: si escribe un código exacto, lo trae directo
  const exacto = byCode.get($('#q').value.trim().toUpperCase());
  let l = BASE.list.filter((c) => (!fc || c.ciudad === fc) && (!fca || c.canal === fca) && (fp !== 'P' && fp !== 'T' || c.pareto) && (fp !== 'N' || !c.pareto));
  if (q.length >= 2) { const parts = q.split(/\s+/); l = l.filter((c) => parts.every((p) => c.busq.includes(p))); }
  else if (!fp && !fca) { l = []; }
  l.sort(fp === 'T' ? (a, b) => b.c9l - a.c9l : (a, b) => (b.pareto - a.pareto) || (a.pos - b.pos));
  if (exacto && !l.includes(exacto)) l.unshift(exacto);
  const ult = ultimaPorCodigo(), ubs = ubicaciones();
  box.innerHTML = l.slice(0, 60).map((c) => {
    const u = ult.get(c.codigo), ub = ubs.get(c.codigo);
    return `<div class="item" data-c="${esc(c.codigo)}"><b>${esc(c.nombre)}</b>
      <div class="meta">${esc(c.codigo)} · ${esc(c.canal)} · ${esc(c.ciudad)} · ${esc(c.vendedor)}</div>
      <span class="tag ${c.pareto ? 'p' : ''}">${esc(etiquetaPareto(c))}</span>
      ${u ? `<span class="tag">Última visita ${fmtF(u.fecha)}</span>` : ''}${btnMapa(ub)}</div>`;
  }).join('') || (!BASE.list.length ? '<div class="card"><b>Primer paso:</b> sube tu Export de ventas en ⚙️ Ajustes → Base de ventas. Se calcula tu Pareto en el teléfono.</div>' : q.length >= 2 ? '<p class="note">Sin resultados. Si es un cliente nuevo, usa el botón de abajo.</p>' : '<p class="note">Escribe 2-3 letras del nombre o pega el código del cliente.</p>');
  box.querySelectorAll('.item').forEach((el) => (el.onclick = () => abrirVisita(byCode.get(el.dataset.c))));
}
function ultimaPorCodigo() {
  const m = new Map();
  for (const v of VISITAS) if (!v.deleted && v.codigo) { const p = m.get(v.codigo); if (!p || v.fecha > p.fecha || (v.fecha === p.fecha && v.createdAt > p.createdAt)) m.set(v.codigo, v); }
  return m;
}

// ---------- Formulario de visita ----------
function visitaVacia() {
  return { id: uid(), fecha: hoy(), codigo: '', cliente: '', canal: '', ciudad: '', seg: 'ON', ejec: {}, porta: {},
    precios: {}, comp: [], fotos: [], det: {}, nuevo: false, createdAt: Date.now(), updatedAt: Date.now(), synced: false };
}
function abrirVisita(cli, existente) {
  if (existente) { form = structuredClone(existente); form.porta = form.porta || {}; form.det = form.det || {}; form.ejec = form.ejec || {}; form._edit = true; }
  else {
    form = visitaVacia();
    if (cli) {
      form.codigo = cli.codigo; form.cliente = cli.nombre; form.canal = cli.canal; form.ciudad = cli.ciudad; form.seg = segDeCanal(cli.canal);
      const u = ultimaPorCodigo().get(cli.codigo);
      if (u) { // Autocompletar con la última visita
        form.seg = u.seg || form.seg; form.ejec = { ...u.ejec }; form.porta = { ...u.porta };
        form.precios = { ...u.precios }; form.comp = structuredClone(u.comp || []); form.det = { ...u.det, observaciones: '', reporte_stock: '' };
        form._prefill = u.fecha;
      }
    } else form.nuevo = true;
  }
  ir('visita'); renderForm();
}
function chips(lista, sel, campo) {
  const s = new Set(String(sel || '').split(',').map((x) => x.trim()).filter(Boolean));
  return `<div class="comp-btns">${[...new Set([...lista, ...s])].map((m) => `<button type="button" data-chip="${campo}" data-m="${esc(m)}" class="${s.has(m) ? 'on' : ''}">${esc(m)}</button>`).join('')}</div>`;
}
function renderForm() {
  const f = form, c = cliDe(f), on = f.seg === 'ON';
  $('#cliCard').innerHTML = f.nuevo && !c ? '<b>Cliente nuevo</b><div class="meta note">No está en la base de ventas: cuenta como No Pareto.</div>'
    : `<b>${esc(f.cliente)}</b><div class="note">${esc(f.codigo)} · ${esc(c?.canal || f.canal)} · ${esc(c?.ciudad || f.ciudad)} · ${esc(c?.vendedor || '')}</div>
       ${c ? `<span class="tag ${c.pareto ? 'p' : ''}">${esc(etiquetaPareto(c))}</span><span class="tag">C9L ${c.c9l.toFixed(2)}</span>${(c.marcas || []).map((m) => `<span class="tag ok">${esc(m)}</span>`).join('')}` : '<span class="tag">Sin ventas 2026 en la base: No Pareto</span>'}`;
  const ubCli = ubicaciones().get(claveCli(f));
  $('#cliCard').innerHTML += f.ubic
    ? `<div class="ubic">📍 Esta visita tiene ubicación (±${f.ubic.prec} m) ${btnMapa(f.ubic, 'Ver en Maps')} <button type="button" class="btn ghost chico" id="ubQuitar">Quitar</button></div>`
    : ubCli ? `<div class="ubic">📍 Ubicación del cliente (marcada el ${fmtF(ubCli.fecha)}) ${btnMapa(ubCli)}</div>` : '';
  if ($('#ubQuitar')) $('#ubQuitar').onclick = async () => { if (await preguntar('¿Quitar la ubicación de esta visita?', 'La visita queda igual, solo sin el punto de GPS.', 'Quitar', 'Cancelar')) { delete f.ubic; renderForm(); } };
  $('#nuevoBox').classList.toggle('hidden', !(f.nuevo && !c));
  if (f.nuevo) { $('#nNombre').value = f.cliente || ''; if (f.ciudad) $('#nCiudad').value = f.ciudad; if (f.canal) $('#nCanal').value = f.canal; }
  $('#fFecha').value = f.fecha;
  $$('#segBtns button').forEach((b) => b.classList.toggle('on', b.dataset.v === f.seg));
  $('#prefillNote').classList.toggle('hidden', !f._prefill);
  if (f._prefill) $('#prefillNote').textContent = `Datos traídos de tu visita del ${fmtF(f._prefill)}. Cambia solo lo diferente.`;
  // Ejecución SI/NO (cambia según ON/OFF)
  const filas = EJEC[f.seg].map(([k, t]) => yn(t, f.ejec[k], `ejec.${k}`));
  if (on) filas.push(`<div class="note">${es4PM(f) ? '✅ Esta visita suma al KPI 4PM (barra + menú + imagen)' : 'KPI 4PM: necesita barra, menú e imagen en SI'}</div>`);
  const porta = `<div class="lbl" style="margin-top:10px">Portafolio presente</div>` + PORTA.map((m) => yn(m, f.porta[m], `porta.${m}`, true)).join('');
  $('#ejec').innerHTML = filas.join('') + (on ? '' : porta);
  // Precios
  const precios = on ? [...PRECIOS_BOT, ...PRECIOS_VASO] : PRECIOS_BOT;
  $('#precios').innerHTML = precios.map((p) => `<label>${p.t}<input inputmode="decimal" type="number" step="0.5" data-p="${p.k}" value="${f.precios[p.k] ?? ''}"></label>`).join('');
  $$('#precios input').forEach((i) => (i.oninput = () => { f.precios[i.dataset.p] = num(i.value); }));
  // Fotos
  $('#fotoPrev').innerHTML = f.fotos.map((x, i) => `<img src="${x.data || x.url || ''}" data-i="${i}" alt="foto ${i + 1}">`).join('');
  $$('#fotoPrev img').forEach((im) => (im.onclick = () => { if (confirm('¿Quitar esta foto?')) { f.fotos.splice(+im.dataset.i, 1); renderForm(); } }));
  // Competencia: un toque a la marca + precio
  const marcas = [...new Set([...COMPETENCIA, ...f.comp.map((x) => x.m)])];
  $('#compBtns').innerHTML = marcas.map((m) => `<button data-m="${esc(m)}" class="${f.comp.some((x) => x.m === m) ? 'on' : ''}">${esc(m)}</button>`).join('');
  $$('#compBtns button').forEach((b) => (b.onclick = () => toggleComp(b.dataset.m)));
  $('#compList').innerHTML = f.comp.map((x, i) => `<label>${esc(x.m)}${x.pres ? ` <small>${esc(x.pres)}</small>` : ''}<input inputmode="decimal" type="number" step="0.5" placeholder="botella" data-i="${i}" data-c="p" value="${x.p ?? ''}">${on ? `<input inputmode="decimal" type="number" step="0.5" placeholder="vaso" data-i="${i}" data-c="v" value="${x.v ?? ''}">` : ''}</label>`).join('');
  $$('#compList input').forEach((i) => (i.oninput = () => { f.comp[+i.dataset.i][i.dataset.c] = num(i.value); }));
  // Detalle (opcional)
  const d = f.det;
  $('#detalleCampos').innerHTML = [
    on ? yn('Acuerdo', d.acuerdo, 'det.acuerdo') + yn('Brandeo', d.brandeo, 'det.brandeo') : '',
    on ? porta : '',
    `<div class="lbl">Marca foco</div>${chips(MARCAS_FOCO, d.marca_foco, 'marca_foco')}`,
    `<div class="lbl">Relacionamiento</div>${chips(RELAC[f.seg], d.relacionamiento, 'relacionamiento')}`,
    on ? '' : `<label>Reporte stock<textarea data-d="reporte_stock">${esc(d.reporte_stock || '')}</textarea></label>`,
    `<label>Observaciones<textarea data-d="observaciones">${esc(d.observaciones || '')}</textarea></label>`,
    `<label>Próxima acción<input data-d="proxima" value="${esc(d.proxima || '')}"></label>`,
  ].join('');
  $$('#detalleCampos [data-d]').forEach((i) => (i.oninput = () => { d[i.dataset.d] = i.value; }));
  $$('#detalleCampos [data-chip]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.chip; const s = String(d[k] || '').split(',').map((x) => x.trim()).filter(Boolean);
    const j = s.indexOf(b.dataset.m); if (j >= 0) s.splice(j, 1); else s.push(b.dataset.m); d[k] = s.join(', '); renderForm(); $('#detalle').open = true;
  }));
  // Botones SI/NO (ejecución, portafolio y detalle)
  $$('#ejec .yn button, #detalleCampos .yn button').forEach((b) => (b.onclick = () => {
    const [grupo, ...resto] = b.dataset.f.split('.'); const k = resto.join('.');
    const obj = grupo === 'ejec' ? f.ejec : grupo === 'porta' ? f.porta : f.det;
    obj[k] = obj[k] === b.dataset.v ? null : b.dataset.v;
    const abierto = $('#detalle').open; renderForm(); $('#detalle').open = abierto;
  }));
  $('#btnGuardar').textContent = f._edit ? 'Guardar cambios' : 'Guardar visita';
}
function yn(t, v, campo, contrabando) {
  return `<div class="yn"><span>${t}</span><div class="opts">
    <button class="si ${v === 'SI' ? 'on' : ''}" data-f="${campo}" data-v="SI">SI</button>
    <button class="no ${v === 'NO' ? 'on' : ''}" data-f="${campo}" data-v="NO">NO</button>
    ${contrabando ? `<button class="ct ${v === 'CONTRABANDO' ? 'on' : ''}" data-f="${campo}" data-v="CONTRABANDO">CONTRA.</button>` : ''}</div></div>`;
}
function toggleComp(m, forzar) {
  const i = form.comp.findIndex((x) => x.m === m);
  if (i >= 0 && !forzar) form.comp.splice(i, 1); else if (i < 0) form.comp.push({ m, p: null, v: null });
  renderForm();
  if (i < 0) { const inp = $(`#compList input[data-i="${form.comp.length - 1}"]`); inp && inp.focus(); }
}
async function agregarFoto(e) {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  if (form.fotos.length >= 3) return toast('Máximo 3 fotos por visita');
  const data = await comprimir(file, 1280, 0.7);
  form.fotos.push({ id: uid(), data }); renderForm();
}
function comprimir(file, max, q) {
  return new Promise((res) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url); res(cv.toDataURL('image/jpeg', q)); };
    img.src = url;
  });
}
async function guardarVisita() {
  const f = form;
  f.fecha = $('#fFecha').value || hoy();
  if (f.nuevo && !cliDe(f)) {
    f.cliente = $('#nNombre').value.trim(); f.ciudad = $('#nCiudad').value; f.canal = $('#nCanal').value;
    if (!f.cliente) return toast('Escribe el nombre del cliente nuevo');
  }
  const p = paretoDe(f); f.pareto = p.es ? 'SI' : 'NO'; f.pareto_pos = p.es ? p.pos : null; // copia informativa
  // Ubicación: se pregunta antes de guardar. Sí = se marca con el GPS. No = se guarda la visita sin ubicación.
  let msgUbic = '';
  if (!f.ubic && (!f._edit || f.fecha === hoy())) { // al editar una visita vieja no se pregunta (ya no estás ahí)
    const b = $('#btnGuardar');
    if (await preguntar('📍 ¿Estás en la ubicación exacta del cliente?', 'Si dices <b>Sí</b>, marco este lugar con el GPS para que después puedas llegar con Google Maps. Si dices <b>No</b>, la visita se guarda igual, sin ubicación.')) {
      b.disabled = true; b.textContent = 'Leyendo GPS…';
      try { f.ubic = await leerGPS(); msgUbic = ` · 📍 ubicación marcada (±${f.ubic.prec} m)`; }
      catch (e) { msgUbic = ` · ⚠️ ${e.message}: se guardó sin ubicación`; }
      b.disabled = false;
    }
  }
  // Fotos: se guardan aparte (pesadas) y la visita guarda solo la referencia
  for (const ft of f.fotos) if (ft.data && !(await dbGet('fotos', ft.id))) await dbPut('fotos', { id: ft.id, visitaId: f.id, data: ft.data, synced: false });
  f.fotos = f.fotos.map((ft) => ({ id: ft.id, url: ft.url || null }));
  f.updatedAt = Date.now(); f.synced = false; delete f._prefill; delete f._edit;
  await dbPut('visitas', f);
  VISITAS = await dbAll('visitas');
  form = null; $('#q').value = ''; ir(volverA); volverA = 'registrar'; renderBusqueda(); renderSync(); bannerRuta();
  toast(`✅ Guardada en el teléfono${p.es ? ` · Pareto #${p.pos} · suma a tu KPI` : ''}${msgUbic}`, msgUbic ? 4500 : 2500);
  sincronizar(true);
}

// ---------- Historial ----------
async function renderHistorial() {
  const mes = $('#hMes').value, ciu = $('#hCiudad').value;
  const l = VISITAS.filter((v) => !v.deleted && (!mes || v.fecha.startsWith(mes)) && (!ciu || ciudadDe(v) === ciu)).sort((a, b) => (b.fecha.localeCompare(a.fecha)) || (b.createdAt - a.createdAt));
  const total = VISITAS.filter((v) => !v.deleted).length, ubs = ubicaciones();
  $('#hList').innerHTML = `<p class="note">${l.length} visitas en ${mes ? fmtF(mes + '-01').slice(3) : 'todos los meses'} · ${total} en total en el teléfono${total && !l.length ? ' (cambia el mes arriba o bórralo para ver todas)' : ''}${!total ? ' · Si ya tienes visitas en tu Sheet, ve a ⚙️ Ajustes y toca "Recuperar desde Sheets"' : ''}</p>` + l.map((v) => { const p = paretoDe(v);
    return `<div class="item" data-id="${v.id}"><b>${esc(v.cliente)}</b><div class="meta">${fmtF(v.fecha)} · ${v.seg} · ${esc(canalDe(v))} · ${esc(ciudadDe(v))}</div>
      <span class="tag ${p.es ? 'p' : ''}">${p.es ? `Pareto #${p.pos}` : 'No Pareto'}</span><span class="tag ${v.synced ? 'ok' : 'warn'}">${v.synced ? 'Sincronizada' : 'Pendiente'}</span>${v.ubic ? '<span class="tag">📍 Con ubicación</span>' : ''}
      ${btnMapa(v.ubic || ubs.get(claveCli(v)))}
      <div class="row2"><button class="btn ghost" data-a="edit">Editar</button><button class="btn ghost" data-a="del">Borrar</button></div></div>`; }).join('');
  $$('#hList .item button').forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation(); const v = VISITAS.find((x) => x.id === b.closest('.item').dataset.id);
    if (b.dataset.a === 'edit') { const fotos = []; for (const ft of v.fotos || []) { const r = await dbGet('fotos', ft.id); fotos.push({ id: ft.id, url: ft.url, data: r?.data }); } abrirVisita(null, { ...v, fotos }); }
    else if (confirm(`¿Borrar la visita a ${v.cliente} del ${fmtF(v.fecha)}?`)) { v.deleted = true; v.updatedAt = Date.now(); v.synced = false; await dbPut('visitas', v); VISITAS = await dbAll('visitas'); renderHistorial(); sincronizar(true); }
  }));
}

// ---------- KPIs y comisión ----------
function visitasMes(mes, ciu) { return VISITAS.filter((v) => !v.deleted && v.fecha.startsWith(mes) && (!ciu || ciudadDe(v) === ciu)); }
function calcularKPI(mes, ciu) {
  const l = visitasMes(mes, ciu);
  const real = {
    on: l.filter((v) => v.seg === 'ON').length,
    off: l.filter((v) => v.seg === 'OFF').length,
    pareto: l.filter((v) => v.seg === 'ON' && paretoDe(v).es).length,
    k4pm: l.filter(es4PM).length,
  };
  const m = CFG.metas, c = CFG.com;
  const kp = [
    { k: 'on', t: 'Visitas ON', meta: m.on, w: c.w_on },
    { k: 'off', t: 'Visitas OFF', meta: m.off, w: c.w_off },
    { k: 'pareto', t: 'Seguimiento Pareto ON', meta: m.pareto, w: c.w_pareto },
    { k: 'k4pm', t: 'KPI 4PM', meta: m.k4pm, w: c.w_k4pm },
  ].map((x) => {
    const r = real[x.k]; const cumpl = x.meta > 0 ? r / x.meta : 0;
    const paga = cumpl * 100 >= (Number(c.minimo) || 0) ? Math.min(cumpl, (Number(c.tope) || 100) / 100) : 0;
    return { ...x, real: r, cumpl, aporte: paga * (Number(x.w) || 0) / 100 };
  });
  const factor = kp.reduce((s, x) => s + x.aporte, 0);
  const variable = (Number(c.variable) || 0) * factor;
  return { lista: l, kp, factor, basico: Number(c.basico) || 0, variable, total: (Number(c.basico) || 0) + variable };
}
let chart;
function renderPanel() {
  const mes = $('#pMes').value || hoy().slice(0, 7), ciu = $('#pCiudad').value;
  const K = calcularKPI(mes, ciu);
  $('#kpis').innerHTML = K.kp.map((x) => `<div class="kpi"><div class="t">${x.t}</div><div class="v">${x.real}<small style="font-size:14px;color:var(--mut)"> / ${x.meta}</small></div>
    <div class="bar"><i style="width:${Math.min(100, x.cumpl * 100)}%"></i></div><div class="m">${pct(x.cumpl)} cumplido</div></div>`).join('');
  $('#comision').innerHTML = `<div class="t note">Comisión estimada ${mes}${ciu ? ' · ' + esc(ciu) : ''}</div><div class="big">${bs(K.total)}</div>
    <div class="note">Básico ${bs(K.basico)} + Variable ${bs(K.variable)} (${pct(K.factor)} del variable)</div>
    ${!CFG.com.variable ? '<p class="note">⚠️ Carga tu básico y variable en Ajustes para ver la comisión real.</p>' : ''}`;
  renderAlerta(ciu || CIUDAD_DEF);
  renderPrecios(mes, ciu);
}
function renderAlerta(ciu) {
  const esViernes = new Date().getDay() === 5; const box = $('#alertaViernes');
  const sem = lunes(hoy());
  const visit = new Set(VISITAS.filter((v) => !v.deleted && v.fecha >= sem).map((v) => v.codigo));
  const pend = BASE.list.filter((c) => c.pareto && c.ciudad === ciu && !visit.has(c.codigo)).sort((a, b) => (ON_CANALES.includes(b.canal) - ON_CANALES.includes(a.canal)) || a.canal.localeCompare(b.canal) || a.pos - b.pos);
  const on = pend.filter((c) => ON_CANALES.includes(c.canal));
  box.classList.remove('hidden');
  box.innerHTML = `<b>${esViernes ? '🔔 Es viernes: ' : ''}Pareto de ${esc(ciu)} sin visita esta semana</b>
    <div class="note">${on.length} Pareto ON y ${pend.length - on.length} Pareto OFF pendientes desde el lunes ${fmtF(sem)}.</div>
    <details ${esViernes ? 'open' : ''}><summary>Ver lista</summary>${pend.slice(0, 150).map((c) => `<div class="item" data-c="${esc(c.codigo)}"><b>${esc(c.nombre)}</b><div class="meta">${esc(c.canal)} · Pareto #${c.pos} · ${esc(c.vendedor)}</div></div>`).join('')}</details>`;
  box.querySelectorAll('.item').forEach((el) => (el.onclick = () => abrirVisita(byCode.get(el.dataset.c))));
}

// ---------- Precios por semana ----------
function promedio(a) { const v = a.filter((x) => x != null && isFinite(x)); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; }
function renderPrecios(mes, ciu) {
  const vista = $('#prVista').value; const seg = vista === 'on' ? 'ON' : 'OFF';
  const canales = [...new Set(VISITAS.filter((v) => v.seg === seg).map(canalDe))].filter(Boolean).sort();
  const cSel = $('#prCanal'); const prev = cSel.value; opciones(cSel, canales, `Todos los canales ${seg}`); if (canales.includes(prev)) cSel.value = prev;
  const [y, m] = mes.split('-').map(Number); const fin = ymd(new Date(y, m, 0)); const ini = lunes(ymd(new Date(y, m - 1, 1 - 7 * 11)));
  const l = VISITAS.filter((v) => !v.deleted && v.seg === seg && v.fecha >= ini && v.fecha <= fin && (!ciu || ciudadDe(v) === ciu) && (!cSel.value || canalDe(v) === cSel.value));
  const semanas = [...new Set(l.map((v) => lunes(v.fecha)))].sort();
  const serie = (fn) => semanas.map((s) => promedio(l.filter((v) => lunes(v.fecha) === s).flatMap(fn)));
  const comp = (pred, campo = 'p') => (v) => (v.comp || []).filter((x) => pred(x.m)).map((x) => x[campo]);
  let ds = [], tabla = '';
  if (seg === 'OFF') {
    const nombre = { buhero: 'Buhero', rones: 'Rones (promedio)', casareal: 'Casa Real Etiqueta Negra' }[vista];
    const pred = vista === 'rones' ? esRon : vista === 'buhero' ? (mm) => norm(mm).startsWith('buhero') : (mm) => norm(mm).includes('casa real');
    const br = serie((v) => [v.precios?.f750]); const co = serie(comp(pred));
    ds = [{ label: 'Branca 750', data: br }, { label: nombre, data: co }];
    tabla = `<table><tr><th>Semana</th><th>Branca</th><th>${esc(nombre)}</th><th>Índice</th><th>Brecha</th></tr>${semanas.map((s, i) => {
      const idx = br[i] && co[i] ? (br[i] / co[i]) * 100 : null;
      return `<tr><td>${fmtF(s)}</td><td>${br[i]?.toFixed(1) ?? '-'}</td><td>${co[i]?.toFixed(1) ?? '-'}</td><td>${idx ? idx.toFixed(0) : '-'}</td><td>${idx ? (idx - 100).toFixed(1) + '%' : '-'}</td></tr>`; }).join('')}</table>`;
  } else {
    const mias = [...PRECIOS_BOT, ...PRECIOS_VASO].map((p) => ({ label: p.t, data: serie((v) => [v.precios?.[p.k]]) }));
    const marcas = [...new Set(l.flatMap((v) => (v.comp || []).map((x) => x.m)))];
    ds = [...mias, ...marcas.flatMap((mm) => [{ label: mm + ' botella', data: serie(comp((x) => x === mm)) }, { label: mm + ' vaso', data: serie(comp((x) => x === mm, 'v')) }])].filter((d) => d.data.some((x) => x != null));
  }
  $('#prTabla').innerHTML = (semanas.length ? '' : '<p class="note">Todavía no hay precios cargados en este período.</p>') + tabla;
  if (!window.Chart) return;
  if (chart) chart.destroy();
  chart = new Chart($('#chart'), { type: 'line', data: { labels: semanas.map(fmtF), datasets: ds.map((d) => ({ ...d, spanGaps: true, tension: 0.2 })) },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { y: { title: { display: true, text: 'Bs' } } } } });
}

// ---------- Reporte mensual RRHH ----------
function reporteMensual() {
  const mes = $('#pMes').value || hoy().slice(0, 7), ciu = $('#pCiudad').value;
  const K = calcularKPI(mes, ciu);
  const filas = K.lista.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)).map((v) => { const p = paretoDe(v); const e = v.ejec || {};
    return { Fecha: fmtF(v.fecha), Cliente: v.cliente, Código: v.codigo || '(nuevo)', Segmento: v.seg, Canal: canalDe(v), Ciudad: ciudadDe(v),
      Pareto: p.es ? `SI (#${p.pos} de ${p.total})` : 'NO', Ejecución: EJEC[v.seg].filter(([k]) => e[k] === 'SI').map(([, t]) => t).join(', ') || '-',
      '4PM': es4PM(v) ? 'SI' : '', Observaciones: v.det?.observaciones || '' }; });
  const [y, m] = mes.split('-'); const nomMes = new Date(+y, +m - 1, 1).toLocaleDateString('es-BO', { month: 'long', year: 'numeric' });
  const r = $('#reporte');
  r.innerHTML = `<div class="rep-actions"><button class="btn primary" id="rPrint">Guardar PDF / Imprimir</button><button class="btn" id="rXls">Descargar Excel</button><button class="btn" id="rClose">Cerrar</button></div>
    <div class="rep-logo"><img src="logo.png" alt=""><img src="logo-texto.png" alt="Fernet Branca"></div><h1>Reporte mensual de visitas — ${esc(nomMes)}</h1><div>Brand Activator · ${ciu ? esc(ciu) : 'Todas las ciudades'} · Generado ${fmtF(hoy())}</div>
    <h2>Resumen de KPIs</h2><table><tr><th>KPI</th><th>Meta</th><th>Real</th><th>Cumplimiento</th><th>Peso</th><th>Aporte</th></tr>
    ${K.kp.map((x) => `<tr><td>${x.t}</td><td>${x.meta}</td><td>${x.real}</td><td>${pct(x.cumpl)}</td><td>${x.w}%</td><td>${pct(x.aporte)}</td></tr>`).join('')}</table>
    <h2>Cálculo de comisión</h2><table><tr><td>Básico</td><td>${bs(K.basico)}</td></tr><tr><td>Variable (${bs(CFG.com.variable)} × ${pct(K.factor)})</td><td>${bs(K.variable)}</td></tr><tr><th>Total a pagar</th><th>${bs(K.total)} · USD ${(K.total / (Number(CFG.com.tc) || 6.96)).toFixed(2)}</th></tr></table>
    <h2>Detalle de visitas (${filas.length})</h2><table><tr>${Object.keys(filas[0] || { Fecha: '' }).map((k) => `<th>${k}</th>`).join('')}</tr>
    ${filas.map((f) => `<tr>${Object.values(f).map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</table>`;
  r.classList.remove('hidden'); $('main').classList.add('hidden'); $('#tabs').classList.add('hidden'); window.scrollTo(0, 0);
  $('#rClose').onclick = () => { r.classList.add('hidden'); $('main').classList.remove('hidden'); $('#tabs').classList.remove('hidden'); };
  $('#rPrint').onclick = () => window.print();
  $('#rXls').onclick = () => {
    if (!window.XLSX) return toast('Excel no disponible sin conexión la primera vez');
    const wb = XLSX.utils.book_new();
    const res = [...K.kp.map((x) => ({ KPI: x.t, Meta: x.meta, Real: x.real, Cumplimiento: Math.round(x.cumpl * 1000) / 10 + '%', Peso: x.w + '%', Aporte: Math.round(x.aporte * 1000) / 10 + '%' })),
      {}, { KPI: 'Básico', Meta: K.basico }, { KPI: 'Variable', Meta: Math.round(K.variable * 100) / 100 }, { KPI: 'COMISIÓN TOTAL', Meta: Math.round(K.total * 100) / 100 }];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(res), 'Resumen KPI');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Visitas');
    XLSX.writeFile(wb, `Reporte visitas ${mes}.xlsx`);
  };
}

// ---------- Ajustes ----------
function renderAjustes() {
  $('#cfgUrl').value = CFG.url || '';
  const campos = (obj, defs, cont, unidad) => { cont.innerHTML = defs.map(([k, t]) => `<label>${t}<input inputmode="decimal" type="number" data-k="${k}" value="${obj[k] ?? ''}"></label>`).join('');
    cont.querySelectorAll('input').forEach((i) => (i.onchange = async () => { obj[i.dataset.k] = num(i.value) ?? 0; await guardarCfg(); toast('Guardado'); })); };
  campos(CFG.metas, [['on', 'Visitas ON'], ['off', 'Visitas OFF'], ['pareto', 'Seguimiento Pareto ON'], ['k4pm', 'KPI 4PM']], $('#cfgMetas'));
  campos(CFG.com, [['basico', 'Básico (Bs)'], ['variable', 'Variable máximo (Bs)'], ['w_on', 'Peso Visitas ON %'], ['w_off', 'Peso Visitas OFF %'], ['w_pareto', 'Peso Pareto ON %'], ['w_k4pm', 'Peso 4PM %'], ['minimo', 'Mínimo para cobrar %'], ['tope', 'Tope por KPI %'], ['tc', 'Tipo de cambio Bs/USD']], $('#cfgCom'));
  renderSync();
}

// ---------- Actualizar base de ventas (recalcula Pareto en el teléfono) ----------
function calcularBase(filas) {
  const key = (o, nombres) => { const ks = Object.keys(o); for (const n of nombres) { const k = ks.find((x) => norm(x) === norm(n)); if (k) return k; } return null; };
  const f0 = filas[0] || {};
  const K = { cod: key(f0, ['Cod. Cliente', 'Cód. Cliente', 'Codigo Cliente']), ciu: key(f0, ['Ciudad']), can: key(f0, ['Canal']), nom: key(f0, ['Nombre Comercial']),
    raz: key(f0, ['Razón Social', 'Razon Social']), ven: key(f0, ['Vendedor']), c9l: key(f0, ['C9L']), mar: key(f0, ['Marca']) };
  if (!K.cod || !K.can || !K.ciu || !K.c9l) throw new Error('El Excel no tiene las columnas Cod. Cliente, Canal, Ciudad y C9L');
  const g = new Map();
  for (const r of filas) {
    const cod = String(r[K.cod] ?? '').trim().toUpperCase(); const ciu = r[K.ciu]; const can = r[K.can];
    if (!cod || !ciu || !can || /^(total|filtros)/i.test(String(ciu))) continue;
    let o = g.get(cod); if (!o) { o = { codigo: cod, c9l: 0, cnt: {}, marcas: new Set() }; g.set(cod, o); }
    const c9 = Number(r[K.c9l]) || 0; o.c9l += c9;
    for (const [f, k] of [['nombre', K.nom], ['razon', K.raz], ['canal', K.can], ['ciudad', K.ciu], ['vendedor', K.ven]]) {
      if (!k || r[k] == null || r[k] === '') continue; const v = String(r[k]); o.cnt[f] = o.cnt[f] || {}; o.cnt[f][v] = (o.cnt[f][v] || 0) + 1; }
    if (K.mar && c9 > 0 && r[K.mar]) o.marcas.add(String(r[K.mar]));
  }
  const moda = (c) => { if (!c) return ''; let best = null, n = -1; for (const [v, k] of Object.entries(c)) if (k > n || (k === n && v < best)) { best = v; n = k; } return best; };
  const clientes = [...g.values()].map((o) => ({ codigo: o.codigo, nombre: moda(o.cnt.nombre), razon: moda(o.cnt.razon), canal: moda(o.cnt.canal), ciudad: moda(o.cnt.ciudad), vendedor: moda(o.cnt.vendedor), c9l: Math.round(o.c9l * 1e6) / 1e6, marcas: [...o.marcas].sort() }));
  const grupos = new Map(); for (const c of clientes) { const k = c.ciudad + '|' + c.canal; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(c); }
  const rows = [];
  for (const l of grupos.values()) {
    l.sort((a, b) => (b.c9l - a.c9l) || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
    const tot = l.reduce((s, c) => s + c.c9l, 0); let acum = 0;
    l.forEach((c, i) => { const prev = tot > 0 ? acum / tot : 0; acum += c.c9l; c.pos = i + 1; c.total = l.length; c.pareto = tot > 0 && prev < 0.8 && c.c9l > 0 ? 1 : 0; });
    const np = l.filter((c) => c.pareto).length;
    l.forEach((c) => rows.push([c.codigo, c.nombre, c.razon, c.canal, c.ciudad, c.vendedor, Math.round(c.c9l * 10000) / 10000, c.pos, c.total, c.pareto, np, c.marcas]));
  }
  return { cols: ['codigo', 'nombre', 'razon', 'canal', 'ciudad', 'vendedor', 'c9l', 'pos', 'total', 'pareto', 'ptotal', 'marcas'], rows };
}
async function subirBase(e) {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  if (!window.XLSX) return toast('Necesitas conexión la primera vez para leer Excel');
  try {
    toast('Leyendo el Export…', 8000);
    const wb = XLSX.read(await file.arrayBuffer()); const ws = wb.Sheets[wb.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(ws, { defval: null });
    const b = calcularBase(filas); b.version = file.name; b.generado = hoy();
    await dbPut('kv', b, 'base'); setBase(b); llenarSelects(); renderBusqueda();
    toast(`✅ Base actualizada: ${b.rows.length} clientes, ${b.rows.filter((r) => r[9]).length} Pareto. Tus visitas se recalcularon.`, 5000);
  } catch (err) { toast('No se pudo leer: ' + err.message, 6000); }
}

// ---------- Sincronización con Google Sheets (Apps Script) ----------
let syncing = false;
function pendientes() { return VISITAS.filter((v) => !v.synced).length + (bajasSinServidor ? 0 : bajasPend()); }
function renderSync(msg) {
  const p = pendientes(); const b = $('#syncBadge');
  b.textContent = !CFG.url ? '⚠️ Sin nube' : syncing ? '🔄 Sincronizando' : p ? `⏳ ${p} pendientes` : '☁️ Al día';
  const info = $('#syncInfo'); if (info) info.textContent = msg || `${VISITAS.filter((v) => !v.deleted).length} visitas en el teléfono · ${p} por sincronizar${navigator.onLine ? '' : ' · sin señal'}`;
}
async function post(body) {
  const r = await fetch(CFG.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  const j = await r.json(); if (!j.ok) throw new Error(j.error || 'error'); return j;
}
async function sincronizar(silencioso) {
  if (syncing || !CFG.url || !navigator.onLine) { renderSync(); if (!silencioso && !CFG.url) toast('Primero pega el enlace de tu Apps Script'); return; }
  syncing = true; renderSync();
  try {
    // 1) fotos pendientes (una por una)
    const fotos = (await dbAll('fotos')).filter((f) => !f.synced);
    for (const f of fotos) {
      const j = await post({ action: 'foto', id: f.id, visitaId: f.visitaId, data: f.data });
      f.synced = true; f.url = j.url; await dbPut('fotos', f);
      const v = VISITAS.find((x) => x.id === f.visitaId);
      if (v) { const ft = (v.fotos || []).find((x) => x.id === f.id); if (ft) { ft.url = j.url; v.synced = false; await dbPut('visitas', v); } }
    }
    // 2) visitas pendientes en lotes
    VISITAS = await dbAll('visitas');
    const pend = VISITAS.filter((v) => !v.synced);
    for (let i = 0; i < pend.length; i += 50) {
      const lote = pend.slice(i, i + 50).map((v) => { const p = paretoDe(v); return { ...v, ciudad: ciudadDe(v), canal: canalDe(v), pareto: p.es ? 'SI' : 'NO', pareto_pos: p.es ? p.pos : '' }; });
      const marca = Object.fromEntries(lote.map((v) => [v.id, v.updatedAt]));
      await post({ action: 'upsert', visitas: lote });
      for (const id in marca) { const v = await dbGet('visitas', id); if (v && v.updatedAt === marca[id]) { v.synced = true; await dbPut('visitas', v); } }
    }
    VISITAS = await dbAll('visitas');
    // 3) bajas pendientes
    await sincronizarBajas();
    if (!silencioso) toast(bajasSinServidor ? '☁️ Visitas sincronizadas. Las bajas quedan en el teléfono hasta que actualices tu Apps Script.' : '☁️ Todo sincronizado', bajasSinServidor ? 5000 : 2500);
  } catch (e) { if (!silencioso) toast('No se pudo sincronizar ahora. Se reintenta solo. (' + e.message + ')', 5000); }
  finally { syncing = false; renderSync(); }
}
async function recuperar() {
  if (!CFG.url) return toast('Primero pega el enlace de tu Apps Script');
  try {
    const j = await (await fetch(CFG.url + '?action=list')).json(); let n = 0;
    for (const v of j.visitas || []) { const loc = await dbGet('visitas', v.id); if (!loc || (v.updatedAt || 0) > (loc.updatedAt || 0)) { v.synced = true; await dbPut('visitas', v); n++; } }
    const nb = await recuperarBajas();
    VISITAS = await dbAll('visitas'); renderSync(); renderBusqueda(); toast(`Recuperadas ${n} visitas${nb ? ` y ${nb} bajas` : ''} desde Sheets`);
  } catch (e) { toast('No se pudo recuperar: ' + e.message); }
}

// ---------- Respaldo manual ----------
async function descargarRespaldo() {
  const data = { app: 'misvisitas', fecha: hoy(), visitas: await dbAll('visitas'), fotos: await dbAll('fotos'), config: CFG, ruta: RUTA, bajas: BAJAS };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `respaldo-visitas-${hoy()}.json`; a.click();
}
async function cargarRespaldo(e) {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const d = JSON.parse(await file.text()); let n = 0;
    for (const v of d.visitas || []) { const loc = await dbGet('visitas', v.id); if (!loc || (v.updatedAt || 0) > (loc.updatedAt || 0)) { await dbPut('visitas', v); n++; } }
    for (const f of d.fotos || []) if (!(await dbGet('fotos', f.id))) await dbPut('fotos', f);
    if (d.ruta && !RUTA) { RUTA = d.ruta; await dbPut('kv', RUTA, 'ruta'); }
    if (d.bajas) { const ids = new Set(BAJAS.map((b) => b.id)); for (const b of d.bajas) if (!ids.has(b.id)) BAJAS.push(b); await guardarBajas(); }
    VISITAS = await dbAll('visitas'); renderSync(); bannerRuta(); toast(`Respaldo cargado: ${n} visitas`);
  } catch (err) { toast('Archivo de respaldo no válido'); }
}

// ---------- Plan de ruta (para llegar a tus KPIs) ----------
// Prioridad pedida por Ruben: OFF = Moderno y Licorerías · ON = HORECA, Night y Eventos. Solo clientes Pareto, agrupados por vendedor.
const RUTA_OFF = ['Moderno', 'Licorerias'];
const RUTA_ON = ['HORECA', 'Night', 'Eventos'];
// Feriados de Bolivia + 24 de septiembre (Santa Cruz) + vísperas de Navidad y Año Nuevo (no se arma ruta)
const FERIADOS = ['2026-09-24', '2026-11-02', '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-01-22', '2027-02-08', '2027-02-09', '2027-03-26', '2027-05-01', '2027-05-27', '2027-06-21', '2027-08-06', '2027-09-24', '2027-11-02', '2027-12-24', '2027-12-25', '2027-12-31'];
function diasHabiles(desde, hasta, sem = [1, 2, 3, 4, 5]) {
  const out = []; const [y, m, d] = desde.split('-').map(Number); const dt = new Date(y, m - 1, d);
  while (ymd(dt) <= hasta) { const w = dt.getDay(); if (sem.includes(w) && !FERIADOS.includes(ymd(dt))) out.push(ymd(dt)); dt.setDate(dt.getDate() + 1); }
  return out;
}
const finDeMes = (f) => { const [y, m] = f.split('-').map(Number); return ymd(new Date(y, m, 0)); };
const nombreVend = (v) => { const s = String(v || '').replace(/^\s*\d+\s*-\s*/, '').trim(); const p = s.split(','); return p.length === 2 ? `${p[1].trim()} ${p[0].trim()}` : s; };
// Reparte n visitas en los días de forma pareja; agrupa por vendedor para que cada día sea de 1-2 vendedores (misma zona).
function repartir(clientes, dias, n) {
  const porVend = new Map();
  for (const c of clientes.slice(0, n)) { if (!porVend.has(c.vendedor)) porVend.set(c.vendedor, []); porVend.get(c.vendedor).push(c); }
  const orden = [...porVend.values()].flat();
  const out = []; let i = 0;
  dias.forEach((dia, k) => { const cupo = Math.round((n * (k + 1)) / dias.length) - Math.round((n * k) / dias.length); for (let j = 0; j < cupo && i < orden.length; j++) out.push({ fecha: dia, c: orden[i++] }); });
  return out;
}
// sem = { OFF: días de la semana para OFF, ON: días para ON } (0 = domingo … 6 = sábado)
const SEM_DEF = { OFF: [3, 4], ON: [5, 6] };
function generarRuta(lista, visitas, inicio, metas, ciudad, sem = SEM_DEF) {
  if (Array.isArray(sem)) sem = { OFF: sem, ON: sem };
  const mes = inicio.slice(0, 7), fin = finDeMes(inicio);
  const diasOff = diasHabiles(inicio, fin, sem.OFF), diasOn = diasHabiles(inicio, fin, sem.ON);
  const hechas = visitas.filter((v) => !v.deleted && v.fecha.startsWith(mes) && v.fecha < inicio);
  const faltan = (seg) => Math.max(0, (seg === 'ON' ? metas.on : metas.off) - hechas.filter((v) => v.seg === seg).length);
  const prio = (canales) => (a, b) => canales.indexOf(a.canal) - canales.indexOf(b.canal) || a.pos - b.pos;
  const cand = (canales) => lista.filter((c) => c.ciudad === ciudad && c.pareto && canales.includes(c.canal)).sort(prio(canales));
  // ON: todo HORECA primero; luego Night y Eventos intercalados (para que entren los dos)
  const on = cand(['HORECA']); const ne = [cand(['Night']), cand(['Eventos'])];
  for (let i = 0; ne[0][i] || ne[1][i]; i++) for (const l of ne) if (l[i]) on.push(l[i]);
  const off = cand(RUTA_OFF);
  // Moderno primero (sus vendedores van al inicio del mes)
  const items = [...repartir(off, diasOff, faltan('OFF')).map((x) => ({ ...x, seg: 'OFF' })), ...repartir(on, diasOn, faltan('ON')).map((x) => ({ ...x, seg: 'ON' }))]
    .map(({ fecha, c, seg }) => ({ id: uid(), fecha, seg, codigo: c.codigo, cliente: c.nombre, canal: c.canal, vendedor: c.vendedor, pos: c.pos }));
  return { ciudad, inicio, mes, sem, creada: hoy(), items };
}


// ---------- Pestaña Ruta ----------
let RUTA = null; let volverA = 'registrar'; let rDia = '';
const DIAS_SEM = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const diaTxt = (f, corto) => { const [y, m, d] = f.split('-').map(Number); const n = DIAS_SEM[new Date(y, m - 1, d).getDay()]; return `${corto ? n.slice(0, 3) : n} ${fmtF(f).slice(0, 5)}`; };
async function guardarRuta() { await dbPut('kv', RUTA, 'ruta'); bannerRuta(); }
function hechasRuta() { // código → fecha de la visita (desde que empezó la ruta)
  const m = new Map(); if (!RUTA) return m;
  for (const v of VISITAS) if (!v.deleted && v.codigo && v.fecha >= RUTA.inicio && v.fecha.startsWith(RUTA.mes)) m.set(v.codigo, v.fecha);
  return m;
}
function proximoHabil() { const d = new Date(); d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return ymd(d); }
function bannerRuta() {
  const b = $('#rutaHoy'); if (!b) return;
  const l = RUTA ? RUTA.items.filter((x) => x.fecha === hoy()) : [];
  if (!l.length) { b.classList.add('hidden'); return; }
  const h = hechasRuta(); const ok = l.filter((x) => h.has(x.codigo)).length;
  b.classList.remove('hidden'); b.innerHTML = `📍 <b>Hoy en tu ruta: ${ok} de ${l.length} visitados</b> · <u>ver ruta</u>`;
  b.onclick = () => { rDia = hoy(); ir('ruta'); };
}
function renderRuta() {
  const box = $('#rutaBox');
  if (!BASE.list.length) { box.innerHTML = '<div class="card">Primero sube tu Export de ventas en ⚙️ Ajustes: la ruta se arma con tu Pareto.</div>'; return; }
  if (!RUTA) {
    const ciudades = [...new Set(BASE.list.map((c) => c.ciudad))].sort();
    box.innerHTML = `<div class="card"><h3 style="margin-top:0">Crear ruta del mes</h3>
      <p class="note">Se arma con tus clientes Pareto para llegar a tus metas (OFF ${CFG.metas.off}, ON ${CFG.metas.on}). OFF: Moderno y Licorerías. ON: HORECA, Night y Eventos. Cada día queda agrupado por vendedor.</p>
      <label>Desde<input id="rInicio" type="date" value="${proximoHabil()}"></label>
      <label>Ciudad<select id="rCiudad">${ciudades.map((c) => `<option ${c === CIUDAD_DEF ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      ${['OFF', 'ON'].map((sg) => `<div class="lbl">Días para visitas ${sg}</div><div class="comp-btns" data-sem="${sg}">${[1, 2, 3, 4, 5, 6].map((d) => `<button type="button" data-d="${d}" class="${SEM_DEF[sg].includes(d) ? 'on' : ''}">${DIAS_SEM[d]}</button>`).join('')}</div>`).join('')}
      <p class="note">No se arma ruta en feriados ni el 24 y 31 de diciembre.</p>
      <p class="note">Si un sábado o domingo sales sin estar en la ruta, igual registra la visita: cuenta para tus KPIs y el cliente se marca ✅ en la ruta.</p>
      <button id="rCrear" class="btn primary full">Armar mi ruta</button></div>`;
    $$('[data-sem] button').forEach((b) => (b.onclick = () => b.classList.toggle('on')));
    $('#rCrear').onclick = async () => {
      const sem = { OFF: $$('[data-sem=OFF] button.on').map((b) => +b.dataset.d), ON: $$('[data-sem=ON] button.on').map((b) => +b.dataset.d) };
      if (!sem.OFF.length || !sem.ON.length) return toast('Elige al menos un día para OFF y uno para ON');
      RUTA = generarRuta(BASE.list, VISITAS, $('#rInicio').value || proximoHabil(), CFG.metas, $('#rCiudad').value, sem);
      rDia = ''; await guardarRuta(); renderRuta(); toast(`Ruta lista: ${RUTA.items.length} visitas`);
    };
    return;
  }
  const h = hechasRuta(); const it = RUTA.items; const ubs = ubicaciones();
  const dias = [...new Set(it.map((x) => x.fecha))].sort();
  if (!rDia || !rDia.startsWith(RUTA.mes)) rDia = dias.find((d) => d >= hoy()) || dias[dias.length - 1] || RUTA.inicio;
  const K = calcularKPI(RUTA.mes, RUTA.ciudad);
  const real = Object.fromEntries(K.kp.map((x) => [x.k, x]));
  const plan = (seg) => it.filter((x) => x.seg === seg && !x.cancel && !h.has(x.codigo)).length;
  const atras = it.filter((x) => x.fecha < hoy() && !x.cancel && !h.has(x.codigo));
  const fSeg = RUTA.fSeg || '';
  const delDia = it.filter((x) => x.fecha === rDia);
  const enRuta = new Set(it.map((x) => x.codigo));
  const fuera = VISITAS.filter((v) => !v.deleted && v.fecha === rDia && !enRuta.has(v.codigo) && (!fSeg || v.seg === fSeg));
  // Tarjetas de avance (lo que llevas + lo que falta en la ruta)
  const kpi = (k, t, extra) => { const x = real[k]; const meta = CFG.metas[k] || 0;
    return `<div class="kpi"><div class="t">${t}</div><div class="v">${x.real}<small style="font-size:14px;color:var(--mut)"> / ${meta}</small></div>
      <div class="bar"><i style="width:${Math.min(100, meta ? (x.real / meta) * 100 : 0)}%"></i></div><div class="m">${extra}</div></div>`; };
  // Calendario del mes
  const [Y, M] = RUTA.mes.split('-').map(Number); const nDias = new Date(Y, M, 0).getDate();
  const blancos = (new Date(Y, M - 1, 1).getDay() + 6) % 7;
  const conVisita = new Set(VISITAS.filter((v) => !v.deleted && v.fecha.startsWith(RUTA.mes)).map((v) => v.fecha));
  let celdas = '<b>L</b><b>M</b><b>M</b><b>J</b><b>V</b><b>S</b><b>D</b>' + '<span></span>'.repeat(blancos);
  for (let d = 1; d <= nDias; d++) {
    const f = `${RUTA.mes}-${String(d).padStart(2, '0')}`; const l = it.filter((x) => x.fecha === f && !x.cancel);
    const pend = l.filter((x) => !h.has(x.codigo)); const off = pend.filter((x) => x.seg === 'OFF').length, on = pend.length - off;
    const cls = [f === rDia ? 'sel' : '', f === hoy() ? 'hoy' : '', l.length ? (pend.length ? (f < hoy() ? 'atras' : 'plan') : 'ok') : '', FERIADOS.includes(f) ? 'fer' : ''].join(' ');
    const info = l.length ? (pend.length ? `<i>${off ? off + ' OFF' : ''}${off && on ? '<br>' : ''}${on ? on + ' ON' : ''}</i>` : '<i>✅</i>') : conVisita.has(f) ? '<i>•</i>' : '';
    celdas += `<button class="${cls}" data-dia="${f}">${d}${info}</button>`;
  }
  // Lista del día, agrupada por vendedor: pendientes arriba, hechas abajo
  const opcionesMover = (x) => `<select data-mov="${esc(x.id)}" aria-label="Opciones"><option value="">⋯</option>${[...new Set(it.map((y) => y.fecha))].sort().filter((d) => d !== x.fecha).map((d) => `<option value="${d}">Mover al ${diaTxt(d, true)}</option>`).join('')}<option value="c">🚫 Cancelar (no pude ir)</option><option value="x">✖ Quitar de la ruta</option></select>`;
  const fila = (x) => { const v = h.get(x.codigo);
    if (x.cancel) return `<div class="item ruta hecho"><div><b>🚫 ${esc(x.cliente)}</b><div class="meta">Cancelado</div></div><button class="btn ghost chico" data-react="${esc(x.id)}">Reactivar</button></div>`;
    return `<div class="item ruta ${v ? 'hecho' : ''}"><div data-reg="${esc(x.id)}"><b>${v ? '✅ ' : ''}${esc(x.cliente)}</b>
      <div class="meta"><span class="tag ${x.seg === 'ON' ? 'on' : ''}">${x.seg}</span>${esc(x.canal)} · Pareto #${x.pos}${v ? ` · visitado ${fmtF(v)}` : ''}</div>${btnMapa(ubs.get(x.codigo))}</div>${v ? '' : opcionesMover(x)}</div>`; };
  const pendUb = delDia.filter((x) => !x.cancel && !h.has(x.codigo) && (!fSeg || x.seg === fSeg) && ubs.get(x.codigo));
  const lista = delDia.filter((x) => !fSeg || x.seg === fSeg);
  const vends = [...new Set(lista.map((x) => x.vendedor))];
  const grupos = vends.map((vd) => { const l = lista.filter((x) => x.vendedor === vd);
    const pend = l.filter((x) => !x.cancel && !h.has(x.codigo)), listos = l.filter((x) => x.cancel || h.has(x.codigo));
    return `<div class="vend"><div class="vend-h"><div><b>👤 ${esc(nombreVend(vd))}</b><div class="meta">${pend.length} por visitar${listos.length ? ` · ${listos.length} listos` : ''}</div></div>
      ${pend.length ? `<button class="btn wa" data-wa="${esc(vd)}">📞 Avisar</button>` : ''}</div>
      ${pend.map(fila).join('')}${listos.length ? `<details class="listos"><summary>✅ Hechos o cancelados (${listos.length})</summary>${listos.map(fila).join('')}</details>` : ''}</div>`; }).join('');
  box.innerHTML = `<div class="kpi-grid">
      ${kpi('off', 'Visitas OFF', `faltan ${plan('OFF')} en ruta`)}${kpi('on', 'Visitas ON', `faltan ${plan('ON')} en ruta`)}
      ${kpi('pareto', 'Pareto ON', 'cada ON de la ruta es Pareto')}${kpi('k4pm', 'KPI 4PM', 'barra + menú + imagen en SI')}</div>
    ${atras.length ? `<div class="card alerta"><b>${atras.length} visitas atrasadas</b><button id="rAtras" class="btn primary full">Pasarlas a los próximos días de ruta</button></div>` : ''}
    <div class="card"><div class="cal-h"><b>📅 ${new Date(Y, M - 1, 1).toLocaleDateString('es-BO', { month: 'long', year: 'numeric' })} · ${esc(RUTA.ciudad)}</b></div>
      <div class="cal">${celdas}</div>
      <div class="note"><span class="ley plan"></span> por visitar · <span class="ley ok"></span> completo · <span class="ley atras"></span> atrasado · • visitas fuera de ruta. Toca un día.</div></div>
    <div class="card dia"><div class="cal-h"><b>${rDia ? diaTxt(rDia) : ''}${rDia === hoy() ? ' · HOY' : ''}</b><small>${delDia.filter((x) => !x.cancel).length} clientes</small></div>
      <div class="seg" id="rSeg">${[['', 'Todos'], ['OFF', 'OFF'], ['ON', 'ON']].map(([v, t]) => `<button data-v="${v}" class="${fSeg === v ? 'on' : ''}">${t}</button>`).join('')}</div>
      ${pendUb.length ? `<button id="rMaps" class="btn primary full">🗺️ Recorrido en Google Maps (${pendUb.length} con ubicación, del más cercano al más lejano)</button>` : ''}
      ${grupos || '<p class="note">No hay clientes de ruta este día. Puedes agregar uno abajo.</p>'}
      ${fuera.length ? `<div class="vend"><div class="vend-h"><b>Fuera de ruta (${fuera.length})</b></div>${fuera.map((v) => `<div class="item hecho"><b>✅ ${esc(v.cliente)}</b><div class="meta"><span class="tag ${v.seg === 'ON' ? 'on' : ''}">${v.seg}</span>${esc(canalDe(v) || '')} · ${paretoDe(v).es ? `Pareto #${paretoDe(v).pos}` : 'No Pareto'} · ${v.seg === 'OFF' ? 'suma a Visitas OFF' : paretoDe(v).es ? 'suma a ON y Pareto ON' : 'suma a Visitas ON (no a Pareto)'}</div></div>`).join('')}</div>` : ''}
      <details><summary>+ Agregar cliente a este día</summary><input id="rBuscar" type="search" placeholder="Nombre o código" autocomplete="off"><div id="rRes"></div></details></div>
    <button id="rPdf" class="btn primary full">📄 PDF para mi jefa (plan y hecho)</button>
    <details><summary>Más opciones</summary><button id="rRehacer" class="btn ghost full">Rehacer la ruta desde cero</button></details>`;
  $$('#rutaBox [data-dia]').forEach((b) => (b.onclick = () => { rDia = b.dataset.dia; renderRuta(); $('#rutaBox .dia').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  $$('#rSeg button').forEach((b) => (b.onclick = async () => { RUTA.fSeg = b.dataset.v; await guardarRuta(); renderRuta(); }));
  $$('#rutaBox [data-react]').forEach((b) => (b.onclick = async () => { const x = it.find((y) => y.id === b.dataset.react); delete x.cancel; await guardarRuta(); renderRuta(); }));
  $('#rPdf').onclick = reporteRuta;
  if ($('#rMaps')) $('#rMaps').onclick = () => abrirRecorrido(pendUb.map((x) => ubs.get(x.codigo)));
  $$('#rutaBox [data-reg]').forEach((el) => (el.onclick = () => { const x = it.find((y) => y.id === el.dataset.reg); const c = byCode.get(x.codigo); volverA = 'ruta'; abrirVisita(c || null); }));
  $$('#rutaBox [data-mov]').forEach((s) => (s.onchange = async () => {
    const i = it.findIndex((y) => y.id === s.dataset.mov); if (!s.value) return;
    if (s.value === 'x') it.splice(i, 1); else if (s.value === 'c') it[i].cancel = true; else it[i].fecha = s.value;
    await guardarRuta(); renderRuta(); toast(s.value === 'x' ? 'Quitado de la ruta' : s.value === 'c' ? 'Cancelado. Puedes reactivarlo o moverlo después.' : `Movido al ${diaTxt(s.value)}`);
  }));
  $$('#rutaBox [data-wa]').forEach((b) => (b.onclick = () => {
    const v = b.dataset.wa; const l = delDia.filter((x) => x.vendedor === v && !x.cancel);
    const txt = `Hola ${nombreVend(v)}, soy Ruben Bello, Brand Junior de Branca de D&M. El ${diaTxt(rDia).toLowerCase()} voy a visitar a tus clientes:\n${l.map((x) => `• ${x.cliente}`).join('\n')}\n¿Te puedo acompañar en tu ruta? Si no, voy solo. Solo voy a ver precios, exhibiciones, etc.`;
    window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
  }));
  if ($('#rAtras')) $('#rAtras').onclick = async () => {
    const sem = Array.isArray(RUTA.sem) ? { OFF: RUTA.sem, ON: RUTA.sem } : (RUTA.sem || SEM_DEF); let n = 0;
    for (const sg of ['OFF', 'ON']) {
      const destino = diasHabiles(hoy(), finDeMes(RUTA.inicio), sem[sg]); const l = atras.filter((x) => x.seg === sg);
      if (destino.length) l.forEach((x, k) => { x.fecha = destino[k % destino.length]; n++; });
    }
    if (!n) return toast('Ya no quedan días este mes');
    await guardarRuta(); renderRuta(); toast(`${n} visitas reprogramadas`);
  };
  $('#rBuscar').oninput = () => {
    const q = norm($('#rBuscar').value); const res = $('#rRes'); if (q.length < 2) { res.innerHTML = ''; return; }
    const parts = q.split(/\s+/);
    const l = BASE.list.filter((c) => c.ciudad === RUTA.ciudad && parts.every((p) => c.busq.includes(p))).sort((a, b) => (b.pareto - a.pareto) || a.pos - b.pos).slice(0, 8);
    res.innerHTML = l.map((c) => `<div class="item" data-add="${esc(c.codigo)}"><b>${esc(c.nombre)}</b><div class="meta">${esc(c.canal)} · ${esc(etiquetaPareto(c))} · ${esc(nombreVend(c.vendedor))}</div></div>`).join('') || '<p class="note">Sin resultados</p>';
    res.querySelectorAll('[data-add]').forEach((el) => (el.onclick = async () => {
      const c = byCode.get(el.dataset.add);
      it.push({ id: uid(), fecha: rDia, seg: segDeCanal(c.canal), codigo: c.codigo, cliente: c.nombre, canal: c.canal, vendedor: c.vendedor, pos: c.pareto ? c.pos : '-' });
      await guardarRuta(); renderRuta(); toast(`Agregado al ${diaTxt(rDia)}`);
    }));
  };
  $('#rRehacer').onclick = async () => { if (!confirm('¿Borrar esta ruta y armar una nueva? Tus visitas no se tocan.')) return; RUTA = null; await dbPut('kv', null, 'ruta'); renderRuta(); bannerRuta(); };
}

// Reporte de la ruta para compartir (plan + hecho), en PDF o Excel
// Ordena los puntos desde donde estás, siempre al más cercano, para no ir de un extremo al otro.
// Google Maps gratis acepta hasta 10 paradas por enlace: abre las 10 más cercanas.
const distKm = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) * r / 2), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * 6371; };
async function abrirRecorrido(puntos) {
  const w = window.open('about:blank', '_blank'); // se abre ya (el teléfono bloquea ventanas que llegan tarde)
  let aqui = null; try { aqui = await leerGPS(); } catch (e) { /* sin GPS: empieza por el primero */ }
  const resto = puntos.slice(), orden = []; let cur = aqui || resto[0];
  while (resto.length) { let i = 0; resto.forEach((p, j) => { if (distKm(cur, p) < distKm(cur, resto[i])) i = j; }); cur = resto.splice(i, 1)[0]; orden.push(cur); }
  const l = orden.slice(0, 10), dest = l.pop();
  const url = `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${dest.lat},${dest.lng}${l.length ? '&waypoints=' + l.map((p) => `${p.lat},${p.lng}`).join('%7C') : ''}`;
  if (w) w.location.href = url; else location.href = url;
  if (orden.length > 10) toast('Google Maps abre 10 paradas a la vez. Cuando las termines, toca el botón otra vez.', 5000);
}

function reporteRuta() {
  const h = hechasRuta(); const it = RUTA.items.slice().sort((a, b) => a.fecha.localeCompare(b.fecha) || a.seg.localeCompare(b.seg) || a.vendedor.localeCompare(b.vendedor));
  const enRuta = new Set(it.map((x) => x.codigo));
  const fuera = VISITAS.filter((v) => !v.deleted && v.fecha >= RUTA.inicio && v.fecha.startsWith(RUTA.mes) && !enRuta.has(v.codigo) && ciudadDe(v) === RUTA.ciudad);
  const estado = (x) => x.cancel ? 'Cancelada' : h.has(x.codigo) ? `Hecha ${fmtF(h.get(x.codigo))}` : x.fecha < hoy() ? 'Pendiente' : 'Planificada';
  const filas = [...it.map((x) => ({ Fecha: diaTxt(x.fecha), Segmento: x.seg, Cliente: x.cliente, Canal: x.canal, Pareto: x.pos === '-' ? 'No' : `#${x.pos}`, Vendedor: nombreVend(x.vendedor), Estado: estado(x), _f: x.fecha })),
    ...fuera.map((v) => ({ Fecha: diaTxt(v.fecha), Segmento: v.seg, Cliente: v.cliente, Canal: canalDe(v) || '', Pareto: paretoDe(v).es ? `#${paretoDe(v).pos}` : 'No', Vendedor: nombreVend(cliDe(v)?.vendedor || ''), Estado: 'Hecha (fuera de ruta)', _f: v.fecha }))]
    .sort((a, b) => a._f.localeCompare(b._f));
  const cuenta = (seg, f) => it.filter((x) => x.seg === seg && f(x)).length;
  const K = calcularKPI(RUTA.mes, RUTA.ciudad);
  const [y, m] = RUTA.mes.split('-'); const nomMes = new Date(+y, +m - 1, 1).toLocaleDateString('es-BO', { month: 'long', year: 'numeric' });
  const r = $('#reporte'); let dia = '';
  r.innerHTML = `<div class="rep-actions"><button class="btn primary" id="rPrint">Guardar PDF / Compartir</button><button class="btn" id="rXls">Descargar Excel</button><button class="btn" id="rClose">Cerrar</button></div>
    <div class="rep-logo"><img src="logo.png" alt=""><img src="logo-texto.png" alt="Fernet Branca"></div><h1>Plan de ruta ${esc(RUTA.ciudad)} — ${esc(nomMes)}</h1><div>Ruben Bello · Brand Activator · Actualizado ${fmtF(hoy())}</div>
    <h2>Resumen</h2><table><tr><th></th><th>Planificadas</th><th>Hechas</th><th>Canceladas</th><th>Por hacer</th></tr>
    ${['OFF', 'ON'].map((sg) => `<tr><td>${sg}</td><td>${cuenta(sg, () => true)}</td><td>${cuenta(sg, (x) => !x.cancel && h.has(x.codigo))}</td><td>${cuenta(sg, (x) => x.cancel)}</td><td>${cuenta(sg, (x) => !x.cancel && !h.has(x.codigo))}</td></tr>`).join('')}
    <tr><td>Fuera de ruta</td><td>-</td><td>${fuera.length}</td><td>-</td><td>-</td></tr></table>
    <h2>KPIs del mes</h2><table><tr><th>KPI</th><th>Meta</th><th>Real</th><th>Cumplimiento</th></tr>${K.kp.map((x) => `<tr><td>${x.t}</td><td>${x.meta}</td><td>${x.real}</td><td>${pct(x.cumpl)}</td></tr>`).join('')}</table>
    <h2>Calendario de visitas</h2><table><tr><th>Seg.</th><th>Cliente</th><th>Canal</th><th>Pareto</th><th>Vendedor</th><th>Estado</th></tr>
    ${filas.map((f) => { const cab = f._f !== dia ? `<tr><th colspan="6" style="background:#e9dcdd">${esc(f.Fecha)}</th></tr>` : ''; dia = f._f;
      return cab + `<tr><td>${f.Segmento}</td><td>${esc(f.Cliente)}</td><td>${esc(f.Canal)}</td><td>${f.Pareto}</td><td>${esc(f.Vendedor)}</td><td>${f.Estado}</td></tr>`; }).join('')}</table>`;
  r.classList.remove('hidden'); $('main').classList.add('hidden'); $('#tabs').classList.add('hidden'); window.scrollTo(0, 0);
  $('#rClose').onclick = () => { r.classList.add('hidden'); $('main').classList.remove('hidden'); $('#tabs').classList.remove('hidden'); };
  $('#rPrint').onclick = () => window.print();
  $('#rXls').onclick = () => {
    if (!window.XLSX) return toast('Excel no disponible sin conexión la primera vez');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas.map(({ _f, ...f }) => f)), 'Ruta');
    XLSX.writeFile(wb, `Ruta ${RUTA.ciudad} ${RUTA.mes}.xlsx`);
  };
}

// ---------- Bajas (catálogo de botellas de la distribuidora: solo ItemCode + ItemName) ----------
// El catálogo vive en productos.json (sin stock). Cada baja se guarda en el teléfono y se sube a la hoja "Bajas" de tu Sheet.
const MOTIVOS = ['Degustación', 'Activación', 'Muestra a cliente', 'Evento', 'Rotura / merma', 'Otro'];
// Tus marcas salen primero: Fernet Branca / Branca Menta (0601), Borghetti (0610), Carpano (0640), Sernova (0643)
const MIS_PREF = ['0601', '0610', '0640', '0643'];
let PRODUCTOS = []; let byItem = new Map(); let BAJAS = []; let bForm = null; let bajasSinServidor = false;
const esMia = (p) => MIS_PREF.includes(p.codigo.slice(0, 4));
async function cargarProductos() {
  try {
    const r = await fetch('productos.json'); if (!r.ok) return;
    const j = await r.json();
    PRODUCTOS = j.items.map(([codigo, nombre]) => ({ codigo, nombre, busq: norm(nombre + ' ' + codigo) }));
    byItem = new Map(PRODUCTOS.map((p) => [p.codigo, p]));
  } catch (e) { /* sin catálogo: se reintenta al abrir la pestaña */ }
}
async function guardarBajas() { await dbPut('kv', BAJAS, 'bajas'); renderSync(); }
const bajasPend = () => BAJAS.filter((b) => !b.synced).length;
function nuevaBajaForm(prev) { return { fecha: prev?.fecha || hoy(), item: null, cant: 1, motivo: prev?.motivo || 'Degustación', cli: prev?.cli || null }; }
// Las que más usas primero (por cantidad de veces), luego tus marcas
function sugeridos() {
  const uso = new Map(); for (const b of BAJAS) if (!b.deleted) uso.set(b.codigo, (uso.get(b.codigo) || 0) + 1);
  const usados = [...uso.keys()].sort((a, b) => uso.get(b) - uso.get(a)).map((c) => byItem.get(c)).filter(Boolean);
  const mias = PRODUCTOS.filter((p) => esMia(p) && !uso.has(p.codigo));
  return [...usados, ...mias];
}
function buscarProductos(q) {
  const t = q.trim().toUpperCase(); if (byItem.has(t)) return [byItem.get(t)];
  const parts = norm(q).split(/\s+/).filter(Boolean);
  return PRODUCTOS.filter((p) => parts.every((x) => p.busq.includes(x))).sort((a, b) => esMia(b) - esMia(a));
}
async function renderBajas() {
  if (!PRODUCTOS.length) await cargarProductos();
  if (!bForm) bForm = nuevaBajaForm();
  if (!$('#bMes').value) $('#bMes').value = hoy().slice(0, 7);
  $('#bFecha').value = bForm.fecha; $('#bCant').value = bForm.cant;
  $('#bMotivo').innerHTML = MOTIVOS.map((m) => `<button type="button" class="${m === bForm.motivo ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('');
  $$('#bMotivo button').forEach((b) => (b.onclick = () => { bForm.motivo = b.dataset.m; renderBajas(); }));
  renderBajaItem(); renderBajaCli(); renderListaBajas();
}
function renderBajaItem() {
  const sel = $('#bSel'), res = $('#bRes'), q = $('#bQ').value;
  if (bForm.item) {
    sel.classList.remove('hidden'); res.innerHTML = ''; $('#bQ').classList.add('hidden');
    sel.innerHTML = `<div><b>${esc(bForm.item.nombre)}</b><small>${esc(bForm.item.codigo)}</small></div><button type="button" title="Cambiar">✕</button>`;
    sel.querySelector('button').onclick = () => { bForm.item = null; $('#bQ').value = ''; $('#bQ').classList.remove('hidden'); renderBajaItem(); $('#bQ').focus(); };
    return;
  }
  sel.classList.add('hidden'); $('#bQ').classList.remove('hidden');
  if (!PRODUCTOS.length) { res.innerHTML = '<p class="note">No se pudo cargar el catálogo de botellas. Abre la app con señal una vez.</p>'; return; }
  const l = q.trim().length >= 2 ? buscarProductos(q) : sugeridos();
  res.innerHTML = (q.trim().length < 2 ? '<div class="lbl">Tus botellas (escribe para buscar entre las ' + PRODUCTOS.length + ')</div>' : '') +
    (l.slice(0, q.trim().length >= 2 ? 30 : 6).map((p) => `<div class="item" data-i="${esc(p.codigo)}"><b>${esc(p.nombre)}</b><div class="meta">${esc(p.codigo)}</div></div>`).join('') || '<p class="note">Sin resultados.</p>');
  res.querySelectorAll('.item').forEach((el) => (el.onclick = () => { bForm.item = byItem.get(el.dataset.i); renderBajaItem(); }));
}
function renderBajaCli() {
  const box = $('#bCliRes'), q = norm($('#bCli').value);
  if (bForm.cli) { $('#bCli').value = bForm.cli.nombre; box.innerHTML = ''; return; }
  if (q.length < 2) { box.innerHTML = ''; return; }
  const parts = q.split(/\s+/); const exacto = byCode.get($('#bCli').value.trim().toUpperCase());
  let l = BASE.list.filter((c) => parts.every((p) => c.busq.includes(p))).sort((a, b) => (a.ciudad === CIUDAD_DEF ? 0 : 1) - (b.ciudad === CIUDAD_DEF ? 0 : 1));
  if (exacto && !l.includes(exacto)) l.unshift(exacto);
  box.innerHTML = l.slice(0, 8).map((c) => `<div class="item" data-c="${esc(c.codigo)}"><b>${esc(c.nombre)}</b><div class="meta">${esc(c.codigo)} · ${esc(c.canal)} · ${esc(c.ciudad)}</div></div>`).join('');
  box.querySelectorAll('.item').forEach((el) => (el.onclick = () => { const c = byCode.get(el.dataset.c); bForm.cli = { codigo: c.codigo, nombre: c.nombre }; renderBajaCli(); }));
}
function bajasDelMes() { const mes = $('#bMes').value; return BAJAS.filter((b) => !b.deleted && b.fecha.startsWith(mes)).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.createdAt - a.createdAt); }
function resumenBajas(l) {
  const m = new Map();
  for (const b of l) { const k = b.codigo; const r = m.get(k) || { codigo: k, nombre: b.nombre, cant: 0 }; r.cant += b.cant; m.set(k, r); }
  return [...m.values()].sort((a, b) => b.cant - a.cant);
}
function renderListaBajas() {
  const l = bajasDelMes(), res = resumenBajas(l);
  $('#bResumen').innerHTML = l.length ? `<div class="card"><h3 style="margin-top:0">Total del mes: ${l.reduce((s, b) => s + b.cant, 0)} unidades</h3><table class="bres">${res.map((r) => `<tr><td><b>${esc(r.nombre)}</b><br><small>${esc(r.codigo)}</small></td><td>${r.cant}</td></tr>`).join('')}</table></div>` : '<p class="note">No hay bajas este mes.</p>';
  $('#bList').innerHTML = l.map((b) => `<div class="item baja"><div><b>${b.cant} × ${esc(b.nombre)}</b><div class="meta">${fmtF(b.fecha)} · ${esc(b.codigo)} · ${esc(b.motivo)}${b.cliente ? ' · ' + esc(b.cliente) : ''}${b.obs ? ' · ' + esc(b.obs) : ''}${b.synced ? '' : ' · ⏳'}</div></div><button type="button" data-del="${b.id}" title="Borrar">🗑️</button></div>`).join('');
  $$('#bList [data-del]').forEach((el) => (el.onclick = async () => {
    const b = BAJAS.find((x) => x.id === el.dataset.del); if (!b || !(await preguntar('¿Borrar esta baja?', `${b.cant} × ${esc(b.nombre)}`, 'Borrar', 'No'))) return;
    b.deleted = true; b.updatedAt = Date.now(); b.synced = false; await guardarBajas(); renderListaBajas(); sincronizar(true);
  }));
}
async function guardarBaja() {
  const cant = Math.round(num($('#bCant').value) || 0);
  if (!bForm.item) return toast('Elige la botella');
  if (cant < 1) return toast('Pon la cantidad');
  const cliTxt = $('#bCli').value.trim();
  const cli = bForm.cli && bForm.cli.nombre === cliTxt ? bForm.cli : (cliTxt ? { codigo: '', nombre: cliTxt } : null);
  const t = Date.now();
  BAJAS.push({ id: uid(), fecha: $('#bFecha').value || hoy(), codigo: bForm.item.codigo, nombre: bForm.item.nombre, cant, motivo: bForm.motivo,
    cliCodigo: cli?.codigo || '', cliente: cli?.nombre || '', obs: $('#bObs').value.trim(), createdAt: t, updatedAt: t, synced: false });
  await guardarBajas();
  toast(`✅ Baja guardada: ${cant} × ${bForm.item.nombre}`);
  // Deja fecha, motivo y cliente para cargar la siguiente botella más rápido
  bForm = nuevaBajaForm({ fecha: $('#bFecha').value, motivo: bForm.motivo, cli }); $('#bQ').value = ''; $('#bObs').value = '';
  $('#bMes').value = bForm.fecha.slice(0, 7); renderBajas(); sincronizar(true);
}
function excelBajas() {
  if (!window.XLSX) return toast('Excel no disponible sin conexión la primera vez');
  const l = bajasDelMes(), mes = $('#bMes').value; if (!l.length) return toast('No hay bajas en ese mes');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumenBajas(l).map((r) => ({ ItemCode: r.codigo, ItemName: r.nombre, Cantidad: r.cant }))), 'Resumen');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(l.slice().reverse().map((b) => ({ Fecha: fmtF(b.fecha), ItemCode: b.codigo, ItemName: b.nombre, Cantidad: b.cant, Motivo: b.motivo, Cliente: b.cliente, 'Código cliente': b.cliCodigo, Nota: b.obs }))), 'Detalle');
  XLSX.writeFile(wb, `Bajas ${mes}.xlsx`);
}
function bindBajas() {
  $('#bQ').addEventListener('input', renderBajaItem);
  $('#bCli').addEventListener('input', () => { bForm.cli = null; renderBajaCli(); });
  $('#bFecha').onchange = () => { bForm.fecha = $('#bFecha').value; };
  $('#bCant').oninput = () => { bForm.cant = Math.max(1, Math.round(num($('#bCant').value) || 1)); };
  $('#bMenos').onclick = () => { bForm.cant = Math.max(1, (bForm.cant || 1) - 1); $('#bCant').value = bForm.cant; };
  $('#bMas').onclick = () => { bForm.cant = (bForm.cant || 0) + 1; $('#bCant').value = bForm.cant; };
  $('#bGuardar').onclick = guardarBaja;
  $('#bMes').addEventListener('input', renderListaBajas);
  $('#bXls').onclick = excelBajas;
}
// Sube las bajas pendientes a la hoja "Bajas". Si tu Apps Script todavía no tiene esta parte, quedan guardadas en el teléfono.
async function sincronizarBajas() {
  const pend = BAJAS.filter((b) => !b.synced); if (!pend.length) return;
  try {
    const marca = Object.fromEntries(pend.map((b) => [b.id, b.updatedAt]));
    await post({ action: 'bajas', bajas: pend.map(({ synced, ...b }) => b) });
    for (const b of BAJAS) if (marca[b.id] === b.updatedAt) b.synced = true;
    bajasSinServidor = false; await guardarBajas();
  } catch (e) { if (/desconocida/.test(e.message)) bajasSinServidor = true; else throw e; }
}
async function recuperarBajas() {
  try {
    const j = await (await fetch(CFG.url + '?action=bajas')).json(); if (!j.ok || !j.bajas) return 0;
    let n = 0; const ids = new Map(BAJAS.map((b) => [b.id, b]));
    for (const b of j.bajas) { const loc = ids.get(b.id); if (!loc || (b.updatedAt || 0) > (loc.updatedAt || 0)) { b.synced = true; if (loc) Object.assign(loc, b); else BAJAS.push(b); n++; } }
    if (n) await guardarBajas(); return n;
  } catch (e) { return 0; }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && !window.__TEST__) init();
if (typeof module !== 'undefined') module.exports = { calcularBase, generarRuta };
