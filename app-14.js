{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const store = {get(k, d){try{const v = localStorage.getItem('gas.' + k); return v === null ? d : JSON.parse(v)}catch{return d}},
               set(k, v){try{localStorage.setItem('gas.' + k, JSON.stringify(v))}catch{}}};
const espera = ms => new Promise(r => setTimeout(r, ms));
async function pedir(url, ms = 15000, op = {}) {  // fetch con límite de tiempo
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {const r = await fetch(url, {...op, signal: c.signal}); if (!r.ok) throw new Error(r.status); return await r.json()} finally {clearTimeout(t)}
}
const movil = () => innerWidth < 900;
const eur = (v, d = 3) => v.toFixed(d).replace('.', ',');
const L1 = v => eur(v, 1) + ' l';
const titulo = s => String(s).toLowerCase().replace(/(^|[\s(\/'’.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

/* ---------- Estado (se guarda en este dispositivo) ---------- */
let E = [], FUELS = [], lugares = [], meta = {}, porId = new Map(), resX = new Map();
const st = {fuel: store.get('fuel', 'g95'), modo: store.get('modo', 'tiempo'), min: store.get('min', 10), radio: store.get('radio', 10), zona: store.get('zona', null),
  desvio: store.get('desvio', 5), orden: store.get('orden3', 'reco'), prio: store.get('prio', 'equilibrio'), aut: store.get('aut', null), autL: store.get('autL', 600), imp: store.get('imp', 30), cons: store.get('cons', 6),
  abiertas: store.get('abiertas', false), restr: store.get('restr', false), favs: store.get('favs', []), desc: store.get('desc', {}), sitios: store.get('sitios', {}),
  nav: store.get('nav', /iPhone|iPad/.test(navigator.userAgent) ? 'apple' : 'google'), centro: store.get('centro', null), destino: store.get('dest2', null), max: 30, sel: null};
if (!['tiempo', 'km', 'zona'].includes(st.modo)) st.modo = 'tiempo';
if (st.destino && Date.now() - st.destino.t > 3 * 36e5) st.destino = null;  // el trayecto de ayer no vale para hoy
st.sec = st.destino ? 'ruta' : 'cerca'; document.body.dataset.sec = st.sec;  // en el móvil, «Cerca» y «Ruta» son secciones aparte; en el ordenador se ven juntas
const dAct = () => !movil() || st.sec === 'ruta' ? st.destino : null;
const modoAct = () => dAct() ? 'ruta' : st.modo;
const fIdx = () => FUELS.findIndex(f => f[0] === st.fuel);
const guarda = (k, v, clave = k) => {st[k] = v; store.set(clave, v); st.max = 30};

/* ---------- Horarios ---------- */
const DIAS = 'LMXJVSD';
function horario(h) {  // null si no se entiende; si no {a: abierta, quedan: min hasta el cierre, hasta: 'hh:mm'}
  if (!h) return null;
  const now = new Date(), hoy = (now.getDay() + 6) % 7, t = now.getHours() * 60 + now.getMinutes(), tr = [];
  for (const seg of h.split(';')) {
    const m = seg.trim().match(/^([LMXJVSD])(?:-([LMXJVSD]))?:\s*(.+)$/); if (!m) return null;
    const a = DIAS.indexOf(m[1]), b = m[2] ? DIAS.indexOf(m[2]) : a;
    for (const o of [-1, 0, 1]) {
      const d = (hoy + o + 7) % 7; if (!(a <= b ? d >= a && d <= b : d >= a || d <= b)) continue;
      if (/24H/i.test(m[3])) {tr.push([o * 1440, (o + 1) * 1440]); continue}
      for (const r of m[3].matchAll(/(\d\d):(\d\d)-(\d\d):(\d\d)/g)) {const i = +r[1] * 60 + +r[2]; let f = +r[3] * 60 + +r[4]; if (f <= i) f += 1440; tr.push([o * 1440 + i, o * 1440 + f])}
    }
  }
  tr.sort((x, y) => x[0] - y[0]);
  let fin = null;
  for (const [i, f] of tr) if (fin === null ? t >= i && t < f : i <= fin + 1) fin = Math.max(fin ?? 0, f);
  if (fin === null) return {a: false, quedan: 0};
  const q = fin - t, x = fin % 1440;
  return {a: true, quedan: q, hasta: q > 1200 ? null : `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`};
}
const llegaAbierta = x => {const h = horario(x.e.h); return !h || h.a && h.quedan > (x.ida ?? 0) + 5};  // abierta cuando llegues, con 5 min de margen
function estadoTxt(e, ida = 0) {
  const h = horario(e.h); if (!h) return '';
  if (!h.a) return '<span class="ce">Cerrada</span>';
  if (h.quedan <= ida + 5) return `<span class="ce">Cierra a las ${h.hasta}, no te da tiempo</span>`;
  return h.hasta ? `<span class="${h.quedan < 45 ? 'ce' : 'ab'}">${h.quedan < 45 ? 'Cierra' : 'Abierta hasta'} ${h.quedan < 45 ? 'a ' : ''}las ${h.hasta}</span>` : '<span class="ab">Abierta</span>';
}
function festivo(d = new Date()) {
  const F = {'1-1': 'Año Nuevo', '6-1': 'Reyes', '1-5': 'el Día del Trabajo', '15-8': 'la Asunción', '12-10': 'la Fiesta Nacional', '1-11': 'Todos los Santos', '6-12': 'el Día de la Constitución', '8-12': 'la Inmaculada', '24-12': 'Nochebuena', '25-12': 'Navidad', '31-12': 'Nochevieja'};
  const y = d.getFullYear(), a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30,
    l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), k = h + l - 7 * m + 114, vs = new Date(y, Math.floor(k / 31) - 1, k % 31 + 1 - 2);
  return d.toDateString() === vs.toDateString() ? 'Viernes Santo' : F[`${d.getDate()}-${d.getMonth() + 1}`] || null;
}

/* ---------- Descuentos por marca ---------- */
const MARCAS = {repsol: ['Repsol', /repsol/], cepsa: ['Cepsa / Moeve', /cepsa|moeve/], bp: ['BP', /\bbp\b/], shell: ['Shell', /shell/], galp: ['Galp', /galp/], ballenoil: ['Ballenoil', /ballenoil/], plenoil: ['Plenoil', /plenoil|plenergy/],
  petroprix: ['Petroprix', /petroprix/], carrefour: ['Carrefour', /carrefour/], alcampo: ['Alcampo', /alcampo/], eroski: ['Eroski', /eroski/], avia: ['Avia', /\bavia\b/], q8: ['Q8', /\bq8\b/], campsa: ['Campsa', /campsa/], petronor: ['Petronor', /petronor/],
  disa: ['Disa', /\bdisa\b/], bonarea: ['BonÀrea', /bon ?area/], esclat: ['Esclatoil', /esclat/], beroil: ['Beroil', /beroil/], meroil: ['Meroil', /meroil/], gasexpress: ['GasExpress', /gas ?express/], valcarce: ['Valcarce', /valcarce/]};
const descDe = e => {let d = 0; for (const k in st.desc) if (MARCAS[k]?.[1].test(norm(e.r))) d = Math.max(d, st.desc[k]); return d};

/* ---------- Mapa ---------- */
const lienzo = L.canvas({tolerance: 9, padding: .3});
const mapa = L.map('mapa', {renderer: lienzo, zoomSnap: .5}).setView([40.2, -3.6], 6);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '© OpenStreetMap'}).addTo(mapa);
const capa = L.layerGroup().addTo(mapa), base = L.layerGroup().addTo(mapa), etiq = L.layerGroup().addTo(mapa);
const ROJO = '#c8242c';
const km = (a, b, c, d) => {const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x))};
const color = t => {
  const s = [[26,152,80],[254,224,139],[215,48,39]], i = t < .5 ? 0 : 1, f = t < .5 ? t * 2 : (t - .5) * 2;
  return 'rgb(' + s[i].map((c, k) => Math.round(c + (s[i + 1][k] - c) * f)).join(',') + ')';
};
mapa.on('click', e => {
  if (dib.on) return añadirVertice(e.latlng);
  if (document.body.dataset.hoja) return cerrarHoja();  // tocar fuera solo cierra la ficha
  hojaPunto(e.latlng.lat, e.latlng.lng);
});
// Precios escritos en el mapa: los mejores primero y sin pisarse
function etiquetar() {
  etiq.clearLayers();
  if (!orden.length || !mapa._loaded) return;
  const cajas = [], v = mapa.getBounds().pad(-.02); let n = 0;
  for (const x of orden) {
    if (n >= 24) break;
    const ll = [x.e.lat, x.e.lon]; if (!v.contains(ll)) continue;
    const p = mapa.latLngToContainerPoint(ll), b = [p.x - 30, p.y - 40, p.x + 30, p.y + 8];
    if (cajas.some(c => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1])) continue;
    cajas.push(b); n++;
    L.marker(ll, {icon: L.divIcon({className: '', iconSize: [0, 0], html: `<div class="et${x === orden[0] ? ' uno' : ''}">${eur(x.p)}</div>`}), zIndexOffset: 1000 - n, keyboard: false})
      .on('click', () => hojaFicha(x.e.id)).addTo(etiq);
  }
}
mapa.on('moveend zoomend', () => etiquetar());

/* ---------- Dibujar zona ---------- */
const dib = {on: false, pts: [], capa: L.layerGroup().addTo(mapa)};
const barra = L.DomUtil.create('div', 'dibujo', mapa.getContainer());
barra.hidden = true;
barra.innerHTML = '<span id="dtxt"></span><button class="btn" id="dno">Cancelar</button><button class="btn rojo" id="dok">Listo</button>';
L.DomEvent.disableClickPropagation(barra);
const textoDibujo = () => {const n = dib.pts.length; $('dtxt').textContent = n < 3 ? `Toca las esquinas de tu zona (${n} de 3)` : `${n} esquinas`; $('dok').disabled = n < 3};
function empezarDibujo() {
  cerrarHoja(); dib.on = true; document.body.dataset.dibuja = 1; dib.pts = []; dib.capa.clearLayers(); barra.hidden = false; textoDibujo(); mapa.doubleClickZoom.disable(); etiq.clearLayers(); setVista('mapa');
}
function añadirVertice(ll) {
  dib.pts.push([ll.lat, ll.lng]); dib.capa.clearLayers();
  L.polygon(dib.pts, {color: ROJO, weight: 2.5, dashArray: '6 6', fillOpacity: .06, interactive: false}).addTo(dib.capa);
  dib.pts.forEach(p => L.circleMarker(p, {radius: 5, color: ROJO, fillColor: '#fff', fillOpacity: 1, weight: 2, interactive: false}).addTo(dib.capa));
  textoDibujo();
}
function acabarDibujo(ok) {
  dib.on = false; delete document.body.dataset.dibuja; barra.hidden = true; dib.capa.clearLayers(); mapa.doubleClickZoom.enable();
  if (ok) guarda('zona', dib.pts);
  if (!st.zona) guarda('modo', 'tiempo');
  pintar(true); if (ok) setVista('lista');
}
$('dok').onclick = () => acabarDibujo(true); $('dno').onclick = () => acabarDibujo(false);
const dentro = (y, x, P) => {let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) {const [yi, xi] = P[i], [yj, xj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c} return c};

/* ---------- Rutas por carretera (OSRM, sin tráfico) ---------- */
const OSRM = 'https://router.project-osrm.org';
async function osrm(ruta) {
  let j; try {j = await pedir(OSRM + ruta, 12000)} catch {await espera(1200); j = await pedir(OSRM + ruta, 12000)}
  if (j.code !== 'Ok') throw new Error(j.code); return j;
}
const cT = new Map(), cR = new Map(), cD = new Map(), claveAB = (...p) => p.map(v => v.lat.toFixed(4) + ',' + v.lon.toFixed(4)).join(';');
const mem = (m, k) => {if (!m.has(k)) m.set(k, new Map()); return m.get(k)};
const pt = p => `${p.lon},${p.lat}`;
async function tiempos(c, cand) {
  const m = mem(cT, claveAB(c)), falta = cand.filter(x => !m.has(x.e.id));
  for (let k = 0; k < falta.length; k += 99) {
    const g = falta.slice(k, k + 99), j = await osrm(`/table/v1/driving/${[c, ...g.map(x => x.e)].map(pt).join(';')}?sources=0&destinations=${g.map((_, i) => i + 1).join(';')}&annotations=duration,distance`);
    g.forEach((x, n) => m.set(x.e.id, j.durations[0][n] == null ? null : [j.durations[0][n], j.distances[0][n] / 1000]));
    if (k + 99 < falta.length) await espera(300);
  }
  cand.forEach(x => {const v = m.get(x.e.id); x.t = v ? v[0] : null; x.dk = v ? v[1] : null});
}
async function rutaAB(a, b) {
  const k = claveAB(a, b);
  if (!cR.has(k)) {const r = (await osrm(`/route/v1/driving/${pt(a)};${pt(b)}?overview=full&geometries=geojson`)).routes[0]; cR.set(k, {coords: r.geometry.coordinates.map(([lo, la]) => [la, lo]), min: r.duration / 60, km: r.distance / 1000})}
  return cR.get(k);
}
function pasillo(coords, fi, ancho) {  // gasolineras a menos de «ancho» km del trazado
  let ac = [0]; const paso = Math.max(1, Math.floor(coords.length / 1500)), cs = coords.filter((_, i) => i % paso === 0 || i === coords.length - 1);
  const kx = 111.32 * Math.cos(cs[0][0] * Math.PI / 180), ky = 110.57, P = cs.map(([la, lo]) => [lo * kx, la * ky]), xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  const x0 = Math.min(...xs) - ancho, x1 = Math.max(...xs) + ancho, y0 = Math.min(...ys) - ancho, y1 = Math.max(...ys) + ancho, out = [];
  for (let i = 1; i < P.length; i++) ac[i] = ac[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  for (const e of E) {
    const x = e.lon * kx, y = e.lat * ky; if (e.pr[fi] == null || x < x0 || x > x1 || y < y0 || y > y1 || !valida(e, fi)) continue;
    let best = Infinity, av = 0;
    for (let i = 1; i < P.length; i++) {
      const [a, b] = P[i - 1], dx = P[i][0] - a, dy = P[i][1] - b, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / L2)) : 0;
      const d = (x - a - t * dx) ** 2 + (y - b - t * dy) ** 2; if (d < best) {best = d; av = ac[i - 1] + t * Math.sqrt(L2)}
    }
    if (best <= ancho * ancho) out.push({e, p: e.pr[fi], aRuta: Math.sqrt(best), av: av / ac.at(-1)});
  }
  return out.sort((u, v) => u.aRuta - v.aRuta);
}
async function desvios(o, d, cand) {  // (origen → gasolinera → destino) − (origen → destino)
  const m = mem(cD, claveAB(o, d)), falta = cand.filter(x => !m.has(x.e.id));
  for (let i = 0; i < falta.length; i += 98) {
    const g = falta.slice(i, i + 98), idx = g.map((_, j) => j + 2).join(';');
    const {durations: T, distances: D} = await osrm(`/table/v1/driving/${[o, d, ...g.map(x => x.e)].map(pt).join(';')}?sources=0;${idx}&destinations=1;${idx}&annotations=duration,distance`);
    g.forEach((x, n) => {const a = T[0][n + 1], b = T[n + 1][0]; m.set(x.e.id, a == null || b == null ? null : {ida: a / 60, t: Math.max(0, a + b - T[0][0]), km: Math.max(0, (D[0][n + 1] + D[n + 1][0] - D[0][0]) / 1000)})});
    if (i + 98 < falta.length) await espera(300);
  }
  cand.forEach(x => {x.det = m.get(x.e.id) ?? null});
}

/* ---------- Precios: base publicada + Ministerio en directo ---------- */
const MIN = 'https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/';
const vivo = new Map(), enVuelo = new Map(), ultBuena = new Map();  // por provincia
let pidsVista = new Set();
const numES = v => v && v.trim() ? parseFloat(v.replace(',', '.')) : null;
function aFecha(s) {const [d, m, y, h = 0, i = 0] = s.match(/\d+/g).map(Number); return new Date(y, m - 1, d, h, i)}
const minDesde = s => (Date.now() - aFecha(s)) / 6e4;
async function cargarBase() {
  const j = await pedir('data.json', 30000);
  meta = j; FUELS = j.combustibles;
  E = j.filas.map(f => ({id: f[0], tv: f[1], pid: f[2], mid: f[3], r: f[4], d: f[5], m: f[6], p: f[7], cp: f[8], h: f[9], lat: f[10], lon: f[11], pr: f.slice(12)}));
  porId = new Map(E.map(e => [e.id, e]));
  try {  // última descarga buena de este dispositivo, si es más reciente que la base
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k); if (!key?.startsWith('gas.ult.')) continue;
      const g = JSON.parse(localStorage.getItem(key)); if (!g?.fecha || aFecha(g.fecha) <= aFecha(meta.fecha)) continue;
      for (const [id, tv, mid, h, ...pr] of g.filas) {const e = porId.get(id); if (e) Object.assign(e, {tv, mid, h, pr})}
      ultBuena.set(key.slice(8), g.fecha);
    }
  } catch {}
  const acc = new Map();
  for (const e of E) for (const [k, label, sub] of [['m' + e.m + e.p, e.m, e.p], ['c' + e.cp, 'CP ' + e.cp, e.m]]) {
    const a = acc.get(k) || {label, sub, lat: 0, lon: 0, n: 0, key: norm(k[0] === 'c' ? e.cp : label)}; a.lat += e.lat; a.lon += e.lon; a.n++; acc.set(k, a);
  }
  lugares = [...acc.values()].map(a => ({...a, lat: a.lat / a.n, lon: a.lon / a.n}));
  chips();
}
function enDirecto(pids, forzar = false) {
  return Promise.all([...pids].map(p => {
    if (enVuelo.has(p)) return enVuelo.get(p);
    const v = vivo.get(p); if (!forzar && v && Date.now() - v.t < (v.error ? 1 : 10) * 6e4) return false;
    const q = pedir(MIN + 'EstacionesTerrestres/FiltroProvincia/' + p, 15000, {cache: 'no-store', headers: {Accept: 'application/json'}}).then(j => {
      if (!j.ListaEESSPrecio?.length) throw 0;
      const filas = [];
      for (const s of j.ListaEESSPrecio) {
        const pr = FUELS.map(f => numES(s[f[2]])), tv = s['Tipo Venta'] || 'P', h = s.Horario.trim(), mid = s.IDMunicipio; let e = porId.get(s.IDEESS);
        filas.push([s.IDEESS, tv, mid, h, ...pr]);
        if (!e) {const lat = numES(s.Latitud), lon = numES(s['Longitud (WGS84)']); if (lat == null || lon == null) continue;
          e = {id: s.IDEESS, pid: s.IDProvincia, r: s['Rótulo'].trim(), d: titulo(s['Dirección'].trim()), m: s.Municipio.trim(), p: titulo(s.Provincia.trim()), cp: s['C.P.'], lat, lon}; E.push(e); porId.set(e.id, e)}
        Object.assign(e, {tv, mid, h, pr});
      }
      vivo.set(p, {t: Date.now(), fecha: j.Fecha}); ultBuena.set(p, j.Fecha); store.set('ult.' + p, {fecha: j.Fecha, filas});
      return true;
    }).catch(() => {vivo.set(p, {t: Date.now(), error: true}); setTimeout(refrescar, 65000); return false}).finally(() => enVuelo.delete(p));
    enVuelo.set(p, q); return q;
  })).then(r => {frescura(); return r.some(Boolean)});
}
function frescura() {
  const ps = [...pidsVista], hora = f => f.toLocaleTimeString('es-ES', {hour: '2-digit', minute: '2-digit'});
  const cuando = f => f.toDateString() === new Date().toDateString() ? 'de las ' + hora(f) : 'del ' + f.toLocaleDateString('es-ES', {day: 'numeric', month: 'short'});
  const vieja = l => l.map(aFecha).sort((a, b) => a - b)[0];
  if (!ps.length) return $('fresco').textContent = '';
  if (ps.every(p => vivo.has(p))) $('fresco').textContent = 'Precios ' + cuando(vieja(ps.map(p => vivo.get(p).fecha || ultBuena.get(p) || meta.fecha)));
  else $('fresco').textContent = 'Actualizando…';
}

/* ---------- Buscador de calles, sitios y municipios ---------- */
const ES_DIR = /\d|^(c\/|calle|carrer|cl |av|pl\b|pla[zcç]|pz|paseo|passeig|cami|ctra|carretera|ronda|rda|travesia|urb)/;
const cS = new Map();
function enMunicipio(nq) {  // «pabellón paterna» → buscar «pabellón» dentro del Paterna más cercano
  const c = st.centro; if (!c) return null; let m = null;
  for (const p of lugares) {
    if (p.label.startsWith('CP ')) continue;
    const k = p.key.split('/').find(k => k.length > 2 && nq.endsWith(' ' + k)); if (!k) continue;
    const d = km(c.lat, c.lon, p.lat, p.lon); if (d < 150 && (!m || d < m.d)) m = {...p, d, q: nq.slice(0, -k.length).replace(/\s(en|de|del|la|el|d)?\s*$/, '').trim()};
  }
  return m && m.q.length > 2 ? m : null;
}
async function photon(q, cerca, en) {
  const c = en || st.centro, z = en ? `&bbox=${c.lon - .07},${c.lat - .055},${c.lon + .07},${c.lat + .055}` : cerca && c ? `&bbox=${c.lon - .8},${c.lat - .6},${c.lon + .8},${c.lat + .6}` : '&bbox=-18.3,27.5,4.4,43.9';
  const j = await pedir(`https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(q)}${c ? `&lat=${c.lat.toFixed(3)}&lon=${c.lon.toFixed(3)}` : ''}${z}`, 6000);
  return j.features.map(({properties: p, geometry: g}) => {
    const calle = [p.street, p.housenumber].filter(Boolean).join(' '), ciudad = p.city || p.town || p.village || p.county || p.state;
    return {label: p.name || calle || ciudad, sub: [p.name ? calle : '', ciudad === p.name ? p.state : ciudad, p.countrycode !== 'ES' ? p.country : ''].filter(Boolean).join(', '), lat: g.coordinates[1], lon: g.coordinates[0], poco: /_stop|platform|lottery/.test(p.osm_value)};
  });
}
async function carto(q) {
  const j = await pedir('https://www.cartociudad.es/geocoder/api/geocoder/candidates?limit=8&q=' + encodeURIComponent(q.replace(/^c\/\s*/i, 'calle ')), 6000), nq = norm(q);
  return j.filter(a => /portal|callejero|toponimo/i.test(a.type)).map(a => {
    const [dir] = a.address.split(','), enQ = norm(a.muni).split(/[^a-z]+/).filter(w => w.length > 3).some(w => nq.includes(w)), cerca = a.lat && st.centro ? km(st.centro.lat, st.centro.lon, a.lat, a.lng) < 60 : false;
    return {label: titulo(dir), sub: [a.muni, a.province].filter(Boolean).join(', '), lat: a.lat, lon: a.lng, cc: a.lat ? null : {id: a.id, type: a.type, q: a.address}, r: enQ ? 0 : cerca ? 1 : 2};
  }).sort((a, b) => a.r - b.r);
}
async function aFondo(q) {  // solo al pulsar «Buscar»: más preciso, pero no admite sugerencias mientras escribes
  const k = 'N' + norm(q); if (cS.has(k)) return cS.get(k);
  const c = st.centro, j = await pedir(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&accept-language=es&countrycodes=es,fr,pt,ad&q=${encodeURIComponent(q)}${c ? `&viewbox=${c.lon - .8},${c.lat + .6},${c.lon + .8},${c.lat - .6}` : ''}`, 9000);
  const r = j.map(x => {const a = x.address, calle = [a.road, a.house_number].filter(Boolean).join(', '), ci = a.city || a.town || a.village || a.municipality || a.state; return {label: x.name || calle || ci, sub: [x.name && x.name !== a.road ? calle : '', ci === x.name ? a.state : ci].filter(Boolean).join(', '), lat: +x.lat, lon: +x.lon}});
  cS.set(k, r); return r;
}
function unicos(l) {const o = []; for (const p of l) if (p.label && !o.some(q => norm(q.label) === norm(p.label) && (norm(q.sub) === norm(p.sub) || p.lat && q.lat && km(p.lat, p.lon, q.lat, q.lon) < .15))) o.push(p); return o}
function buscador(inp, ul, elegido, vaciado = () => {}) {
  let sugs = [], sel = -1, turno = 0, reloj;
  const cerrar = () => {ul.hidden = true; sel = -1};
  const ver = (info = '', mas = true) => {
    const q = inp.value.trim();
    const c = st.centro, m = mas && q.length > 2 ? `<li class="mas-s" data-mas>Buscar «${esc(q)}»</li>` : '', en = m && enMunicipio(norm(q));
    const flojo = !info && m && sugs.length && c && !sugs.some(p => p.key || p.cc || (en ? norm(p.sub).includes(en.key.split('/')[0]) : km(c.lat, c.lon, p.lat, p.lon) < 60));  // nada convincente: «Buscar» va primero
    ul.innerHTML = (flojo ? m : '') + sugs.map((p, i) => `<li data-i="${i}" class="${i === sel ? 'sel' : ''}">${esc(p.label)}<small>${esc(p.sub)}</small></li>`).join('') + (info ? `<li class="info">${info}</li>` : '') + (flojo ? '' : m);
    ul.hidden = false;
  };
  const elegir = async p => {
    if (p.cc) {try {const j = await pedir(`https://www.cartociudad.es/geocoder/api/geocoder/find?type=${p.cc.type}&id=${p.cc.id}&q=${encodeURIComponent(p.cc.q)}`, 7000); if (!j.lat) throw 0; p.lat = j.lat; p.lon = j.lng; p.cc = null} catch {return toast('No encuentro el punto exacto de esa calle. Prueba con el número.')}}
    turno++; clearTimeout(reloj); cerrar(); inp.blur(); elegido(p);
  };
  const fondo = async () => {
    const q = inp.value.trim(), t = ++turno; clearTimeout(reloj); if (q.length < 2) return;
    const ex = lugares.find(p => p.key === norm(q)); if (ex) return elegir(ex);
    sugs = []; ver('Buscando…', false);
    try {
      let r = await aFondo(q); if (t !== turno) return;
      if (!r.length || ES_DIR.test(norm(q))) r = unicos([...await carto(q).catch(() => []), ...r]).slice(0, 8);
      if (t !== turno) return; sugs = r; ver(r.length ? '' : 'No lo encuentro. Añade el municipio, o toca el punto en el mapa.', false);
    } catch {if (t === turno) ver('El buscador no responde. Prueba otra vez o toca el punto en el mapa.', false)}
  };
  inp.addEventListener('input', () => {
    const q = inp.value.trim(), nq = norm(q), t = ++turno; clearTimeout(reloj); sel = -1;
    if (!q) {cerrar(); return vaciado()}
    if (q.length < 2) return cerrar();
    const co = q.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
    if (co) {sugs = [{label: 'Ese punto', sub: q, lat: +co[1], lon: +co[2]}]; return ver('', false)}
    const loc = lugares.filter(p => p.key.includes(nq)).sort((a, b) => (b.key.startsWith(nq) - a.key.startsWith(nq)) || b.n - a.n).slice(0, 3);
    sugs = loc; if (/^\d+$/.test(q)) return ver(loc.length ? '' : 'Sin resultados', false);
    ver(q.length > 2 ? 'Buscando…' : '');
    if (q.length > 2) reloj = setTimeout(async () => {
      let r = cS.get(nq);
      if (!r) {
        const dir = ES_DIR.test(nq), [cc, ph] = await Promise.all([dir ? carto(q).catch(() => []) : [], photon(q, true).catch(() => null)]);
        const en = enMunicipio(nq), dentroDe = t === turno && en ? (await photon(en.q, true, en).catch(() => [])).sort((a, b) => norm(b.sub).includes(en.key.split('/')[0]) - norm(a.sub).includes(en.key.split('/')[0])) : [];
        let ph2 = []; if (t === turno && st.centro && ph && ph.length < 2 && cc.length < 2 && !dentroDe.length) ph2 = await photon(q, false).catch(() => []);
        const p = [...dentroDe, ...(ph || []), ...ph2]; r = [...cc.filter(x => x.r < 2), ...p.filter(x => !x.poco), ...cc.filter(x => x.r === 2), ...p.filter(x => x.poco)];
        if (ph && r.length) cS.set(nq, r);
      }
      if (t !== turno) return; sugs = unicos([...loc, ...r]).slice(0, 7); ver();
    }, 380);
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') {e.preventDefault(); sel >= 0 ? elegir(sugs[sel]) : fondo()}
    else if (e.key === 'Escape') cerrar();
    else if (/^Arrow(Up|Down)$/.test(e.key) && sugs.length) {e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + sugs.length) % sugs.length; ver()}
  });
  ul.addEventListener('mousedown', e => e.preventDefault());  // no perder el foco al tocar una sugerencia
  ul.addEventListener('click', e => {const li = e.target.closest('li'); if (!li) return; if ('mas' in li.dataset) fondo(); else if (li.dataset.i) elegir(sugs[li.dataset.i])});
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('blur', () => setTimeout(cerrar, 200));
}

/* ---------- Origen, destino y tus sitios ---------- */
const MIO = 'Tu ubicación', NOMBRE = {casa: 'Casa', trabajo: 'Trabajo'};
let guardando = null, tGps = 0;
function fijarCentro(lat, lon, label) {guarda('centro', {lat, lon, label}); $('q').value = label === MIO ? '' : label; $('q').placeholder = label === MIO ? MIO : 'Calle, lugar o CP'; pintar(true)}
function fijarDestino(p) {if (p && movil() && st.sec !== 'ruta') {st.sec = 'ruta'; document.body.dataset.sec = 'ruta'; marcaVista(); medir()} guarda('destino', p && {lat: p.lat, lon: p.lon, label: p.label, t: Date.now()}, 'dest2'); pintarSitios(); pintar(true)}
function guardarSitio(k, p) {st.sitios = {...st.sitios, [k]: p && {lat: p.lat, lon: p.lon, label: p.label, sub: p.sub || ''}}; if (!p) delete st.sitios[k]; store.set('sitios', st.sitios); pintarSitios()}
function pedirSitio(k) {cerrarHoja(); if (movil()) ir('ruta'); guardando = k; const d = $('dest'); d.value = ''; d.placeholder = `¿Dónde está tu ${k}?`; scrollTo(0, 0); d.focus()}
function pintarSitios() {
  const d = st.destino?.label;
  document.querySelectorAll('.sitio').forEach(b => {const s = st.sitios[b.dataset.s], on = !!s && d === NOMBRE[b.dataset.s]; b.classList.toggle('falta', !s); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', !s ? `Guardar ${NOMBRE[b.dataset.s]}` : on ? `Quitar destino ${NOMBRE[b.dataset.s]}` : `Voy a ${NOMBRE[b.dataset.s]}`)});
  $('dest').value = d || ''; if (!guardando) $('dest').placeholder = '¿A dónde vas?';
  $('sitiosL').innerHTML = Object.keys(NOMBRE).map(k => {const s = st.sitios[k]; return `<div class="aj"><span>${NOMBRE[k]}<small>${s ? esc([s.label, s.sub].filter(Boolean).join(', ')) : 'Sin guardar'}</small></span>${s ? `<button class="quitar" data-borra="${k}">Borrar</button>` : ''}<button class="quitar" data-pon="${k}">${s ? 'Cambiar' : 'Añadir'}</button></div>`}).join('');
}
buscador($('q'), $('sug'), p => fijarCentro(p.lat, p.lon, p.label), () => {});
buscador($('dest'), $('sugD'), p => {
  if (guardando) {const k = guardando; guardando = null; guardarSitio(k, p); toast(`${NOMBRE[k]} guardada en este móvil.`.replace('Trabajo guardada', 'Trabajo guardado')); p = {...p, label: NOMBRE[k]}}
  fijarDestino(p);
}, () => {if (st.destino) fijarDestino(null)});
$('dest').addEventListener('blur', () => setTimeout(() => {if (document.activeElement === $('dest')) return; guardando = null; pintarSitios()}, 400));
$('q').addEventListener('blur', () => setTimeout(() => {if (document.activeElement !== $('q') && st.centro) $('q').value = st.centro.label === MIO ? '' : st.centro.label}, 400));
$('cDestino').addEventListener('click', e => {
  const k = e.target.closest('.sitio')?.dataset.s; if (!k) return; const s = st.sitios[k];
  if (!s) return pedirSitio(k);
  fijarDestino(st.destino?.label === NOMBRE[k] ? null : {...s, label: NOMBRE[k]});
});
const permiso = async () => {try {return (await navigator.permissions.query({name: 'geolocation'})).state === 'granted'} catch {return false}};
async function gps(auto = false) {  // auto: solo si ya hay permiso, para que nunca salte la pregunta sin pulsar «Cerca de mí»
  if (auto && !await permiso()) return;
  if (!navigator.geolocation) return auto || toast('Este navegador no da tu ubicación. Escribe una calle o un municipio.');
  const b = $('gps'), s = b.querySelector('span'); if (!auto) {b.disabled = true; s.textContent = 'Buscando…'}
  const fin = () => {b.disabled = false; s.textContent = 'Cerca de mí'};
  navigator.geolocation.getCurrentPosition(({coords: c}) => {
    fin(); const a = st.centro, nueva = !tGps; tGps = Date.now();
    if (auto && !nueva && a?.label === MIO && km(a.lat, a.lon, c.latitude, c.longitude) < .2) return;  // casi en el mismo sitio: no recalcular
    fijarCentro(c.latitude, c.longitude, MIO);
  }, e => {fin(); if (!auto) toast(e.code === 1 ? 'No tengo permiso para ver tu ubicación. Actívalo en los ajustes del móvil o escribe una calle.' : 'No he podido encontrar tu ubicación. Prueba otra vez o escribe una calle.')},
  {enableHighAccuracy: true, timeout: 10000, maximumAge: 60000});
}
$('gps').onclick = () => gps();
let tToast; function toast(t) {const o = $('toast'); o.textContent = t; o.hidden = false; clearTimeout(tToast); tToast = setTimeout(() => {o.hidden = true}, 1800 + t.length * 45)}

/* ---------- Cálculo ---------- */
const valida = (e, fi) => e.pr[fi] != null && (st.restr || e.tv !== 'R');
const importe = () => Math.max(5, Math.min(300, +st.imp || 30)), consumo = () => Math.max(2, Math.min(20, +st.cons || 6));
const PESO_HORA = {ahorro: 0, equilibrio: 10, rapidez: 25};  // cuánto penaliza por dentro cada hora de viaje (no se enseña)
function costear(x) {
  const ex = x.ruta ? x.det.km : 2 * (x.dk ?? (x.dist ?? 0) * 1.3);                        // km de más por repostar ahí
  x.minX = x.ruta ? x.det.t / 60 : 2 * (x.t != null ? x.t / 60 : ex / 2 / 50 * 60);        // minutos de más
  x.ida = x.ruta ? x.det.ida ?? 0 : x.minX / 2;
  x.desc = descDe(x.e); x.pe = Math.max(.1, x.p - x.desc / 100);                           // lo que pagas tú
  x.lit = importe() / x.pe; x.vl = ex * consumo() / 100; x.net = Math.max(.01, x.lit - x.vl); x.kmX = ex;
  x.coste = importe() / x.net; x.score = (importe() + x.minX / 60 * (PESO_HORA[st.prio] ?? 10)) / x.net;
  return x;
}
const pierdes = (x, net) => Math.max(0, (net - x.net) * x.pe);
const lejos = x => x.ruta ? (x.minX < .5 ? 'En tu camino' : `+${Math.max(1, Math.round(x.minX))} min de desvío`) : x.t != null ? `${Math.max(1, Math.round(x.t / 60))} min (${eur(x.dk, 1)} km)` : x.dist != null ? `${eur(x.dist, 1)} km` : '';
const viaje = x => x.vl < .05 ? '' : `${x.ruta ? 'El desvío' : 'Ir y volver'} gasta ${L1(x.vl)}.`;
const IOS_NUEVO = (() => {const m = navigator.userAgent.match(/(?:iPhone|CPU) OS (\d+)_(\d+)/); return !!m && (+m[1] > 18 || +m[1] === 18 && +m[2] >= 4)})();
function ruta(e) {
  const a = `${e.lat},${e.lon}`, d = dAct() && `${st.destino.lat},${st.destino.lon}`;
  if (st.nav === 'waze') return `https://waze.com/ul?ll=${a}&navigate=yes`;
  if (st.nav === 'apple') return IOS_NUEVO ? `https://maps.apple.com/directions?destination=${d || a}${d ? '&waypoint=' + a : ''}&mode=driving` : `https://maps.apple.com/?daddr=${a}${d ? '+to:' + d : ''}&dirflg=d`;
  return `https://www.google.com/maps/dir/?api=1&destination=${d || a}${d ? '&waypoints=' + a : ''}&travelmode=driving`;
}
const grande = p => {const s = eur(p); return `${s.slice(0, -1)}<sup>${s.slice(-1)}</sup>`};
const FLECHA = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5 21.5 12 12 21.5 2.5 12z"/><path d="M9 15v-4h6m-2.2-2.2L15 11l-2.2 2.2" stroke-linecap="round"/></svg>';
const X = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>';
const ESTRELLA = on => `<svg viewBox="0 0 24 24" width="20" height="20" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8l2.8 5.8 6.4.8-4.7 4.4 1.2 6.3L12 17l-5.7 3.1 1.2-6.3-4.7-4.4 6.4-.8z"/></svg>`;

/* ---------- Pintar ---------- */
let turno = 0, mejorId = null, orden = [], refNet = null;
function vacio(t, txt) {$('resumen').hidden = true; $('lista').innerHTML = ''; $('vacio').hidden = false; $('vacio').innerHTML = `<h2>${esc(t)}</h2><p>${txt}</p>`; orden = []; etiquetar()}
const cargando = (t, hecho = []) => {$('vacio').hidden = true; $('lista').innerHTML = ''; $('resumen').hidden = false; $('resumen').innerHTML = `<div class="cargando" role="status">${hecho.map(h => `<p class="hecho">${h}</p>`).join('')}<p class="ahora">${t}</p></div>`};
function textos() {
  const m = modoAct(), F = FUELS[fIdx()]?.[1] || '';
  $('filtrosTxt').textContent = `${F}, ${importe()} €, ${m === 'ruta' ? `de camino a ${st.destino.label}` : m === 'tiempo' ? `a ${st.min} min` : m === 'km' ? `a ${st.radio} km` : 'en tu zona'}`;
  $('ajZona').hidden = m === 'ruta'; $('ajRuta').hidden = m !== 'ruta'; $('ajRutaT').textContent = m === 'ruta' ? `De camino a ${st.destino.label}` : '';
  document.querySelectorAll('#modos button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === st.modo));
  document.querySelectorAll('#ajZona [data-solo]').forEach(b => {b.hidden = b.dataset.solo !== st.modo});
  document.querySelectorAll('#impG button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === importe()));
  $('dib').textContent = st.zona ? 'Dibujar otra' : 'Dibujar';
  const f = festivo(); $('festivo').hidden = !f; if (f) $('festivo').textContent = `Hoy es ${f}: algunas gasolineras cambian el horario. Confírmalo antes de ir.`;
}
function provincias(m, c, d) {
  const s = new Set(), R = m === 'km' ? st.radio : st.min * 1.8;
  for (const e of E) if (!s.has(e.pid) && (m === 'zona' ? dentro(e.lat, e.lon, st.zona)
    : m === 'ruta' ? e.lat > Math.min(c.lat, d.lat) - .1 && e.lat < Math.max(c.lat, d.lat) + .1 && e.lon > Math.min(c.lon, d.lon) - .12 && e.lon < Math.max(c.lon, d.lon) + .12
    : Math.abs(e.lat - c.lat) < R / 100 && km(c.lat, c.lon, e.lat, e.lon) <= R)) s.add(e.pid);
  return s;
}
function metaHoy(a, pe) {
  if (a < .05) return ''; const v = nivel(repos()), s = a / pe, f = Math.min(1, (v.c + s) / v.l);
  return `<div class="meta hoy"><div class="mb"><i style="--de:${v.q * 100}%;--a:${v.q * 100}%"></i><u style="left:${v.q * 100}%;width:${(f - v.q) * 100}%"></u></div><p>${f >= 1 ? `Repostando aquí <b>llenas tu ${v.n}</b> de ${v.l} l` : `Suma <b class="num">${L1(s)}</b> gratis a tu ${v.n} de ${v.l} l`}</p></div>`;
}
// Viaje largo: qué paradas hacen falta según los kilómetros que te quedan. Cada tramo se apura, sin bajar del margen
const RESERVA = 50;
function repartidas(l) {  // como mucho 300, repartidas por toda la ruta y quedándose las baratas de cada tramo
  if (l.length <= 300) return l; const g = {}; l.forEach(x => (g[Math.min(74, Math.floor(x.av * 75))] ??= []).push(x));
  return Object.values(g).flatMap(v => v.sort((a, b) => a.p - b.p).slice(0, 4));
}
function planifica(xs, total) {
  const s = []; let pos = 0, alc = st.aut - RESERVA;
  while (total - pos > alc && s.length < 9) {
    const v = xs.filter(x => x.km > pos + 1 && x.km <= pos + alc), w = v.filter(x => x.km >= pos + alc * .5), b = (w.length ? w : v).sort((a, b) => a.score - b.score)[0];
    if (!b) return {ok: false, s, pos}; s.push(b); pos = b.km; alc = Math.max(100, st.autL) - RESERVA;
  }
  return {ok: total - pos <= alc, s, pos};
}
function planHTML(p, total, c, d) {
  const n = p.s.length, k = v => Math.round(v), url = `https://www.google.com/maps/dir/?api=1&origin=${c.lat},${c.lon}&destination=${d.lat},${d.lon}&waypoints=${p.s.map(x => x.e.lat + ',' + x.e.lon).join('%7C')}&travelmode=driving`;
  return `<div class="plan"><h2>${k(total)} km hasta ${esc(d.label)}</h2><p class="nota">${n ? `${n === 1 ? 'Te basta con una parada' : `Haz ${n} paradas`}, llenando el depósito en cada una y con ${RESERVA} km de margen.` : `Llegas sin repostar: te quedan ${st.aut} km. Si te conviene, abajo tienes la mejor de camino.`}</p>
    ${n ? `<ol><li class="fin"><span>Salida</span></li>${p.s.map(x => `<li data-id="${esc(x.e.id)}"><button><b>${esc(x.e.r)}</b><span class="nota">km ${k(x.km)}, ${esc(x.e.m)}, ${lejos(x).toLowerCase()}</span></button><b class="num">${eur(x.pe)}</b></li>`).join('')}<li class="fin"><span>${esc(d.label)}</span></li></ol>` : ''}
    ${p.ok ? '' : `<p class="ce">Desde el km ${k(p.pos)} no encuentro ninguna a tu alcance. Prueba con más desvío en Ajustes.</p>`}
    ${n > 1 ? `<a class="btn" data-id="${esc(p.s[0].e.id)}" href="${url}" target="_blank" rel="noopener">Abrir el viaje en Google Maps</a>` : ''}</div>`;
}
const dondeP = () => {const n = [...new Set([...pidsVista].map(p => E.find(e => e.pid === p)?.p.split('/')[0].trim()).filter(Boolean))]; return n.length === 1 ? ' en ' + esc(n[0]) : n.length ? ` en ${n.length} provincias` : ''};
async function pintar(encaja = false) {
  const tk = ++turno, viejo = () => tk !== turno, fi = fIdx(), c = st.centro, d = dAct(), m = modoAct();
  if (fi < 0) return;
  textos(); base.clearLayers();
  if (c) L.marker([c.lat, c.lon], {icon: L.divIcon({className: '', html: '<div class="yo"></div>', iconSize: [20, 20]}), interactive: false}).addTo(base);
  if (d) L.marker([d.lat, d.lon], {icon: L.divIcon({className: '', html: '<div class="dest-mk"></div>', iconSize: [18, 18]}), interactive: false}).addTo(base);
  capa.clearLayers(); etiq.clearLayers(); resX = new Map(); refM = null;
  if (m !== 'zona' && !c) {pidsVista = new Set(); frescura(); pintarFavs(); return vacio('¿Dónde vas a repostar?', 'Usa tu ubicación o escribe una calle, un sitio o un municipio. Si ya vas a algún lado, dime a dónde y te busco gasolineras que te pillen de camino.<br><button class="btn rojo" data-gps>Usar mi ubicación</button><button class="btn" data-mapa>Elegir en el mapa</button>')}
  if (movil() && st.sec === 'ruta' && !d) {pidsVista = new Set(); frescura(); $('favs').hidden = true; return vacio('¿A dónde vas?', 'Escribe arriba tu destino y te digo dónde repostar de camino. Si es un viaje largo, pon los kilómetros que te quedan y calculo las paradas.')}
  if (m === 'zona' && !st.zona) return vacio('Dibuja tu zona', 'Toca en el mapa las esquinas de la zona que quieras comparar.<br><button class="btn rojo" data-dibujar>Dibujar zona</button>');
  if (m === 'ruta' && km(c.lat, c.lon, d.lat, d.lon) < .3) {pintarFavs(); return vacio(`Ya estás en ${d.label}`, 'El destino es donde estás ahora. Elige otro o busca por aquí cerca.<br><button class="btn rojo" data-sindest>Buscar aquí cerca</button>')}

  pidsVista = provincias(m, c, d); const extra = new Set([...pidsVista, ...st.favs.map(id => porId.get(id)?.pid).filter(Boolean)]), descarga = enDirecto(extra); frescura();
  const reciente = [...pidsVista].every(p => vivo.get(p)?.fecha || ultBuena.has(p) && minDesde(ultBuena.get(p)) < 1440);
  if (!reciente) {cargando(`Consultando los precios de hoy${dondeP()}…`); await descarga; if (viejo()) return}  // nunca enseñar de entrada precios de hace días
  else descarga.then(cambio => {if (cambio && !viejo()) pintar()});

  const nE = E.reduce((t, e) => t + pidsVista.has(e.pid), 0), leidos = [`${nE.toLocaleString('es-ES')} gasolineras con precios de hoy${dondeP()}`]; let res = [], nota = '', plan = null, rutaKm = 0;
  if (m === 'zona') {
    L.polygon(st.zona, {color: ROJO, weight: 2, dashArray: '6 6', fillOpacity: .06, interactive: false}).addTo(base);
    for (const e of E) if (valida(e, fi) && dentro(e.lat, e.lon, st.zona)) res.push({e, p: e.pr[fi], dist: c ? km(c.lat, c.lon, e.lat, e.lon) : null});
  } else if (m === 'ruta') {
    let r; if (!cR.has(claveAB(c, d))) cargando('Calculando tu ruta…', leidos);
    try {r = await rutaAB(c, d)} catch {return viejo() || vacio('No puedo calcular la ruta', 'El servicio de rutas no responde ahora mismo.<br><button class="btn rojo" data-otra>Probar otra vez</button><button class="btn" data-sindest>Buscar aquí cerca</button>')}
    if (viejo()) return;
    L.polyline(r.coords, {color: ROJO, weight: 5, opacity: .5, interactive: false}).addTo(base);
    rutaKm = r.km; const cand = repartidas(pasillo(r.coords, fi, Math.min(3, .4 + st.desvio * .25))), ya = cD.get(claveAB(c, d));
    if (cand.some(x => !ya?.has(x.e.id))) cargando(`Mirando cuáles de estas ${cand.length} te pillan de camino…`, [...leidos, 'Ruta calculada']);
    try {await desvios(c, d, cand); if (viejo()) return; res = cand.filter(x => x.det && x.det.t <= st.desvio * 60)}
    catch {if (viejo()) return; nota = 'El servicio de rutas no responde: el desvío es aproximado.'; res = cand.filter(x => x.aRuta <= 1); res.forEach(x => {x.det = {km: x.aRuta * 2.6, t: x.aRuta * 2.6 / 50 * 3600}})}
    res.forEach(x => {x.ruta = true});
  } else {
    const R = m === 'km' ? st.radio : st.min * 1.8, near = [];
    for (const e of E) if (Math.abs(e.lat - c.lat) < R / 100 && valida(e, fi)) {const dist = km(c.lat, c.lon, e.lat, e.lon); if (dist <= R) near.push({e, p: e.pr[fi], dist})}
    if (m === 'km') {res = near; L.circle([c.lat, c.lon], {radius: R * 1000, color: ROJO, weight: 1.5, fill: false, dashArray: '4 6', interactive: false}).addTo(base)}
    else {
      const cand = near.sort((a, b) => a.dist - b.dist).slice(0, 300), ya = cT.get(claveAB(c));
      if (cand.some(x => !ya?.has(x.e.id))) cargando(`Comparando ${cand.length} de tu zona, contando el viaje…`, leidos);
      try {await tiempos(c, cand); if (viejo()) return; res = cand.filter(x => x.t != null && x.t <= st.min * 60)}
      catch {if (viejo()) return; res = near.filter(x => x.dist <= st.min * .8); nota = 'El servicio de rutas no responde: las distancias son en línea recta.'}
    }
  }
  res.forEach(costear);
  if (m === 'ruta') {res.forEach(x => {x.km = x.av * rutaKm}); if (st.aut) {plan = planifica(res.filter(x => !st.abiertas || llegaAbierta(x)), rutaKm); res = res.filter(x => x.km <= st.aut - RESERVA)}}
  if (st.abiertas) res = res.filter(llegaAbierta);
  const F = FUELS[fi][1], donde = m === 'ruta' ? `de camino a ${esc(d.label)}` : m === 'zona' ? 'en tu zona' : `a menos de ${m === 'km' ? st.radio + ' km' : st.min + ' min'} de ${c.label !== MIO ? esc(c.label) : tGps ? 'ti' : 'tu última ubicación'}`;
  if (!res.length && plan) return pintarFavs(), vacio('No llegas con lo que te queda', `Con ${st.aut} km de autonomía no encuentro ninguna a tu alcance en la ruta, dejando ${RESERVA} km de margen. Reposta cerca antes de salir.<br><button class="btn rojo" data-sindest>Buscar aquí cerca</button>`);
  if (!res.length) return pintarFavs(), vacio('No hay ninguna por ahí', `No encuentro ${esc(F)} ${donde}${st.abiertas ? ' que esté abierta' : ''}. ${m === 'ruta' ? 'Prueba con más desvío.' : 'Prueba a buscar más lejos.'}<br><button class="btn rojo" data-mas-lejos>${m === 'zona' ? 'Dibujar otra zona' : m === 'ruta' ? 'Aceptar más desvío' : 'Buscar más lejos'}</button><button class="btn" data-ajustes>Cambiar ajustes</button>`);
  $('vacio').hidden = true;

  const ps = res.map(x => x.pe), min = Math.min(...ps), max = Math.max(...ps), cerca = x => x.ruta ? x.det.t : x.t ?? x.dist ?? 0, ab = new Map(res.map(x => [x, llegaAbierta(x)]));
  res.forEach(x => {x.col = color((x.pe - min) / (max - min || 1)); resX.set(x.e.id, x)});
  const reco = [...res].sort((a, b) => ab.get(b) - ab.get(a) || a.score - b.score || cerca(a) - cerca(b)), total = [...res].sort((a, b) => ab.get(b) - ab.get(a) || a.coste - b.coste);
  const mejor = plan?.s[0] || reco[0], barata = total[0], cerrada = res.filter(x => !ab.get(x)).sort((a, b) => a.coste - b.coste)[0];
  const lista = st.orden === 'total' ? total : st.orden === 'dist' ? [...res].sort((a, b) => cerca(a) - cerca(b)) : reco;
  const media = res.reduce((s, x) => s + x.net, 0) / res.length, mediaP = ps.reduce((a, b) => a + b) / ps.length, ahorro = (mejor.net - media) * mediaP;
  refM = {n: res.length, ps, inv: ps.reduce((t, p) => t + 1 / p, 0) / ps.length, vl: res.reduce((t, x) => t + x.vl, 0) / res.length, p: mediaP}; pintarHucha();
  pintarFavs(); mejorId = mejor.e.id; refNet = barata.net; orden = reco;
  [...reco].reverse().forEach(x => L.circleMarker([x.e.lat, x.e.lon], {radius: 8, color: '#fff', weight: 1.5, fillColor: x.col, fillOpacity: .95, bubblingMouseEvents: false}).on('click', () => hojaFicha(x.e.id)).addTo(capa));
  if (encaja) encuadrar(); else etiquetar();

  const porque = barata !== mejor && pierdes(mejor, barata.net) >= .05 ? `${esc(barata.e.r)} (${esc(barata.e.m)}) sale ${eur(pierdes(mejor, barata.net), 2)} € más barata, pero son ${Math.max(1, Math.round(barata.minX - mejor.minX))} min más.` : '';
  const cer = cerrada && pierdes(mejor, cerrada.net) >= .05 ? `${esc(cerrada.e.r)} (${esc(cerrada.e.m)}) sale ${eur(pierdes(mejor, cerrada.net), 2)} € más barata, pero estará cerrada.` : '';
  $('resumen').hidden = false;
  $('resumen').innerHTML = `${plan ? planHTML(plan, rutaKm, c, d) : ''}<p class="grande"><b>${res.length === 1 ? '1 gasolinera' : res.length + ' gasolineras'}</b> con ${esc(F)} ${donde}</p>
    <div class="hero" data-id="${esc(mejor.e.id)}">
      <div class="hrow"><div class="hp num">${grande(mejor.p)}</div><div><h2 class="hn">${esc(mejor.e.r)} <span class="top">Recomendada</span></h2><p class="hs">${esc(mejor.e.m)}, ${lejos(mejor).replace('En tu', 'en tu')}</p><p class="hs">${estadoTxt(mejor.e, mejor.ida)}</p></div></div>
      <p class="hlit">Con ${importe()} € te llevas <b class="num">${L1(mejor.lit)}</b>${ahorro >= .05 ? ` y ahorras <b class="ahorro num">${eur(ahorro, 2)} €</b>` : ''}</p>
      ${metaHoy(ahorro, mejor.pe)}<a class="btn rojo" href="${ruta(mejor.e)}" target="_blank" rel="noopener">${d ? 'Ir, con parada para repostar' : 'Cómo llegar'}</a>
      ${d && st.nav === 'waze' ? '<p class="nota">Waze no admite paradas: te llevará solo hasta la gasolinera.</p>' : ''}
      ${mejor.desc || porque || cer ? `<p class="nota">${[mejor.desc ? `Con tu descuento pagas ${eur(mejor.pe)} €/l.` : '', porque, cer].filter(Boolean).join(' ')}</p>` : ''}
    </div>
    <div class="leyenda"><span class="num">${eur(min)}</span><i style="--p:${((mejor.pe - min) / (max - min || 1) * 100).toFixed(1)}%"></i><span class="num">${eur(max)} €/l</span></div>
    ${nota ? `<p class="nota">${nota}</p>` : ''}<p class="tend" id="tend" hidden></p>`;
  $('lista').innerHTML = `<li class="lt">${{total: 'Más baratas primero, contando el viaje', dist: 'Más cercanas primero'}[st.orden] || 'Recomendadas primero'}</li>` + lista.slice(0, st.max).map(tarjeta).join('')
    + (lista.length > st.max ? `<li><button class="btn mas" id="mas">Ver ${Math.min(30, lista.length - st.max)} más</button></li>` : '');
  const cuenta = {}; res.forEach(x => {cuenta[x.e.pid] = (cuenta[x.e.pid] || 0) + 1}); tendencia(Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a])[0], fi, tk);
}
function tarjeta(x) {
  const e = x.e, dif = x.lit ? pierdes(x, refNet) : 0;
  return `<li class="est" data-id="${esc(e.id)}"><div class="precio num" style="--c:${x.col || 'var(--line)'}">${x.p != null ? grande(x.p) : 'No hay'}</div>
    <div><h3><button>${esc(e.r)}</button>${e.id === mejorId ? ' <span class="top">Recomendada</span>' : ''}${e.tv === 'R' ? ' <span class="socio">Solo socios</span>' : ''}</h3>
    <p class="l">${[lejos(x), estadoTxt(e, x.ida)].filter(Boolean).join(', ')}</p>
    <p>${esc(e.m)}${x.desc ? `, tú pagas ${eur(x.pe)}` : ''}${dif >= .05 ? `, <span class="menos num">${eur(dif, 2)} € más cara</span>` : ''}</p></div>
    <a class="irc" href="${ruta(e)}" target="_blank" rel="noopener" aria-label="Cómo llegar a ${esc(e.r)}">${FLECHA}</a></li>`;
}
function deFav(id) {  // la misma cuenta que en la lista; si no está en ella, en línea recta
  if (resX.has(id)) return resX.get(id);
  const e = porId.get(id), fi = fIdx(), c = st.centro; if (!e) return null;
  const x = {e, p: e.pr[fi], dist: c ? km(c.lat, c.lon, e.lat, e.lon) : null}; return x.p != null ? costear(x) : x;
}
function pintarFavs() {
  const xs = st.favs.map(deFav).filter(Boolean); $('favs').hidden = !xs.length;
  const r = refNet; refNet = null; mejorId = null;
  $('favs').innerHTML = xs.length ? `<p class="lt">Tus favoritas</p><ul class="lista">${xs.map(x => tarjeta({...x, col: x.col})).join('')}</ul>` : ''; refNet = r;
}
// Tendencia: media de hoy frente a la de hace 7 días, preguntando al Ministerio (se guarda para no repetir)
const mediaDe = pr => {const v = pr.filter(p => p != null); return v.length ? v.reduce((a, b) => a + b) / v.length : null};
async function tendencia(pid, fi, tk) {
  if (!vivo.get(pid)?.fecha) return;
  const f = new Date(); f.setDate(f.getDate() - 7); const dia = [f.getDate(), f.getMonth() + 1].map(n => String(n).padStart(2, '0')).join('-') + '-' + f.getFullYear(), g = store.get('m7', {}), k = pid + '|' + dia;
  try {
    if (!g[k]) {
      const j = await pedir(`${MIN}EstacionesTerrestresHist/FiltroProvincia/${dia}/${pid}`, 15000, {headers: {Accept: 'application/json'}}), l = j.ListaEESSPrecio.filter(s => s['Tipo Venta'] !== 'R');
      for (const q in g) if (!q.endsWith(dia)) delete g[q];
      g[k] = FUELS.map(c => mediaDe(l.map(s => numES(s[c[2]])))); store.set('m7', g);
    }
  } catch {return}
  const hoy = mediaDe(E.filter(e => e.pid === pid && e.tv !== 'R').map(e => e.pr[fi])), t = $('tend'), prov = E.find(e => e.pid === pid)?.p.split('/')[0].trim();
  if (tk !== turno || !t || hoy == null || g[k][fi] == null) return;
  const dif = (hoy - g[k][fi]) * 100, F = esc(FUELS[fi][1]); t.hidden = false;
  t.innerHTML = Math.abs(dif) < .3 ? `En ${esc(prov)}, ${F} está igual que hace una semana.` : `En ${esc(prov)}, ${F} está <span class="${dif > 0 ? 'sube' : 'baja'}">${eur(Math.abs(dif), 1)} céntimos más ${dif > 0 ? 'cara' : 'barata'}</span> que hace una semana.`.replace(/(Diésel|GLP)(.*)más cara/, '$1$2más caro').replace(/(Diésel|GLP)(.*)más barata/, '$1$2más barato');
}

/* ---------- Hojas (ficha, punto del mapa, ajustes) ---------- */
function abrirHoja(tipo, velo) {
  $('ficha').hidden = tipo === 'ajustes'; $('ajustes').hidden = tipo !== 'ajustes'; $('velo').hidden = !velo; document.body.dataset.hoja = tipo;
  const h = $(tipo === 'ajustes' ? 'ajustes' : 'ficha'); h.scrollTop = 0; h.focus({preventScroll: true});
  if (!history.state?.hoja) history.pushState({hoja: 1}, '');  // el gesto «atrás» cierra la hoja, no la app
}
function ocultarHoja() {$('ficha').hidden = $('ajustes').hidden = $('velo').hidden = true; delete document.body.dataset.hoja; marca?.remove(); marca = null; st.sel = null}
function cerrarHoja() {if (!document.body.dataset.hoja) return; ocultarHoja(); if (history.state?.hoja) history.back()}
addEventListener('popstate', () => {if (document.body.dataset.hoja) ocultarHoja()});
let marca = null;
const enMapa = () => !movil() || document.body.dataset.vista === 'mapa';
function hojaFicha(id) {
  const x = deFav(id), e = x?.e, fi = fIdx(); if (!e) return;
  st.sel = id; const fav = st.favs.includes(id);
  $('ficha').innerHTML = `<div class="hcab"><h2>${esc(e.r)}</h2><button class="cerrar" data-cerrar aria-label="Cerrar">${X}</button></div><div class="fic">
    <div class="fpre"><span class="hp num">${x.p != null ? grande(x.p) : 'No hay'}</span><span>${x.p != null ? '€/l de ' : ''}${esc(FUELS[fi][1])}${x.desc ? `<br><b>Tú pagas ${eur(x.pe)} €/l</b>` : ''}</span></div>
    <p>${[lejos(x), estadoTxt(e, x.ida)].filter(Boolean).join('. ')}.${x.lit ? ` Con ${importe()} € te llevas <b class="num">${L1(x.lit)}</b>. ${viaje(x)}` : ''}</p>
    <div class="acc"><a class="btn rojo" href="${ruta(e)}" target="_blank" rel="noopener">${dAct() ? 'Ir, con parada para repostar' : 'Cómo llegar'}</a><button class="btn${fav ? ' guardada' : ''}" data-fav="${esc(id)}" aria-pressed="${fav}">${ESTRELLA(fav)}${fav ? 'Guardada' : 'Guardar'}</button><button class="btn" data-ver="${esc(id)}">${enMapa() ? 'Centrar' : 'Ver en el mapa'}</button>${x.lit ? `<button class="btn ya" data-ya="${esc(id)}">Ya he repostado aquí</button>` : ''}</div>
    <p class="nota">${esc(e.d)}, ${esc(e.m)}<br>${esc(e.h)}<br><a class="enl" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`Gasolinera ${e.r}, ${e.d}, ${e.m}`)}" target="_blank" rel="noopener">Ver horario de hoy en Google Maps</a></p>
    <div class="evo"><p class="nota">Precio de los últimos 14 días</p><div id="evo"><div class="graf"><span class="nota">Cargando…</span></div></div></div>
    <ul class="otros">${FUELS.map((f, k) => e.pr[k] != null ? `<li class="${k === fi ? 'act' : ''}"><span>${esc(f[1])}</span><span class="num">${eur(e.pr[k])} €/l</span></li>` : '').join('')}</ul></div>`;
  abrirHoja('ficha', !enMapa()); if (enMapa()) resaltar(e, false); historia(e, fi);
}
function resaltar(e, zoom) {
  marca?.remove(); marca = L.circleMarker([e.lat, e.lon], {radius: 14, color: ROJO, weight: 3, fill: false, interactive: false}).addTo(mapa);
  const z = zoom ? Math.max(mapa.getZoom(), 15) : mapa.getZoom(), p = mapa.project([e.lat, e.lon], z);
  if (movil()) p.y += mapa.getSize().y * .24;  // que quede por encima de la ficha
  mapa.setView(mapa.unproject(p, z), z);
}
function hojaPunto(lat, lon) {
  $('ficha').innerHTML = `<div class="hcab"><h2>¿Qué hago con este punto?</h2><button class="cerrar" data-cerrar aria-label="Cerrar">${X}</button></div>
    <div class="acc" data-lat="${lat}" data-lon="${lon}"><button class="btn rojo" data-p="aqui">Buscar gasolineras aquí</button><button class="btn" data-p="voy" style="grid-column:1/-1">Voy aquí</button><button class="btn" data-p="casa">Es mi casa</button><button class="btn" data-p="trabajo">Es mi trabajo</button></div>`;
  abrirHoja('punto', false); marca?.remove(); marca = L.circleMarker([lat, lon], {radius: 9, color: '#fff', weight: 3, fillColor: ROJO, fillOpacity: 1, interactive: false}).addTo(mapa);
}
$('ficha').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.fav) {const id = b.dataset.fav; guarda('favs', st.favs.includes(id) ? st.favs.filter(f => f !== id) : [...st.favs, id]); const on = st.favs.includes(id); b.innerHTML = ESTRELLA(on) + (on ? 'Guardada' : 'Guardar'); b.classList.toggle('guardada', on); b.setAttribute('aria-pressed', on); const m = mejorId; pintarFavs(); mejorId = m}
  if (b.dataset.ver) {const x = porId.get(b.dataset.ver); if (movil() && !enMapa()) {setVista('mapa', false); $('velo').hidden = true; b.textContent = 'Centrar'} setTimeout(() => resaltar(x, true), 60)}
  if (b.dataset.p) {
    const {lat, lon} = b.parentElement.dataset, p = {lat: +lat, lon: +lon, label: 'Punto del mapa', sub: ''}, k = b.dataset.p; cerrarHoja();
    if (k === 'aqui') fijarCentro(p.lat, p.lon, p.label); else if (k === 'voy') {st.centro ? fijarDestino(p) : toast('Primero dime desde dónde sales.')} else {guardarSitio(k, p); toast(`Hecho. Usa el botón ${NOMBRE[k]} cuando vayas para allá.`)}
  }
});
document.addEventListener('click', e => {if (e.target.closest('[data-cerrar]') || e.target === $('velo')) cerrarHoja()});
addEventListener('keydown', e => {if (e.key === 'Escape') document.querySelector('.tuto') ? tutorial(99) : cerrarHoja()});

/* ---------- Gráfica de 14 días ---------- */
const cH = new Map();
function diaHist(mid, d) {
  const k = `${[d.getDate(), d.getMonth() + 1].map(n => String(n).padStart(2, '0')).join('-')}-${d.getFullYear()}/${mid}`;
  if (!cH.has(k)) cH.set(k, pedir(MIN + 'EstacionesTerrestresHist/FiltroMunicipio/' + k, 15000, {headers: {Accept: 'application/json'}}).then(j => new Map((j.ListaEESSPrecio || []).map(s => [s.IDEESS, FUELS.map(c => numES(s[c[2]]))]))).catch(() => {cH.delete(k); return new Map()}));
  return cH.get(k);
}
async function historia(e, fi) {
  const hoy = new Date(); hoy.setHours(12, 0, 0, 0);
  const dias = Array.from({length: 14}, (_, n) => {const d = new Date(hoy); d.setDate(d.getDate() - 14 + n); return d}), ms = e.mid ? await Promise.all(dias.map(d => diaHist(e.mid, d))) : [];
  const box = $('evo'); if (st.sel !== e.id || !box) return;
  const s = dias.map((d, n) => [d, ms[n]?.get(e.id)?.[fi] ?? null]).concat([[hoy, e.pr[fi]]]).filter(v => v[1] != null);
  if (s.length < 2) {box.innerHTML = '<p class="nota">No hay precios anteriores de esta gasolinera.</p>'; return}
  const dif = (s.at(-1)[1] - s[0][1]) * 100, dias0 = Math.round((s.at(-1)[0] - s[0][0]) / 864e5);
  box.innerHTML = `<p class="evo-r ${dif > .1 ? 'sube' : dif < -.1 ? 'baja' : ''}">${Math.abs(dif) < .1 ? `Cuesta lo mismo que hace ${dias0} días` : `Ha ${dif > 0 ? 'subido' : 'bajado'} ${eur(Math.abs(dif), 1)} céntimos en ${dias0} días`}</p><div class="graf"></div>`;
  grafica(box.querySelector('.graf'), s);
}
function grafica(box, serie) {
  const n = serie.length, ys = serie.map(v => v[1]), lo0 = Math.min(...ys), hi0 = Math.max(...ys), m = Math.max((hi0 - lo0) * .2, .004), lo = lo0 - m, hi = hi0 + m, W = Math.max(260, box.clientWidth), H = 180, iz = 8, de = 46, ar = 12, ab = 34;
  const px = k => iz + k / (n - 1) * (W - iz - de), py = v => ar + (hi - v) / (hi - lo) * (H - ar - ab), hoy = new Date().toDateString(), loc = (d, o) => d.toLocaleDateString('es-ES', o).replace('.', ''), paso = Math.ceil(n * 19 / (W - iz - de));
  const ticks = hi0 - lo0 < 1e-4 ? [hi0] : [hi0, (hi0 + lo0) / 2, lo0];
  box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Precio de los últimos días, entre ${eur(lo0)} y ${eur(hi0)} euros por litro">
    ${ticks.map(v => `<line class="rej" x1="${iz}" x2="${W - de + 4}" y1="${py(v)}" y2="${py(v)}"/><text x="${W - de + 8}" y="${py(v) + 4}">${eur(v)}</text>`).join('')}
    <path class="area" d="M${px(0)},${H - ab} ${serie.map((v, k) => `L${px(k).toFixed(1)},${py(v[1]).toFixed(1)}`).join(' ')} L${px(n - 1)},${H - ab}Z"/>
    <polyline class="lin" points="${serie.map((v, k) => px(k).toFixed(1) + ',' + py(v[1]).toFixed(1)).join(' ')}"/>${serie.map((v, k) => `<circle class="pt" cx="${px(k).toFixed(1)}" cy="${py(v[1]).toFixed(1)}" r="2.5"/>`).join('')}
    ${serie.map(([d], k) => (n - 1 - k) % paso ? '' : `<text x="${px(k)}" y="${H - 18}" text-anchor="middle">${d.toDateString() === hoy ? 'hoy' : d.getDate()}</text>${k === 0 || d.getDate() === 1 ? `<text x="${px(k)}" y="${H - 4}" text-anchor="middle">${loc(d, {month: 'short'})}</text>` : ''}`).join('')}
    <line class="cursor" y1="${ar - 6}" y2="${H - ab}"/><circle class="sel" r="5"/></svg><div class="tip"></div>`;
  const svg = box.querySelector('svg'), cur = svg.querySelector('.cursor'), sel = svg.querySelector('.sel'), tip = box.querySelector('.tip');
  const ver = k => {const [d, v] = serie[k], x = px(k); cur.setAttribute('x1', x); cur.setAttribute('x2', x); sel.setAttribute('cx', x); sel.setAttribute('cy', py(v)); tip.innerHTML = `<span>${d.toDateString() === hoy ? 'Hoy' : loc(d, {weekday: 'short', day: 'numeric', month: 'short'})}</span><b class="num">${eur(v)} €/l</b>`; tip.style.left = Math.min(Math.max(x - tip.offsetWidth / 2, 0), W - tip.offsetWidth) + 'px'};
  const mover = ev => ver(Math.max(0, Math.min(n - 1, Math.round((ev.clientX - svg.getBoundingClientRect().left - iz) / (W - iz - de) * (n - 1)))));
  svg.addEventListener('pointerdown', mover); svg.addEventListener('pointermove', mover); ver(n - 1);
}

/* ---------- Tu hucha: lo que llevas ahorrado (solo en este móvil) ---------- */
let refM = null, celebra = null;  // refM: con qué se compara cada gasolinera de la búsqueda actual
const calma = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const vibra = () => {try {navigator.vibrate ? navigator.vibrate(14) : $('hap').click()} catch {}};
const signo = v => (v < 0 ? '−' : '+') + eur(Math.abs(v), 2) + ' €';
const repos = () => store.get('repos', []);
// Lo mismo que calcula la recomendación: litros netos (ya sin el viaje) frente a la media de la búsqueda
const ahorroDe = (v, imp) => v.ref ? ((imp / v.p - v.vl) - (imp * v.ref.inv - v.ref.vl)) * v.ref.p : null;
function apuntaViaje(id) {
  const x = resX.get(id) || deFav(id); if (!x?.pe || !x.lit) return null;
  const n = resX.has(id) && refM?.n > 1 ? refM.n : 0;
  return {t: Date.now(), id, r: x.e.r, m: x.e.m, f: st.fuel, p: x.pe, vl: x.vl, imp: importe(), n, k: n ? refM.ps.filter(p => p < x.pe - 1e-6).length + 1 : 0, ref: n ? {inv: refM.inv, vl: refM.vl, p: refM.p} : null};
}
document.addEventListener('click', e => {  // al salir hacia una gasolinera, la app se lo guarda para preguntar a la vuelta
  const a = e.target.closest?.('.hero a.btn,a.irc,.acc a.btn,.plan a.btn'); if (!a) return;
  const v = apuntaViaje(a.closest('[data-id]')?.dataset.id || st.sel); if (v) {store.set('viaje', v); celebra = null; pintarHucha()}
}, true);
const pendiente = () => {const v = store.get('viaje', null), h = v && (Date.now() - v.t) / 36e5; return v && h < 48 && h > .05 ? v : null};  // de 3 minutos a 2 días
const sumas = L => {
  const h = new Date(), an = L.filter(x => new Date(x.t).getFullYear() === h.getFullYear()), me = an.filter(x => new Date(x.t).getMonth() === h.getMonth()), s = l => l.reduce((t, x) => t + (x.a ?? 0), 0);
  return {an: s(an), me: s(me), n: an.length, tot: s(L), lit: an.reduce((t, x) => t + (x.a ?? 0) / x.p, 0)};
};
// Metas: el ahorro se convierte en litros gratis que llenan una garrafa, luego un bidón, luego un depósito
const METAS = [['garrafa', 5], ['bidón', 10], ['bidón grande', 20], ['depósito', 40]], metaN = i => METAS[i] || ['depósito', 40 * (i - 2)];
const FEM = n => n === 'garrafa';
function nivel(L) {
  let c = 0, mx = 0; for (const x of L) {c = Math.max(0, c + (x.a ?? 0) / x.p); mx = Math.max(mx, c)}
  let i = 0; while (mx >= metaN(i)[1] - .005) i++;
  const [n, l] = metaN(i); return {i, n, l, c, q: Math.min(1, c / l)};
}
const MES = new Intl.DateTimeFormat('es-ES', {month: 'long'});
const nota = x => x.k === 1 ? `La más barata de las ${x.n} que comparaste` : x.n && x.k <= x.n / 2 ? `La ${x.k}.ª más barata de ${x.n}` : '';
function reposta(v, imp) {
  const x = {t: Date.now(), id: v.id, r: v.r, m: v.m, f: v.f, imp, p: v.p, n: v.n, k: v.k, a: ahorroDe(v, imp)}, antes = sumas(repos()).me, n0 = nivel(repos());
  store.set('repos', [...repos(), x].slice(-500)); store.set('viaje', null); celebra = {x, antes, n0, n1: nivel(repos())}; vibra(); if (celebra.n1.i > n0.i) setTimeout(() => {vibra(); confeti()}, 700); pintarHucha(true);
}
function confeti() {
  if (calma()) return; const c = document.createElement('div'); c.className = 'confeti'; c.setAttribute('aria-hidden', 'true');
  for (let k = 0; k < 36; k++) {const i = document.createElement('i'); i.style.cssText = `left:${Math.random() * 100}%;--x:${Math.random() * 120 - 60}px;--g:${Math.random() * 900 - 450}deg;background:${['var(--red)', 'var(--ok)', 'var(--fav)', 'var(--blanco)'][k % 4]};animation-delay:${Math.random() * .35}s`; c.append(i)}
  document.body.append(c); setTimeout(() => c.remove(), 2600);
}
const barraMeta = (de, a, t) => `<div class="meta"><div class="mb"><i style="--de:${de * 100}%;--a:${a * 100}%"></i></div><p>${t}</p></div>`;
function metaTxt(c) {  // lo que cuenta la tarjeta al confirmar
  const {n0, n1} = c; if (!(c.x.a > .004)) return '';
  if (n1.i > n0.i) return barraMeta(n0.q, 1, `<b>¡${FEM(n0.n) ? 'Garrafa llena' : n0.n[0].toUpperCase() + n0.n.slice(1) + ' lleno'}!</b> Llevas ${L1(n1.c)} gratis. Ahora, ${FEM(n1.n) ? 'una' : 'un'} ${n1.n} de ${n1.l} l.`);
  return barraMeta(n0.q, n1.q, `Tu ${n1.n}: <b class="num">${eur(n1.c, 1)}</b> de ${n1.l} l gratis`);
}
function sube(el, a, b, f) {  // la cifra sube hasta su valor
  if (calma()) return el.textContent = f(b);
  const t0 = performance.now(), paso = t => {const q = Math.min(1, (t - t0) / 900), z = 1 - (1 - q) ** 3; el.textContent = f(a + (b - a) * z); if (q < 1 && el.isConnected) requestAnimationFrame(paso)}; requestAnimationFrame(paso);
}
function pintarHucha(anima) {
  const L = repos(), S = sumas(L), v = !celebra && pendiente(), A = $('hucha'), B = $('huchaR');
  A.hidden = !v && !celebra;
  if (v) A.innerHTML = `<div class="hq"><p><b>¿Has repostado en ${esc(v.r)}?</b><br><span class="nota">${esc(v.m)}, a ${eur(v.p)} €/l</span></p>
    <div class="hb"><button class="btn rojo" data-h="si">Sí, ${eur(v.imp, v.imp % 1 ? 2 : 0)} €</button><button class="btn" data-h="otro">Otro importe</button><button class="btn" data-h="no">No</button></div>
    <form class="ho" novalidate hidden><input type="number" min="1" max="300" step="0.01" inputmode="decimal" aria-label="Euros que has echado" placeholder="Euros"><button class="btn rojo">Guardar</button></form></div>`;
  else if (celebra) {
    const {x, antes} = celebra, bien = x.a > .004, mes = MES.format(new Date());
    A.innerHTML = `<div class="hc${bien ? ' bien' : ''}${anima ? ' luz' : ''}"><button class="cerrar" data-h="ok" aria-label="Cerrar">${X}</button>
      ${bien ? `<p>Has ahorrado</p><p class="hg num" id="hG">${signo(x.a)}</p>` : `<p class="ht">Repostaje apuntado</p>`}
      ${nota(x) ? `<p class="hnota">${nota(x)}</p>` : ''}
      <p class="hs">${x.a == null ? 'Esta vez no tenía con qué comparar el precio.' : bien ? `En ${mes} llevas <b class="num" id="hM">${eur(antes + x.a, 2)} €</b> en total` : `Has pagado ${eur(Math.abs(x.a), 2)} € más que la media de tu zona, contando el viaje.`}</p>${metaTxt(celebra)}</div>`;
    if (anima && bien) {sube($('hG'), 0, x.a, signo); sube($('hM'), antes, antes + x.a, n => eur(n, 2) + ' €')}
  }
  B.hidden = !E.length;
  B.innerHTML = `<span>Tus repostajes</span><b class="num">${L.length ? eur(Math.abs(S.n ? S.an : S.tot), 2) + ' €' : ''}</b><span class="nota">${L.length ? ((S.n ? S.an : S.tot) < 0 ? 'de más' : 'ahorrados') : 'Mira lo que te ahorras'}</span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>`;
  $('punto').hidden = !v; pintarRepos();
}
$('hucha').addEventListener('click', e => {
  const h = e.target.closest('[data-h]')?.dataset.h, v = pendiente(); if (!h) return;
  if (h === 'ok') {celebra = null; return pintarHucha()}
  if (!v) return pintarHucha();
  if (h === 'si') reposta(v, v.imp); if (h === 'no') {store.set('viaje', null); pintarHucha()}
  if (h === 'otro') {const f = $('hucha').querySelector('form'); f.hidden = false; $('hucha').querySelector('.hb').hidden = true; f.firstElementChild.focus()}
});
$('hucha').addEventListener('submit', e => {e.preventDefault(); const n = Number(e.target.firstElementChild.value), v = pendiente(); if (!(n >= 1 && n <= 300)) return toast('Escribe cuántos euros has echado.'); if (v) {document.activeElement?.blur(); reposta(v, n)}});
// Perfil de repostajes. Sin nada apuntado enseña un ejemplo, para que se vea lo que ofrece
const tanque = v => `<div class="tan" role="img" aria-label="${v.n} de ${v.l} litros, ${Math.round(v.q * 100)} por ciento"><div class="tl" style="--q:${v.q < .01 ? 0 : 6 + v.q * 94}%"><svg viewBox="0 0 240 12" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6Q15 0 30 6T60 6 90 6 120 6 150 6 180 6 210 6 240 6V12H0Z"/></svg></div><i></i><i></i><i></i><b>${Math.round(v.q * 100)} %</b></div>`;
const enRepos = () => document.body.dataset.vista === 'repos';
const ejemplo = () => {const h = new Date(); return [[150, 1.1, 1.449], [118, 2.3, 1.421], [92, 1.6, 1.435], [64, 3.1, 1.399], [38, 2.4, 1.412], [9, 2.8, 1.389]].map(([d, a, p], k) => ({t: h - d * 864e5, r: k % 3 ? 'Ballenoil' : 'Plenergy', m: '', imp: 40, p, a, n: 32, k: 2}))};
function perfilRepos(hoja) {
  const real = repos(), ej = !real.length, L = ej ? ejemplo() : real, S = sumas(L), h = new Date(), tit = ej || !S.n ? ['Ahorrado en total', S.tot, L] : [`Ahorrado en ${h.getFullYear()}`, S.an, L.filter(x => new Date(x.t).getFullYear() === h.getFullYear())], V = tit[2];
  const M = Array.from({length: 6}, (_, k) => {const d = new Date(h.getFullYear(), h.getMonth() - 5 + k, 1), l = L.filter(x => {const q = new Date(x.t); return q.getMonth() === d.getMonth() && q.getFullYear() === d.getFullYear()}); return {d, a: l.reduce((t, x) => t + (x.a ?? 0), 0), n: l.length}}), mx = Math.max(.01, ...M.map(m => m.a));
  const nv = nivel(L), gas = V.reduce((t, x) => t + x.imp, 0), lt = V.reduce((t, x) => t + x.imp / x.p, 0), cu = {}; V.forEach(x => {cu[x.r] = (cu[x.r] || 0) + 1});
  const hab = Object.entries(cu).sort((a, b) => b[1] - a[1])[0], mej = [...V].sort((a, b) => a.p - b.p)[0], dato = (t, v, n = '') => `<div><span class="nota">${t}</span><b class="num">${v}</b>${n ? `<span class="nota">${n}</span>` : ''}</div>`;
  return `${ej ? `<div class="hq"><p><b>Aquí verás lo que te ahorras</b><br><span class="nota">Pulsa «Cómo llegar» en una gasolinera y, cuando vuelvas, te preguntaré si has repostado. También puedes apuntarlo a mano.</span></p><button class="btn rojo" data-apunta>Apuntar un repostaje</button></div><p class="ejt"><span class="socio">Ejemplo</span> Así se verá</p>` : ''}
    <div class="perf${ej ? ' ej' : ''}"${ej ? ' inert' : ''}>
    <div class="tq"><div><p class="nota">${tit[1] < -.004 ? tit[0].replace('Ahorrado', 'Pagado de más') : tit[0]}</p><p class="hg num${tit[1] > 0 ? ' ab' : ''}">${eur(Math.abs(tit[1]), 2)} €</p>${!ej && S.n && S.n < L.length ? `<p class="nota">En total, <b class="num">${eur(S.tot, 2)} €</b> desde que la usas</p>` : ''}
      <p class="tqt">${FEM(nv.n) ? 'Tu garrafa' : 'Tu ' + nv.n} de ${nv.l} l<br><b class="num">${nv.c < .05 ? 'Aún vacía'.replace('vacía', FEM(nv.n) ? 'vacía' : 'vacío') : `${L1(nv.c)} gratis`}</b>${nv.c >= .05 ? `<br><span class="nota">Te ${nv.l - nv.c > 1.05 ? 'faltan' : 'falta'} ${L1(Math.max(.1, nv.l - nv.c))}</span>` : ''}</p></div>${tanque(nv)}</div>
    ${nv.i ? `<ul class="logros" aria-label="Metas conseguidas">${Array.from({length: Math.min(nv.i, 8)}, (_, k) => {const [n, l] = metaN(k + Math.max(0, nv.i - 8)); return `<li><b>✓ ${l} l</b><span>${n}</span></li>`}).join('')}</ul>` : ''}
    ${ej ? '' : '<button class="btn" data-apunta>Apuntar un repostaje</button>'}
    <div class="datos">${dato('Repostajes', V.length, `${eur(gas, 0)} € en total`)}${dato('Precio medio', eur(gas / lt), '€ por litro')}${dato('Tu habitual', esc(hab[0]), hab[1] === 1 ? '1 vez' : hab[1] + ' veces')}${dato('Tu mejor precio', eur(mej.p), esc(mej.r))}</div>
    ${M.some(m => m.n) ? `<div><h3>Ahorro por mes</h3><div class="hm" role="img" aria-label="Ahorro de los últimos seis meses">${M.map(m => `<div><b class="num">${m.n ? eur(m.a, Math.abs(m.a) >= 10 ? 0 : 1) : ''}</b><i class="${m.a < 0 ? 'neg' : ''}" style="height:${Math.max(2, m.a / mx * 80)}px"></i><span>${MES.format(m.d).slice(0, 3)}</span></div>`).join('')}</div></div>` : ''}
    <div><h3>Tus repostajes</h3><ul class="otros">${[...L].reverse().slice(0, ej ? 2 : 60).map(x => `<li><span><b>${esc(x.r)}</b><br><span class="nota">${new Date(x.t).toLocaleDateString('es-ES', {day: 'numeric', month: 'short'})}, ${eur(x.imp, x.imp % 1 ? 2 : 0)} € a ${eur(x.p)}</span></span><span class="hd"><span class="num ${x.a > 0 ? 'ab' : ''}">${x.a == null ? '' : signo(x.a)}</span>${ej ? '' : `<button class="quitar" data-hq="${x.t}" aria-label="Quitar el repostaje de ${esc(x.r)}">Quitar</button>`}</span></li>`).join('')}</ul></div></div>
    <p class="nota">El ahorro se compara con la media de las gasolineras de tu búsqueda, contando el viaje. Se guarda solo en este móvil: si borras la app, se pierde.</p>`;
}
const pintarRepos = () => {if (enRepos()) $('repos').innerHTML = perfilRepos()};
function hojaHucha() {
  if (movil()) {cerrarHoja(); return setVista('repos')}
  st.sel = null; $('ficha').innerHTML = `<div class="hcab"><h2>Tus repostajes</h2><button class="cerrar" data-cerrar aria-label="Cerrar">${X}</button></div><div class="fic">${perfilRepos()}</div>`; abrirHoja('ficha', true);
}
function hojaApunta() {
  const xs = [...resX.values()].sort((a, b) => st.favs.includes(b.e.id) - st.favs.includes(a.e.id) || (a.t ?? a.dist ?? 0) - (b.t ?? b.dist ?? 0)).slice(0, 25); st.sel = null;
  $('ficha').innerHTML = `<div class="hcab"><h2>¿Dónde has repostado?</h2><button class="cerrar" data-cerrar aria-label="Cerrar">${X}</button></div><div class="fic">${xs.length ? `<ul class="otros elige">${xs.map(x => `<li><button data-ya="${esc(x.e.id)}"><span><b>${esc(x.e.r)}</b><br><span class="nota">${esc(x.e.d)}, ${esc(x.e.m)}</span></span><b class="num">${eur(x.pe)}</b></button></li>`).join('')}</ul><p class="nota">Las más cercanas de tu búsqueda, con tus favoritas primero. ¿No está? Búscala en Cerca y pulsa «Ya he repostado aquí».</p>` : '<p>Primero busca tu zona en Cerca. Después podrás elegir la gasolinera aquí.</p>'}</div>`;
  abrirHoja('ficha', true);
}
$('huchaR').onclick = $('verHucha').onclick = hojaHucha;
document.addEventListener('click', e => {if (e.target.closest('[data-apunta]')) hojaApunta()});
$('repos').addEventListener('click', e => quitaRepo(e.target.closest('[data-hq]')));
function quitaRepo(q) {
  if (!q) return; if (!q.dataset.s) {q.dataset.s = 1; q.textContent = '¿Seguro?'; return}
  store.set('repos', repos().filter(x => x.t !== +q.dataset.hq)); celebra = null; pintarHucha(); if (!movil()) hojaHucha();
}
$('ficha').addEventListener('click', e => {
  const q = e.target.closest('[data-hq]'), y = e.target.closest('[data-ya]');
  quitaRepo(q);
  if (y) {const v = apuntaViaje(y.dataset.ya); if (!v) return; cerrarHoja(); if (!enRepos()) setVista('lista'); scrollTo(0, 0); store.set('viaje', {...v, t: Date.now() - 2e5}); celebra = null; pintarHucha()}
});

/* ---------- Lista / mapa ---------- */
function medir() {  // qué parte del buscador se esconde al bajar y dónde empieza el mapa
  document.documentElement.style.setProperty('--sube', $('filtros').offsetTop - 8 + 'px');
  if (movil() && document.body.dataset.vista === 'mapa') document.documentElement.style.setProperty('--top', $('ctrl').getBoundingClientRect().bottom + 'px');
  mapa.invalidateSize(); if (movil() && document.body.dataset.vista === 'mapa') midoHoja();
}
function encuadrar() {
  if (!enMapa()) return;
  const pts = orden.slice(0, 25).map(x => [x.e.lat, x.e.lon]); if (st.centro && modoAct() !== 'zona') pts.push([st.centro.lat, st.centro.lon]); if (dAct()) pts.push([st.destino.lat, st.destino.lon]);
  const b = modoAct() === 'zona' && st.zona ? st.zona : pts; if (b.length) mapa.fitBounds(L.latLngBounds(b), {paddingTopLeft: [34, 46], paddingBottomRight: [34, movil() ? 190 : 24], maxZoom: 15}); etiquetar();
}
let scrollLista = 0;
function setVista(v, encaja = true) {
  if (!movil()) return; const antes = document.body.dataset.vista || 'lista'; if (v === antes) return;
  if (antes === 'lista') scrollLista = scrollY;
  if (v === 'mapa') scrollTo(0, document.querySelector('header').offsetHeight);
  document.body.dataset.vista = v; $('aMapa').hidden = true; cenB = null; marcaVista(); medir(); const h = $('res');
  if (v === 'mapa') midoHoja(2); else {h.style.transform = h.style.transition = ''; h.classList.remove('entera')}
  if (!calma()) {const I = ['lista', 'mapa', 'repos'], de = I.indexOf(v) > I.indexOf(antes) ? 26 : -26, el = v === 'repos' ? $('repos') : v === 'lista' ? h : null; el?.animate([{opacity: .2, transform: `translateX(${de}px)`}, {opacity: 1, transform: 'none'}], {duration: 240, easing: 'cubic-bezier(.22,1,.3,1)'})}
  if (v === 'mapa') {if (encaja) encuadrar()} else if (v === 'repos') {pintarHucha(); scrollTo(0, 0)} else scrollTo(0, scrollLista);
}
// En el mapa, los resultados van en una hoja que se arrastra: asomada, a media altura o entera
const hojaR = {pos: 0, alto: 0, paradas: [0, 0, 0], n: 2};
const enHoja = () => movil() && document.body.dataset.vista === 'mapa';
function ponHoja(n, anima = true) {
  const h = $('res'); hojaR.n = n; hojaR.pos = hojaR.paradas[n]; h.classList.toggle('entera', n === 0);
  h.style.transition = anima && !calma() ? 'transform .38s cubic-bezier(.22,1,.3,1)' : 'none'; h.style.transform = `translateY(${hojaR.pos}px)`;
  if (n) h.scrollTop = 0; $('asa').setAttribute('aria-label', n ? 'Subir la lista' : 'Bajar la lista'); document.documentElement.style.setProperty('--asoma', Math.min(hojaR.alto - hojaR.paradas[n], hojaR.alto * .5) + 'px');
}
function midoHoja(n = hojaR.n) {
  if (!enHoja()) return; const H = $('res').clientHeight; if (!H) return;
  hojaR.alto = H; hojaR.paradas = [0, Math.round(H * .48), H - Math.min(168, H * .4)]; ponHoja(n, false);
}
{
  const h = $('res'); let d = null;
  h.addEventListener('touchstart', e => {if (!enHoja() || e.touches.length > 1 || e.target.closest('input')) return d = null; const t = e.touches[0]; d = {x: t.clientX, y: t.clientY, p: hojaR.pos, t: e.timeStamp, uy: t.clientY, ut: e.timeStamp, v: 0, on: false, asa: !!e.target.closest('#asa')}}, {passive: true});
  h.addEventListener('touchmove', e => {
    if (!d) return; const t = e.touches[0], dy = t.clientY - d.y, dx = t.clientX - d.x;
    if (!d.on) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      if (Math.abs(dx) > Math.abs(dy) || hojaR.n === 0 && !d.asa && (h.scrollTop > 0 || dy < 0)) return d = null;  // eso es deslizar la lista por dentro
      d.on = true; h.style.transition = 'none';
    }
    e.preventDefault(); const q = e.timeStamp - d.ut; if (q > 0) {d.v = .6 * (t.clientY - d.uy) / q + .4 * d.v; d.uy = t.clientY; d.ut = e.timeStamp}
    let y = d.p + dy; if (y < 0) y *= .2; const m = hojaR.paradas[2]; if (y > m) y = m + (y - m) * .25;
    hojaR.pos = y; h.style.transform = `translateY(${y}px)`;
  }, {passive: false});
  const fin = () => {
    if (!d?.on) return d = null; const y = hojaR.pos + d.v * 180, P = hojaR.paradas, n = P.reduce((b, p, k) => Math.abs(p - y) < Math.abs(P[b] - y) ? k : b, 0), antes = hojaR.n; d = null;
    ponHoja(n); if (n !== antes) vibra();
  };
  h.addEventListener('touchend', fin); h.addEventListener('touchcancel', fin);
  $('asa').onclick = () => {ponHoja(hojaR.n ? hojaR.n - 1 : 2); vibra()};
}
// Pasar de una sección a otra deslizando de lado (en el mapa no: ahí el dedo mueve el mapa)
{
  const orden3 = ['cerca', 'ruta', 'mapa', 'repos']; let d = null;
  document.addEventListener('touchstart', e => {
    const t = e.touches[0], v = document.body.dataset.vista === 'lista' || !document.body.dataset.vista ? st.sec : document.body.dataset.vista;
    d = movil() && e.touches.length === 1 && v !== 'mapa' && !document.body.dataset.hoja && !document.querySelector('.tuto') && t.clientX > 28 && t.clientX < innerWidth - 28 && !e.target.closest('.chips,input,select,.graf,.vista') ? {x: t.clientX, y: t.clientY, t: e.timeStamp, v} : null;
  }, {passive: true});
  document.addEventListener('touchend', e => {
    if (!d) return; const t = e.changedTouches[0], dx = t.clientX - d.x, dy = t.clientY - d.y, k = orden3.indexOf(d.v) + (dx < 0 ? 1 : -1);
    if (Math.abs(dx) > 70 && Math.abs(dx) > 2.2 * Math.abs(dy) && e.timeStamp - d.t < 600 && orden3[k]) {ir(orden3[k]); vibra()} d = null;
  }, {passive: true});
}
function marcaVista() {const q = document.body.dataset.vista, v = q === 'repos' || q === 'mapa' ? q : st.sec; $('vista').querySelectorAll('button').forEach(b => b.dataset.v === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'))}
function ir(v) {
  if (dib.on) acabarDibujo(false); cerrarHoja(); const en = document.body.dataset.vista || 'lista';
  if (v === 'repos') return en === 'repos' ? scrollTo({top: 0, behavior: calma() ? 'auto' : 'smooth'}) : setVista('repos');
  if (v === 'mapa') {
    if (en === 'mapa') return ponHoja(2); const sola = st.sec === 'ruta' && !st.destino;  // sin destino, el mapa enseña lo que hay cerca
    if (sola) {st.sec = 'cerca'; document.body.dataset.sec = 'cerca'} setVista('mapa'); if (sola) pintar(true); return;
  }
  const cambia = st.sec !== v; if (!cambia && en === 'lista') return scrollTo({top: 0, behavior: calma() ? 'auto' : 'smooth'});
  st.sec = v; document.body.dataset.sec = v; if (cambia) scrollLista = 0; setVista('lista'); marcaVista();
  if (cambia) {medir(); scrollTo(0, 0); if (en === 'lista' && !calma()) $('res').animate([{opacity: .2, transform: `translateX(${v === 'ruta' ? 26 : -26}px)`}, {opacity: 1, transform: 'none'}], {duration: 240, easing: 'cubic-bezier(.22,1,.3,1)'}); pintar(true)}
}
$('vista').addEventListener('click', e => {const v = e.target.closest('button')?.dataset.v; if (v) ir(v)});
// En el mapa, al moverte a otro sitio se ofrece buscar allí
let cenB = null; mapa.on('dragstart', () => {cenB ??= mapa.getCenter()});
mapa.on('dragend', () => {if (enHoja() && !dib.on && cenB && mapa.latLngToContainerPoint(cenB).distanceTo(mapa.getSize().divideBy(2)) > 90) $('aMapa').hidden = false});
$('aMapa').onclick = () => {
  const y = (hojaR.alto - hojaR.paradas[2]) / 2, c = mapa.containerPointToLatLng(mapa.getSize().divideBy(2).subtract([0, y])); $('aMapa').hidden = true; cenB = null; vibra();
  if (st.sec !== 'cerca') {st.sec = 'cerca'; document.body.dataset.sec = 'cerca'; medir()} if (st.modo === 'zona') {guarda('modo', 'tiempo'); valores()} fijarCentro(c.lat, c.lng, 'Zona del mapa');
};
for (const k of ['aut', 'autL']) {$(k).value = st[k] ?? ''; $(k).addEventListener('change', e => {const n = Math.round(Number(e.target.value)); guarda(k, n > 0 && n <= 2000 ? n : k === 'aut' ? null : 600); $(k).value = st[k] ?? ''; e.target.blur(); pintar()})}
new ResizeObserver(medir).observe($('ctrl'));
addEventListener('resize', () => {if (!movil()) {delete document.body.dataset.vista; $('aMapa').hidden = true; marcaVista(); $('res').style.transform = ''} medir()});
const abrirDe = e => {if (e.target.closest('a')) return; const el = e.target.closest('[data-id]'); if (el) hojaFicha(el.dataset.id)};
$('lista').addEventListener('click', e => {if (e.target.id === 'mas') {st.max += 30; const y = scrollY, z = $('res').scrollTop; pintar().then(() => {scrollTo(0, y); $('res').scrollTop = z}); return} abrirDe(e)});
$('favs').addEventListener('click', abrirDe); $('resumen').addEventListener('click', abrirDe);
$('vacio').addEventListener('click', e => {
  const d = e.target.closest('button')?.dataset; if (!d) return;
  if ('gps' in d) gps(); if ('mapa' in d) setVista('mapa'); if ('dibujar' in d) empezarDibujo(); if ('sindest' in d) {fijarDestino(null); if (movil()) ir('cerca')} if ('otra' in d) pintar(true); if ('ajustes' in d) abrirAjustes();
  if ('masLejos' in d) {const sube = (k, l) => guarda(k, l.find(v => v > st[k]) ?? st[k]), m = modoAct(); if (m === 'zona') return empezarDibujo(); m === 'ruta' ? sube('desvio', [2, 5, 10, 15]) : m === 'km' ? sube('radio', [2, 5, 10, 20, 40]) : sube('min', [5, 10, 15, 20, 30]); valores(); pintar(true)}
});

/* ---------- Ajustes ---------- */
function chips() {if (fIdx() < 0) st.fuel = FUELS[0][0]; $('chips').innerHTML = FUELS.map(([k, n]) => `<button data-k="${esc(k)}" aria-pressed="${k === st.fuel}">${esc(n)}</button>`).join('')}
$('chips').addEventListener('click', e => {const b = e.target.closest('button'); if (!b) return; guarda('fuel', b.dataset.k); document.querySelectorAll('#chips button').forEach(x => x.setAttribute('aria-pressed', x === b)); b.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'}); pintar()});
const abrirAjustes = () => {textos(); abrirHoja('ajustes', true)};
$('filtros').onclick = abrirAjustes;
function valores() {
  for (const k of ['min', 'radio', 'desvio', 'prio', 'orden', 'nav', 'cons', 'imp']) $(k).value = st[k];
  $('abiertas').checked = st.abiertas; $('restr').checked = st.restr;
}
for (const [k, clave] of [['min'], ['radio'], ['desvio'], ['prio'], ['orden', 'orden3'], ['nav'], ['cons'], ['imp']]) $(k).addEventListener('change', e => {const n = Number(e.target.value); guarda(k, Number.isFinite(n) && e.target.value !== '' ? n : e.target.value || st[k], clave || k); valores(); pintar(['min', 'radio', 'desvio'].includes(k))});
for (const k of ['abiertas', 'restr']) $(k).addEventListener('change', e => {guarda(k, e.target.checked); pintar()});
$('impG').addEventListener('click', e => {const v = e.target.closest('button')?.dataset.v; if (v) {guarda('imp', +v); valores(); pintar()}});
$('modos').addEventListener('click', e => {const m = e.target.closest('button')?.dataset.m; if (!m) return; guarda('modo', m); if (m === 'zona' && !st.zona) return empezarDibujo(); pintar(true)});
$('dib').onclick = empezarDibujo; $('sinDest').onclick = () => {fijarDestino(null); if (movil()) ir('cerca')};
$('sitiosL').addEventListener('click', e => {const d = e.target.closest('button')?.dataset; if (d?.pon) pedirSitio(d.pon); if (d?.borra) {if (st.destino?.label === NOMBRE[d.borra]) fijarDestino(null); guardarSitio(d.borra, null)}});
function pintarDescs() {
  $('descs').innerHTML = Object.entries(st.desc).map(([k, v]) => `<div class="aj"><span>${esc(MARCAS[k]?.[0] || k)}</span><span class="num">${String(v).replace('.', ',')} cént/l</span><button class="quitar" data-k="${esc(k)}" aria-label="Quitar descuento de ${esc(MARCAS[k]?.[0] || k)}">Quitar</button></div>`).join('');
  $('dMarca').innerHTML = '<option value="">Marca</option>' + Object.entries(MARCAS).filter(([k]) => !(k in st.desc)).sort((a, b) => a[1][0].localeCompare(b[1][0])).map(([k, m]) => `<option value="${k}">${m[0]}</option>`).join('');
}
$('dAdd').onclick = () => {const k = $('dMarca').value, v = Number($('dCent').value.replace(',', '.')); if (!k || !(v > 0 && v <= 60)) return toast('Elige la marca y escribe los céntimos que te descuenta por litro.'); guarda('desc', {...st.desc, [k]: v}); $('dCent').value = ''; pintarDescs(); pintar()};
$('descs').addEventListener('click', e => {const k = e.target.closest('button')?.dataset.k; if (!k) return; const d = {...st.desc}; delete d[k]; guarda('desc', d); pintarDescs(); pintar()});
$('recargar').onclick = async () => {
  const b = $('recargar'); b.disabled = true; b.classList.add('girando');
  try {if (!E.length) {await arrancar(); return} if (st.centro?.label === MIO) gps(true); await enDirecto(pidsVista, true); await pintar()} finally {b.disabled = false; b.classList.remove('girando')}
};

/* ---------- Tutorial de la primera vez ---------- */
const PASOS = [
  ['#cOrigen', 'Dónde estás', 'Pulsa «Cerca de mí», o escribe una calle, un sitio o un municipio.'],
  [() => movil() ? '#vista [data-v=ruta]' : '#cDestino', '¿Ya vas a algún sitio?', 'Dime a dónde y te busco gasolineras que te pillen de camino. Si es un viaje largo, calculo las paradas.'],
  ['#filtros', 'Ajustes', 'Cuánto vas a echar, hasta dónde buscar y tus descuentos.'],
  [() => movil() ? '#vista [data-v=mapa]' : '#mapa', 'Mapa', `Mira los precios sobre el mapa. ${movil() ? 'Sube la lista deslizando con el dedo.' : 'Toca una gasolinera para ver su precio de los últimos días.'}`],
  [() => movil() ? '#vista [data-v=repos]' : '#huchaR', 'Repostajes', 'Lo que te ahorras se convierte en litros gratis. Apunta el primero y empieza a llenar la garrafa.']];
function tutorial(n = 0) {
  document.querySelectorAll('.foco,.tuto').forEach(x => x.remove());
  if (n >= PASOS.length) return store.set('tuto2', 1);
  const [s, t, p] = PASOS[n], r = document.querySelector(typeof s === 'function' ? s() : s).getBoundingClientRect(), f = document.createElement('div'), c = document.createElement('div'), abajo = r.top < innerHeight / 2;
  f.className = 'foco'; Object.assign(f.style, {left: r.left - 3 + 'px', top: r.top - 3 + 'px', width: r.width + 6 + 'px', height: Math.min(r.height, innerHeight - r.top) + 6 + 'px'});
  c.className = 'tuto'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Tutorial'); c.style[abajo ? 'top' : 'bottom'] = (abajo ? r.bottom : innerHeight - r.top) + 14 + 'px'; if (r.height > innerHeight * .6) {c.style.top = '40%'}
  c.innerHTML = `<h2>${t}</h2><p>${p}</p><div><button class="quitar">Saltar</button><button class="btn rojo">${n === PASOS.length - 1 ? 'Empezar' : 'Siguiente'}</button></div>`;
  document.body.append(f, c); c.querySelector('.quitar').onclick = () => tutorial(99); c.querySelector('.btn').onclick = () => tutorial(n + 1); c.querySelector('.btn').focus({preventScroll: true});
}
$('verTuto').onclick = () => {cerrarHoja(); setVista('lista'); scrollTo(0, 0); setTimeout(() => tutorial(0), 200)};

/* ---------- Arranque y vuelta a la app ---------- */
async function arrancar() {
  valores(); pintarDescs(); pintarSitios();
  if (st.centro) {$('q').value = st.centro.label === MIO ? '' : st.centro.label; if (st.centro.label === MIO) $('q').placeholder = 'Última ubicación'}
  try {await cargarBase()} catch {$('fresco').textContent = ''; return vacio('Sin conexión', 'No he podido cargar las gasolineras. Comprueba tu conexión y pulsa el botón de recargar.')}
  medir(); pintarHucha(); pintar(true);
  if (!store.get('tuto2', 0)) setTimeout(() => {if (!document.body.dataset.hoja) {scrollTo(0, 0); tutorial(0)}}, 500);
  if (st.centro?.label === MIO) gps(true);
}
async function refrescar() {  // sin recargar la app: solo lo que haya caducado
  if (document.hidden || !E.length || dib.on) return; if (!$('hucha').querySelector('form:not([hidden])')) pintarHucha();
  if (st.centro?.label === MIO && Date.now() - tGps > 5 * 6e4) gps(true)
  const tk = turno; if (await enDirecto(pidsVista) && tk === turno) pintar();
}
document.addEventListener('visibilitychange', refrescar); setInterval(refrescar, 5 * 6e4);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
history.scrollRestoration = 'manual'; if (history.state?.hoja) history.replaceState(null, '');
arrancar();
}
