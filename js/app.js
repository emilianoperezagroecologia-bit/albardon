'use strict';
/* App El Albardón — módulo 1: mapa del rodeo y cambio de parcela.
   Datos: Hoja de Google "Albardon_Produccion" a través de Apps Script (apps-script/Code.gs).
   Sin señal: todo se guarda en el celular y se envía al sincronizar. */

// ---------- Utilidades ----------
const $ = sel => document.querySelector(sel);
const LS = { snap: 'alb.snap', pend: 'alb.pend', conf: 'alb.conf', user: 'alb.user', sync: 'alb.sync' };

function leerLS(k, def) {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
}
function guardarLS(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('No se pudo guardar', k, e); }
}
// AppSheet guarda Sí/No como TRUE, Y, SI, 1…
function si(v) { return v === true || v === 1 || /^(true|y|yes|si|sí|1)$/i.test(String(v ?? '').trim()); }
function vacio(v) { return v === null || v === undefined || String(v).trim() === ''; }
function hoyISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function aUTC(iso) { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); }
function dias(desde, hasta) { return Math.round((aUTC(hasta) - aUTC(desde)) / 86400000); }
function sumarDias(iso, n) { return new Date(aUTC(iso) + n * 86400000).toISOString().slice(0, 10); }
function fmt(iso) { if (!iso) return '—'; const [, m, d] = iso.split('-'); return `${d}/${m}`; }
function fmtLargo(iso) { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }
function plural(n, uno, varios) { return `${n} ${n === 1 ? uno : varios}`; }
function nuevoId() {
  const a = new Uint8Array(4); crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------- Estado ----------
// Si se pasa de modo prueba a planilla real (o al revés), lo guardado no sirve: se descarta
(function separarModos() {
  const modo = CONFIG.API_URL ? 'real:' + CONFIG.API_URL : 'prueba';
  if (leerLS('alb.modo', null) !== modo) {
    Object.values(LS).forEach(k => { try { localStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ } });
    guardarLS('alb.modo', modo);
  }
})();
const S = {
  snap: leerLS(LS.snap, null),   // copia local de la planilla
  pend: leerLS(LS.pend, []),     // cambios cargados que faltan enviar
  conf: leerLS(LS.conf, []),     // cambios rechazados por conflicto
  user: leerLS(LS.user, null),   // { codigo, ID, Nombre }
  ultimaSync: leerLS(LS.sync, null),
  demo: !CONFIG.API_URL,
  sincronizando: false,
  errorSync: false,
};
function persistir() {
  guardarLS(LS.snap, S.snap); guardarLS(LS.pend, S.pend); guardarLS(LS.conf, S.conf);
  guardarLS(LS.user, S.user); guardarLS(LS.sync, S.ultimaSync);
}

// ---------- Modelo: lo que AppSheet calculaba con columnas virtuales ----------
const MOTIVOS = ['Bebida rota', 'Falta de pasto', 'Anegamiento', 'Alambrado eléctrico', 'Sanidad del rodeo'];

function modelo(snap) {
  const T = snap.tablas;
  const unidades = new Map(T.Unidades_Manejo.map(u => [u.ID, u]));
  const porNombre = new Map(T.Unidades_Manejo.map(u => [u.Nombre, u]));
  const rodeo = T.Rodeos.find(r => si(r.Activo)) || T.Rodeos[0];

  const eventos = T.Pastoreo_Eventos
    .filter(e => e.Rodeo === rodeo.ID && !vacio(e.Fecha_entrada))
    .sort((a, b) => a.Fecha_entrada.localeCompare(b.Fecha_entrada));
  const abiertos = eventos.filter(e => vacio(e.Fecha_salida));
  const actual = abiertos[abiertos.length - 1] || null;

  // Potreros madre (ya subdivididos, como el 5 y el 6): no se muestran ni se eligen
  const madres = new Set(T.Unidades_Manejo.map(u => u.Lote_padre).filter(p => !vacio(p)));
  // Usos de cada unidad y, de ahí, su estado:
  // lo que en AppSheet son Estado_pastoreo y Ultima_salida
  const usos = new Map(), estado = new Map();
  const validos = T.Pastoreo_Eventos.filter(e => !vacio(e.Fecha_entrada))
    .sort((a, b) => a.Fecha_entrada.localeCompare(b.Fecha_entrada));
  for (const u of T.Unidades_Manejo) {
    const lista = validos.filter(e => e.Unidad_Manejo === u.ID);
    if (!lista.length) continue;
    usos.set(u.ID, lista);
    const s = { ocupado: false, ultimaSalida: '', entrada: '' };
    for (const e of lista) {
      if (vacio(e.Fecha_salida)) { s.ocupado = true; s.entrada = e.Fecha_entrada; }
      else if (e.Fecha_salida > s.ultimaSalida) s.ultimaSalida = e.Fecha_salida;
    }
    estado.set(u.ID, s);
  }

  // Plan que se reproyecta solo desde la última salida real (doc. sección 5)
  const plan = T.Pastoreo_Plan.find(p => p.Rodeo === rodeo.ID && /curso/i.test(p.Estado)) || null;
  let pasos = [], arranque = null;
  const proy = new Map();
  if (plan) {
    pasos = T.Pastoreo_Plan_Detalle.filter(d => d.Plan === plan.ID)
      .sort((a, b) => Number(a.Orden) - Number(b.Orden));
    const salidas = eventos.filter(e => !vacio(e.Fecha_salida)).map(e => e.Fecha_salida);
    arranque = salidas.length ? salidas.reduce((a, b) => (a > b ? a : b)) : plan.Fecha_inicio;
    let acum = 0;
    for (const p of pasos) {
      if (si(p.Ejecutado)) continue;
      const d = Number(p.Dias_ocupacion_prev) || 0;
      acum += d;
      proy.set(p.ID, { entrada: sumarDias(arranque, acum - d), salida: sumarDias(arranque, acum) });
    }
  }
  const pendientes = pasos.filter(p => !si(p.Ejecutado));

  // Paso del plan que se cierra al salir del potrero actual: solo si es el que tocaba
  const pasoActual = actual && pendientes[0] && pendientes[0].Unidad_Manejo === actual.Unidad_Manejo ? pendientes[0] : null;
  const pasoSiguiente = pasoActual ? pendientes[1] || null : pendientes[0] || null;

  return { unidades, porNombre, rodeo, eventos, abiertos, actual, estado, usos, madres, plan, pasos, pendientes, proy, arranque, pasoActual, pasoSiguiente };
}

function nombreUnidad(M, id) { const u = M.unidades.get(id); return u ? u.Nombre : id; }

// ---------- Aplicar un cambio de parcela sobre la copia local ----------
function aplicarLocal(snap, op) {
  if (op.tipo === 'editar_plan') { aplicarPlan(snap, op); return; }
  const T = snap.tablas;
  if (T.Pastoreo_Eventos.some(e => e.ID === op.nuevo_evento.ID)) return; // ya aplicado
  if (op.cerrar_evento) {
    const ev = T.Pastoreo_Eventos.find(e => e.ID === op.cerrar_evento);
    if (ev) ev.Fecha_salida = op.fecha;
  }
  if (op.paso_plan) {
    const p = T.Pastoreo_Plan_Detalle.find(d => d.ID === op.paso_plan);
    if (p) {
      p.Ejecutado = true;
      if (vacio(p.Fecha_entrada_prev) && op.entrada_cerrado) p.Fecha_entrada_prev = op.entrada_cerrado;
      if (vacio(p.Fecha_salida_prev)) p.Fecha_salida_prev = op.fecha;
    }
  }
  T.Pastoreo_Eventos.push(Object.assign({ Fecha_salida: '', Registrado_por: op.persona }, op.nuevo_evento));
}

// ---------- Mapa ----------
let mapa, capaLotes, capaEnsayo, marcaYo, circuloYo, vigilancia = null, primerFix = true;
const COLOR_ENSAYO = { T1: '#4c8dbf', T2: '#7fb069', TE: '#e8b04b', CAB: '#3c3c3c' };

function iniciarMapa() {
  mapa = L.map('mapa', { zoomControl: false, attributionControl: true });
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 20, maxNativeZoom: 18, crossOrigin: true,
    attribution: 'Imagen © Esri, Maxar, Earthstar Geographics',
  }).addTo(mapa);
  capaLotes = L.layerGroup().addTo(mapa);
  capaEnsayo = L.layerGroup();
  for (const s of CAPAS.ensayo) {
    L.polygon(s.coords, {
      color: COLOR_ENSAYO[s.tipo], weight: 1, fillColor: COLOR_ENSAYO[s.tipo], fillOpacity: s.tipo === 'CAB' ? 0.45 : 0.6,
    }).bindPopup(`<b>${esc(s.nombre)}</b><br>Ensayo 7.1 avena-vicia`).addTo(capaEnsayo);
  }
  capaEnsayo.addTo(mapa);
  L.control.layers(null, { 'Ensayo 7.1': capaEnsayo }, { position: 'topright' }).addTo(mapa);

  const BotonUbicacion = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const b = L.DomUtil.create('button', 'boton-mapa');
      b.type = 'button'; b.id = 'btn-ubicacion'; b.title = 'Mi ubicación'; b.textContent = '◎';
      L.DomEvent.disableClickPropagation(b);
      L.DomEvent.on(b, 'click', activarUbicacion);
      return b;
    },
  });
  new BotonUbicacion().addTo(mapa);

  // Encuadre: los lotes de la rotación (el casco queda lejos)
  const rot = CAPAS.lotes.filter(l => /^Lote/.test(l.nombre)).flatMap(l => l.coords);
  mapa.fitBounds(L.latLngBounds(rot), { paddingTopLeft: [10, 70], paddingBottomRight: [10, 230] });
}

function dibujarLotes(M) {
  capaLotes.clearLayers();
  const hoy = hoyISO();
  for (const l of CAPAS.lotes) {
    const u = M.porNombre.get(l.nombre);
    if (!u) { // "Lote 7 (contiene 7.1 y 7.2)": solo contorno
      L.polygon(l.coords, { color: '#ffffff', weight: 1, opacity: 0.6, fill: false, interactive: false }).addTo(capaLotes);
      continue;
    }
    const est = M.estado.get(u.ID);
    const ocupado = est && est.ocupado;
    const esProximo = M.pasoSiguiente && M.pasoSiguiente.Unidad_Manejo === u.ID;
    const enRotacion = si(u.En_rotacion) && si(u.Activo);
    let estilo;
    if (ocupado) estilo = { color: '#ff5252', weight: 3, fillColor: '#e53935', fillOpacity: 0.45 };
    else if (esProximo) estilo = { color: '#4fc3f7', weight: 3, dashArray: '8 6', fillColor: '#4fc3f7', fillOpacity: 0.12 };
    else if (enRotacion) estilo = { color: '#fdd835', weight: 2, fillColor: '#fdd835', fillOpacity: 0.06 };
    else estilo = { color: '#e0e0e0', weight: 1.5, fillColor: '#e0e0e0', fillOpacity: 0.05 };

    const pol = L.polygon(l.coords, estilo).bindPopup(() => globoPotrero(M, u), {
      autoPanPaddingTopLeft: [10, 70], autoPanPaddingBottomRight: [10, 250],
    }).addTo(capaLotes);
    if (/^Lote/.test(u.Nombre)) {
      pol.bindTooltip(u.Nombre.replace(/^Lote /, ''), { permanent: true, direction: 'center', className: 'etiqueta-lote' });
    }
  }
  if (mapa.hasLayer(capaEnsayo)) capaEnsayo.eachLayer(c => c.bringToFront());
}

// Punto dentro de polígono (coords en [lat, lng])
function dentro(pt, coords) {
  let adentro = false;
  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    const [yi, xi] = coords[i], [yj, xj] = coords[j];
    if ((yi > pt[0]) !== (yj > pt[0]) && pt[1] < ((xj - xi) * (pt[0] - yi)) / (yj - yi) + xi) adentro = !adentro;
  }
  return adentro;
}
function dondeEstoy(lat, lng) {
  const pt = [lat, lng];
  const sector = CAPAS.ensayo.find(s => dentro(pt, s.coords));
  const lote = CAPAS.lotes.find(l => !/contiene/.test(l.nombre) && dentro(pt, l.coords))
    || (CAPAS.lotes.find(l => /contiene/.test(l.nombre) && dentro(pt, l.coords)) ? { nombre: 'Lote 7.3' } : null);
  if (sector) return `${lote ? lote.nombre + ' · ' : ''}${sector.nombre}`;
  return lote ? lote.nombre : 'Fuera de los lotes';
}

function activarUbicacion() {
  if (!navigator.geolocation) { toast('Este dispositivo no informa la ubicación'); return; }
  if (vigilancia !== null) { // ya activa: centrar
    if (marcaYo) mapa.setView(marcaYo.getLatLng(), Math.max(mapa.getZoom(), 17));
    return;
  }
  $('#btn-ubicacion').classList.add('activo');
  toast('Buscando tu ubicación…', 2500);
  vigilancia = navigator.geolocation.watchPosition(pos => {
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    if (!marcaYo) {
      circuloYo = L.circle([lat, lng], { radius: accuracy, color: '#1565c0', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(mapa);
      marcaYo = L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1e88e5', fillOpacity: 1 }).addTo(mapa);
    } else {
      marcaYo.setLatLng([lat, lng]); circuloYo.setLatLng([lat, lng]).setRadius(accuracy);
    }
    if (primerFix) { primerFix = false; mapa.setView([lat, lng], Math.max(mapa.getZoom(), 17)); }
    const d = $('#donde');
    d.textContent = `Estás en: ${dondeEstoy(lat, lng)} · ±${Math.round(accuracy)} m`;
    d.hidden = false;
  }, err => {
    toast(err.code === 1 ? 'Falta el permiso de ubicación para esta app' : 'No se pudo obtener la ubicación');
    navigator.geolocation.clearWatch(vigilancia); vigilancia = null; primerFix = true;
    $('#btn-ubicacion').classList.remove('activo');
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}

// ---------- Tarjeta del rodeo ----------
function dibujarTarjeta(M) {
  const t = $('#tarjeta');
  const hoy = hoyISO();
  let h = '';
  const cab = M.actual && !vacio(M.actual.Cabezas) ? M.actual.Cabezas : M.rodeo.Cabezas_actual;
  h += `<h1>${esc(M.rodeo.Nombre)} · ${esc(cab)} cabezas</h1>`;
  if (M.actual) {
    const n = dias(M.actual.Fecha_entrada, hoy);
    h += `<p class="lote">En <b>${esc(nombreUnidad(M, M.actual.Unidad_Manejo))}</b> desde el ${fmt(M.actual.Fecha_entrada)}</p>`;
    h += `<p class="linea">Llevan <b>${plural(n, 'día', 'días')}</b>`;
    if (M.pasoActual) {
      const p = M.proy.get(M.pasoActual.ID);
      h += ` · salida prevista <b>${fmt(p.salida)}</b> (paso ${M.pasoActual.Orden} del plan)`;
    } else if (M.pendientes.length) h += ' · <b>fuera del plan</b>';
    h += '</p>';
  } else {
    h += '<p class="lote">Sin pastoreo abierto</p>';
  }
  if (M.pasoSiguiente) {
    const p = M.proy.get(M.pasoSiguiente.ID);
    h += `<p class="linea">Próximo según el plan: <b>${esc(nombreUnidad(M, M.pasoSiguiente.Unidad_Manejo))}</b> · ${plural(Number(M.pasoSiguiente.Dias_ocupacion_prev) || 0, 'día', 'días')}${p ? ' · entrada ' + fmt(p.entrada) : ''}</p>`;
  }
  if (M.abiertos.length > 1) {
    h += `<div class="aviso grave">Hay ${M.abiertos.length} pastoreos abiertos a la vez (${M.abiertos.map(e => esc(nombreUnidad(M, e.Unidad_Manejo))).join(', ')}). Falta cargar la salida de alguno.</div>`;
  }
  for (const c of S.conf) {
    const que = c.op.tipo === 'editar_plan' ? '<b>No se guardó la edición del plan</b>'
      : `<b>No se guardó un cambio de parcela</b> (${esc(nombreUnidad(M, c.op.nuevo_evento.Unidad_Manejo))}, ${fmt(c.op.fecha)})`;
    h += `<div class="aviso grave">${que}: ${esc(c.mensaje)}<br><button class="boton" type="button" data-descartar="${esc(c.op.op_id)}">Entendido</button></div>`;
  }
  if (S.demo) h += '<div class="aviso">Modo prueba: los cambios quedan solo en este dispositivo.</div>';
  h += '<div class="fila-botones"><button id="btn-tarjeta-estados" class="boton" type="button">Potreros</button><button id="btn-tarjeta-plan" class="boton" type="button">Plan</button><button id="btn-cambio" class="boton principal" type="button">Cambio de parcela</button></div>';
  t.innerHTML = h;
  $('#btn-cambio').onclick = () => abrirCambio();
  $('#btn-tarjeta-estados').onclick = abrirEstados;
  $('#btn-tarjeta-plan').onclick = abrirPlan;
  t.querySelectorAll('[data-descartar]').forEach(b => {
    b.onclick = () => { S.conf = S.conf.filter(c => c.op.op_id !== b.dataset.descartar); persistir(); render(); };
  });
}

// ---------- Botón "atrás" del celular ----------
// Cada vista abierta es un paso del historial: "atrás" cierra la última y recién desde el mapa sale de la app.
const vistas = []; // para cada vista abierta, la función que la deshace
let volviendo = false, globoAbierto = false;

/** Se llama al abrir una vista, siempre desde un toque: Android ignora los pasos agregados sin un toque. */
function abrirVista(deshacer) {
  const menu = vistas.indexOf(ocultarMenu);
  if (menu >= 0) { ocultarMenu(); vistas[menu] = deshacer; return; } // la vista ocupa el lugar del menú
  vistas.push(deshacer);
  history.pushState({ vistas: vistas.length }, '');
}
/** Cierra vistas hasta dejar `nivel` abiertas y acomoda el historial. */
function volverA(nivel) {
  const n = vistas.length - nivel;
  if (n <= 0) return;
  while (vistas.length > nivel) vistas.pop()();
  volviendo = true;
  history.go(-n);
}
/** Cierra una vista y todo lo que se haya abierto encima. */
function cerrarVista(deshacer) { const i = vistas.indexOf(deshacer); if (i >= 0) volverA(i); }

function ocultarMenu() { $('#menu').hidden = true; }
function cerrarMenu() { cerrarVista(ocultarMenu); }
function cerrarGlobo() { mapa.closePopup(); }
/** El globo del mapa también se cierra solo (al tocar afuera o al redibujar): saca su paso del historial. */
function soltarGlobo() {
  if (!volviendo && !globoAbierto && vistas[vistas.length - 1] === cerrarGlobo) cerrarVista(cerrarGlobo);
}
function iniciarAtras() {
  if (history.state && history.state.vistas) history.go(-history.state.vistas); // pasos de antes de recargar
  window.addEventListener('popstate', e => {
    volviendo = false;
    const nivel = (e.state && e.state.vistas) || 0;
    while (vistas.length > nivel) vistas.pop()();
    soltarGlobo();
  });
  mapa.on('popupopen', () => { globoAbierto = true; if (!vistas.includes(cerrarGlobo)) abrirVista(cerrarGlobo); });
  mapa.on('popupclose', () => { globoAbierto = false; setTimeout(soltarGlobo, 0); });
}

// ---------- Potreros: estado y usos ----------
/** "13/10 al 19/10/2025"; si cambia el año, las dos fechas completas; abierto: "desde el 21/12/2026". */
function rango(e) {
  if (vacio(e.Fecha_salida)) return `desde el ${fmtLargo(e.Fecha_entrada)}`;
  const mismoAnio = e.Fecha_entrada.slice(0, 4) === e.Fecha_salida.slice(0, 4);
  return `${mismoAnio ? fmt(e.Fecha_entrada) : fmtLargo(e.Fecha_entrada)} al ${fmtLargo(e.Fecha_salida)}`;
}

/** Usos de un potrero, del más nuevo al más viejo. En los subdivididos cuentan desde la subdivisión. */
function usosDe(M, unidad) {
  const lista = M.usos.get(unidad.ID) || [];
  const hoy = hoyISO();
  return lista.map(e => {
    const previas = lista.filter(o => o !== e && !vacio(o.Fecha_salida) && o.Fecha_entrada < e.Fecha_entrada)
      .map(o => o.Fecha_salida).filter(f => f <= e.Fecha_entrada).sort();
    return {
      e, abierto: vacio(e.Fecha_salida),
      dias: dias(e.Fecha_entrada, vacio(e.Fecha_salida) ? hoy : e.Fecha_salida),
      descansoPrevio: previas.length ? dias(previas[previas.length - 1], e.Fecha_entrada) : null,
    };
  }).reverse();
}

function proximaEntrada(M, id) {
  const paso = M.pendientes.find(p => p.Unidad_Manejo === id && p !== M.pasoActual);
  const p = paso && M.proy.get(paso.ID);
  return p ? { orden: paso.Orden, fecha: p.entrada } : null;
}

/** Línea de estado que comparten el mapa y la ficha. */
function textoEstado(M, u) {
  const est = M.estado.get(u.ID), hoy = hoyISO();
  let h = '';
  if (est && est.ocupado) h = `Con vacas desde el ${fmt(est.entrada)} (${plural(dias(est.entrada, hoy), 'día', 'días')})`;
  else if (est && est.ultimaSalida) h = `En descanso: <b>${plural(dias(est.ultimaSalida, hoy), 'día', 'días')}</b> (salida ${fmt(est.ultimaSalida)})`;
  else if (si(u.En_rotacion) && si(u.Activo)) h = 'Sin pastoreos registrados';
  const prox = proximaEntrada(M, u.ID);
  if (prox) {
    h += `${h ? '<br>' : ''}Próximo en el plan: paso ${prox.orden}, entrada ${fmt(prox.fecha)}`;
    if (est && !est.ocupado && est.ultimaSalida) h += `, con ${plural(dias(est.ultimaSalida, prox.fecha), 'día', 'días')} de descanso`;
  }
  return h;
}

/** Contenido del globo del mapa: estado, últimos tres usos y botón para verlos todos. */
function globoPotrero(M, u) {
  const usos = usosDe(M, u);
  const div = document.createElement('div');
  let h = `<b>${esc(u.Nombre)}</b>`;
  if (!vacio(u.Superficie_ha)) h += ` · ${numero(Number(u.Superficie_ha), 2)} ha`;
  const estado = textoEstado(M, u);
  if (estado) h += `<br>${estado}`;
  if (usos.length) {
    h += '<div class="globo-usos"><b>Últimos usos</b>' + usos.slice(0, 3).map(x =>
      `<div>${rango(x.e)} · ${plural(x.dias, 'día', 'días')}</div>`).join('')
      + '</div><button type="button" class="boton ancho">Ver todos los usos</button>';
  }
  div.innerHTML = h;
  const b = div.querySelector('button');
  if (b) b.onclick = () => abrirPotrero(u.ID, null);
  return div;
}

function abrirEstados() {
  if (!S.snap) { cerrarMenu(); toast('Todavía no hay datos. Tocá Sincronizar con señal.'); return; }
  pintarEstados();
  $('#panel-potreros').hidden = false;
  $('#pot-cuerpo').scrollTop = 0;
  abrirVista(ocultarPotreros);
}
function ocultarPotreros() { $('#panel-potreros').hidden = true; }
function cerrarPotreros() { cerrarVista(ocultarPotreros); }

function pintarEstados() {
  const M = modelo(S.snap), hoy = hoyISO();
  const filas = [...M.unidades.values()].filter(u => si(u.En_rotacion) && si(u.Activo) && !M.madres.has(u.ID)).map(u => {
    const est = M.estado.get(u.ID) || {};
    return { u, est, descanso: !est.ocupado && est.ultimaSalida ? dias(est.ultimaSalida, hoy) : null, prox: proximaEntrada(M, u.ID) };
  });
  const porNombre = (a, b) => a.u.Nombre.localeCompare(b.u.Nombre, 'es', { numeric: true });
  const ocupados = filas.filter(f => f.est.ocupado).sort(porNombre);
  const descansando = filas.filter(f => f.descanso !== null).sort((a, b) => b.descanso - a.descanso || porNombre(a, b));
  const sinUsos = filas.filter(f => !f.est.ocupado && f.descanso === null).sort(porNombre);

  const fila = (f, detalle, valor, clase = '') => `<button type="button" class="pot-fila ${clase}" data-id="${esc(f.u.ID)}">
    <span><b>${esc(f.u.Nombre)}</b><small>${[`${numero(Number(f.u.Superficie_ha) || 0, 2)} ha`, ...detalle].join(' · ')}</small></span>
    <span class="pot-valor">${valor}</span></button>`;
  const vuelve = f => (f.prox ? [`entra ${fmt(f.prox.fecha)}`] : []);
  let h = '<h2 id="pot-titulo">Estado de los potreros</h2><p class="nota">Tocá un potrero para ver sus usos.</p>';
  if (ocupados.length) h += '<h3>Con vacas</h3>' + ocupados.map(f => fila(f, [`desde el ${fmt(f.est.entrada)}`], plural(dias(f.est.entrada, hoy), 'día', 'días'), 'ocupado')).join('');
  if (descansando.length) h += '<h3>En descanso</h3>' + descansando.map(f => fila(f, [`salida ${fmt(f.est.ultimaSalida)}`, ...vuelve(f)], plural(f.descanso, 'día', 'días'))).join('');
  if (sinUsos.length) h += '<h3>Sin pastoreos registrados</h3>' + sinUsos.map(f => fila(f, vuelve(f), '—')).join('');
  h += '<button id="pot-cerrar" class="boton ancho" type="button">Cerrar</button>';
  const c = $('#pot-cuerpo');
  c.innerHTML = h;
  c.querySelectorAll('[data-id]').forEach(b => { b.onclick = () => abrirPotrero(b.dataset.id, pintarEstados); });
  $('#pot-cerrar').onclick = cerrarPotreros;
}

/** Ficha con todos los usos. `volver` repinta la lista de la que se vino (estados o plan); null si se vino del mapa. */
function abrirPotrero(id, volver) {
  const M = modelo(S.snap), u = M.unidades.get(id), usos = usosDe(M, u);
  let h = `<h2 id="pot-titulo">${esc(u.Nombre)}${vacio(u.Superficie_ha) ? '' : ` · ${numero(Number(u.Superficie_ha), 2)} ha`}</h2><div class="caja">${textoEstado(M, u) || 'Sin datos de pastoreo'}</div>`;

  const desde = sumarDias(hoyISO(), -365);
  const anio = usos.filter(x => x.e.Fecha_entrada >= desde);
  if (anio.length) {
    const desc = anio.map(x => x.descansoPrevio).filter(d => d !== null);
    h += `<p class="nota">Últimos 12 meses: <b>${plural(anio.length, 'uso', 'usos')}</b> · <b>${plural(anio.reduce((t, x) => t + x.dias, 0), 'día', 'días')}</b> con vacas${desc.length ? ` · descanso promedio <b>${plural(Math.round(desc.reduce((a, b) => a + b, 0) / desc.length), 'día', 'días')}</b>` : ''}</p>`;
  }
  h += `<h3>Usos (${usos.length})</h3>`;
  h += usos.map(({ e, abierto, dias: n, descansoPrevio }) => {
    const datos = [];
    if (!vacio(e.Cabezas)) datos.push(`${numero(Number(e.Cabezas))} cabezas`);
    if (descansoPrevio !== null) datos.push(`venía de ${plural(descansoPrevio, 'día', 'días')} de descanso`);
    if (!vacio(e.Forraje_entrada_kgMS_ha)) datos.push(`forraje a la entrada ${numero(Number(e.Forraje_entrada_kgMS_ha))} kg MS/ha`);
    if (!vacio(e.Remanente_kgMS_ha)) datos.push(`remanente ${numero(Number(e.Remanente_kgMS_ha))} kg MS/ha`);
    if (!vacio(e.Altura_entrada_cm)) datos.push(`altura a la entrada ${numero(Number(e.Altura_entrada_cm), 1)} cm`);
    if (!vacio(e.Altura_salida_cm)) datos.push(`altura a la salida ${numero(Number(e.Altura_salida_cm), 1)} cm`);
    if (!vacio(e.Agua_disponible) && !si(e.Agua_disponible)) datos.push('sin agua');
    const desvio = !vacio(e.Desvio_plan) && !/^seg/i.test(e.Desvio_plan)
      ? `<p class="nota desvio">${esc(e.Desvio_plan)}${vacio(e.Motivo_desvio) ? '' : ': ' + esc(e.Motivo_desvio)}</p>` : '';
    return `<div class="uso${abierto ? ' abierto' : ''}"><div class="uso-cabeza"><b>${rango(e)}</b><b>${plural(n, 'día', 'días')}</b></div>
      ${datos.length ? `<p class="nota">${esc(datos.join(' · '))}</p>` : ''}${desvio}
      ${vacio(e.Observaciones) ? '' : `<p class="nota obs">${esc(e.Observaciones)}</p>`}</div>`;
  }).join('') || '<p class="nota">Todavía no hay pastoreos registrados en este potrero.</p>';
  h += `<div class="fila-botones">${volver ? '<button id="pot-volver" class="boton" type="button">Volver</button>' : ''}<button id="pot-cerrar" class="boton principal" type="button">Cerrar</button></div>`;
  const c = $('#pot-cuerpo'), antes = c.scrollTop;
  c.innerHTML = h;
  $('#panel-potreros').hidden = false;
  c.scrollTop = 0;
  if (volver) $('#pot-volver').onclick = () => volverA(vistas.length - 1);
  abrirVista(volver ? () => { volver(); c.scrollTop = antes; } : ocultarPotreros);
  $('#pot-cerrar').onclick = cerrarPotreros;
}

// ---------- Plan de pastoreo ----------
function abrirPlan() {
  if (!S.snap) { cerrarMenu(); toast('Todavía no hay datos. Tocá Sincronizar con señal.'); return; }
  pintarPlan();
  $('#panel-potreros').hidden = false;
  $('#pot-cuerpo').scrollTop = 0;
  abrirVista(ocultarPotreros);
}

/** Pasos que faltan, con el descanso que va a tener cada potrero al entrar (si se repite, cuenta desde su paso anterior). */
function pasosConDescanso(M) {
  const salida = new Map([...M.estado].map(([id, s]) => [id, s.ultimaSalida]));
  return M.pendientes.filter(p => p !== M.pasoActual).map(p => {
    const f = M.proy.get(p.ID), previa = salida.get(p.Unidad_Manejo);
    salida.set(p.Unidad_Manejo, f.salida);
    return { p, ...f, descanso: previa ? dias(previa, f.entrada) : null };
  });
}

/** Recuadro de arriba, igual en el plan y en el editor. */
function resumenPlan(M, siguen) {
  if (!M.pendientes.length) return '';
  const fin = M.proy.get(M.pendientes[M.pendientes.length - 1].ID).salida;
  const menor = siguen.filter(x => x.descanso !== null).reduce((a, b) => (!a || b.descanso < a.descanso ? b : a), null);
  return `<div class="caja">${siguen.length === 1 ? 'Falta' : 'Faltan'} <b>${plural(siguen.length, 'cambio', 'cambios')}</b> · termina el <b>${fmt(fin)}</b>${menor ? `<br>El que entra con menos descanso: <b>${esc(nombreUnidad(M, menor.p.Unidad_Manejo))}</b>, ${plural(menor.descanso, 'día', 'días')}` : ''}</div>`;
}

function pintarPlan() {
  const M = modelo(S.snap), hoy = hoyISO();
  const duracion = p => plural(Number(p.Dias_ocupacion_prev) || 0, 'día', 'días');
  const fila = (id, orden, detalle, valor, nota, clase = '') => `<button type="button" class="pot-fila ${clase}" data-id="${esc(id)}">
    <span><b>${esc(nombreUnidad(M, id))}</b><small>${orden ? `paso ${esc(orden)} · ` : ''}${detalle}</small>${vacio(nota) ? '' : `<small class="obs">${esc(nota)}</small>`}</span>
    <span class="pot-valor">${valor}</span></button>`;
  const desc = n => (n === null ? '—' : `${plural(n, 'día', 'días')}<small>de descanso</small>`);
  const siguen = pasosConDescanso(M);
  if (EP && (!M.plan || !borradorVigente() || !hayCambiosPlan())) EP = null;
  let h = '<h2 id="pot-titulo" data-vista="plan">Plan de pastoreo</h2>';
  if (EP) h += '<div class="aviso">Dejaste una edición del plan sin guardar.<br><button id="plan-descartar" class="boton" type="button">Descartar</button></div>';
  if (!M.plan) h += '<p class="nota">No hay ningún plan en curso en la planilla.</p>';
  else if (!M.pendientes.length) h += '<p class="nota">El plan está terminado: no quedan pasos por hacer.</p>';
  else {
    h += resumenPlan(M, siguen);
    h += '<p class="nota">Las fechas se corren solas cuando se carga cada cambio de parcela.</p>';
  }
  if (M.plan && M.actual) {
    const id = M.actual.Unidad_Manejo, desde = `desde el ${fmt(M.actual.Fecha_entrada)}`;
    const uso = usosDe(M, M.unidades.get(id)).find(x => x.e === M.actual);
    h += '<h3>Ahora</h3>';
    if (M.pasoActual) {
      const sale = M.proy.get(M.pasoActual.ID).salida;
      h += fila(id, M.pasoActual.Orden, `${desde} · sale el ${fmt(sale)}`, desc(uso ? uso.descansoPrevio : null), M.pasoActual.Notas, 'ocupado');
      if (hoy > sale) h += `<div class="aviso">Tenían que salir el ${fmt(sale)}. Las fechas que siguen se van a correr cuando cargues el cambio.</div>`;
    } else h += fila(id, '', `${desde}${M.pendientes.length ? ' · fuera del plan' : ''}`, desc(uso ? uso.descansoPrevio : null), '', 'ocupado');
  }
  if (siguen.length) {
    h += '<h3>Lo que sigue</h3>' + siguen.map(x =>
      fila(x.p.Unidad_Manejo, x.p.Orden, `${fmt(x.entrada)} al ${fmt(x.salida)} · ${duracion(x.p)}`, desc(x.descanso), x.p.Notas)).join('');
  }
  const hechos = M.pasos.filter(p => si(p.Ejecutado));
  if (hechos.length) {
    h += `<details class="plan-hechos"><summary>Pasos hechos (${hechos.length})</summary>${hechos.map(p =>
      `<div class="uso"><div class="uso-cabeza"><span>${esc(p.Orden)}. ${esc(nombreUnidad(M, p.Unidad_Manejo))}</span><span>${duracion(p)} previstos</span></div></div>`).join('')}</details>`;
  }
  const edita = M.plan && puedeEditarPlan();
  h += `<div class="fila-botones">${edita ? `<button id="plan-editar" class="boton" type="button">${EP ? 'Seguir editando' : 'Editar plan'}</button>` : ''}<button id="pot-cerrar" class="boton principal" type="button">Cerrar</button></div>`;
  const c = $('#pot-cuerpo');
  c.innerHTML = h;
  c.querySelectorAll('[data-id]').forEach(b => { b.onclick = () => abrirPotrero(b.dataset.id, pintarPlan); });
  $('#pot-cerrar').onclick = cerrarPotreros;
  if (edita) $('#plan-editar').onclick = abrirEditor;
  if (EP) $('#plan-descartar').onclick = () => { EP = null; pintarPlan(); };
}

// ---------- Editar el plan ----------
// Se trabaja sobre un borrador y se manda la secuencia completa de los pasos que faltan, junto con cómo
// estaban al empezar ("base"): si la planilla ya no está así, no se pisa nada (ver editarPlan en Code.gs).
let EP = null; // { plan, base, pasos, fijo, marcado, salir }

function pasoLimpio(p) {
  return { ID: p.ID, Unidad_Manejo: p.Unidad_Manejo, Dias_ocupacion_prev: Number(p.Dias_ocupacion_prev) || 0, Notas: String(p.Notas ?? '').trim() };
}
/** Tiene que dar lo mismo que huellaPlan de Code.gs. */
function huellaPlan(pasos) { return JSON.stringify(pasos.map(p => Object.values(pasoLimpio(p)))); }
function pasosPendientes(snap, plan) {
  return snap.tablas.Pastoreo_Plan_Detalle.filter(d => d.Plan === plan && !si(d.Ejecutado))
    .sort((a, b) => Number(a.Orden) - Number(b.Orden));
}
/** Aplica una edición sobre una copia de los datos. Devuelve false si el plan ya no es el que se editó. */
function aplicarPlan(snap, op) {
  const antes = pasosPendientes(snap, op.plan);
  if (huellaPlan(antes) !== huellaPlan(op.base)) return false;
  const porId = new Map(antes.map(p => [p.ID, p]));
  const resto = snap.tablas.Pastoreo_Plan_Detalle.filter(d => !antes.includes(d));
  let orden = Math.max(0, ...resto.filter(d => d.Plan === op.plan).map(d => Number(d.Orden) || 0));
  snap.tablas.Pastoreo_Plan_Detalle = resto.concat(op.pasos.map(p => Object.assign(
    { Fecha_entrada_prev: '', Fecha_salida_prev: '', Ejecutado: '' }, porId.get(p.ID), p, { Plan: op.plan, Orden: ++orden })));
  return true;
}

function puedeEditarPlan() { return S.demo || (S.snap.acciones || []).includes('editar_plan'); }
function borradorVigente() { return huellaPlan(pasosPendientes(S.snap, EP.plan)) === huellaPlan(EP.base); }
function hayCambiosPlan() { return huellaPlan(EP.pasos) !== huellaPlan(EP.base); }
/** El modelo como quedaría con el borrador. */
function modeloBorrador() {
  const copia = Object.assign({}, S.snap, { tablas: Object.assign({}, S.snap.tablas) });
  aplicarPlan(copia, EP);
  return modelo(copia);
}
/** Antes de cada acción: si mientras tanto llegó otro plan de la planilla, se descarta el borrador. */
function sigueVigente() {
  if (borradorVigente()) return true;
  const salir = EP.salir;
  EP = null;
  cerrarVista(salir);
  toast('El plan cambió en la planilla mientras lo editabas. Miralo y empezá de nuevo.', 6000);
  return false;
}

function abrirEditor() {
  const M = modelo(S.snap), c = $('#pot-cuerpo');
  if (!EP) {
    const base = pasosPendientes(S.snap, M.plan.ID).map(pasoLimpio);
    EP = { plan: M.plan.ID, base, pasos: base.map(p => Object.assign({}, p)), fijo: M.pasoActual ? M.pasoActual.ID : '', marcado: '' };
  }
  EP.salir = () => { pintarPlan(); c.scrollTop = 0; };
  pintarEditor();
  c.scrollTop = 0;
  abrirVista(EP.salir);
}

function pintarEditor() {
  if (!EP) return;
  const c = $('#pot-cuerpo'), y = c.scrollTop;
  const M = modeloBorrador(), siguen = pasosConDescanso(M), info = new Map(siguen.map(x => [x.p.ID, x]));
  const primero = EP.fijo ? 1 : 0;
  let h = '<h2 id="pot-titulo">Editar el plan</h2>' + resumenPlan(M, siguen);
  h += '<p class="nota">Tocá un potrero para cambiarle los días, el lugar o la nota. Con las flechas lo movés de a uno.</p>';
  h += EP.pasos.map((p, i) => {
    const x = info.get(p.ID), nombre = esc(nombreUnidad(M, p.Unidad_Manejo)), n = plural(p.Dias_ocupacion_prev, 'día', 'días');
    const detalle = x ? `${fmt(x.entrada)} al ${fmt(x.salida)} · ${n}${x.descanso === null ? '' : ` · descanso ${x.descanso}`}`
      : `ahora · ${n}${M.proy.get(p.ID) ? ` · sale el ${fmt(M.proy.get(p.ID).salida)}` : ''}`;
    const flechas = p.ID === EP.fijo ? '' : `<button type="button" class="flecha" data-mover="${i}" data-paso="-1" aria-label="Subir ${nombre}" ${i <= primero ? 'disabled' : ''}>▲</button>
      <button type="button" class="flecha" data-mover="${i}" data-paso="1" aria-label="Bajar ${nombre}" ${i === EP.pasos.length - 1 ? 'disabled' : ''}>▼</button>`;
    return `<div class="paso-fila${p.ID === EP.fijo ? ' ocupado' : ''}${p.ID === EP.marcado ? ' marcado' : ''}">
      <button type="button" class="pot-fila" data-editar="${i}"><span><b>${nombre}</b><small>${detalle}</small>${p.Notas ? `<small class="obs">${esc(p.Notas)}</small>` : ''}</span></button>${flechas}</div>`;
  }).join('');
  h += `<button id="ep-agregar" class="boton ancho" type="button">+ Agregar un potrero</button>
    <div class="fila-botones"><button id="ep-cancelar" class="boton" type="button">Cancelar</button><button id="ep-revisar" class="boton principal" type="button">Revisar y guardar</button></div>`;
  c.innerHTML = h;
  c.scrollTop = y;
  c.querySelectorAll('[data-editar]').forEach(b => { b.onclick = () => { if (sigueVigente()) abrirPaso(Number(b.dataset.editar)); }; });
  c.querySelectorAll('[data-mover]').forEach(b => {
    b.onclick = () => {
      if (!sigueVigente()) return;
      const i = Number(b.dataset.mover), [p] = EP.pasos.splice(i, 1);
      EP.pasos.splice(i + Number(b.dataset.paso), 0, p);
      EP.marcado = p.ID;
      pintarEditor();
    };
  });
  $('#ep-agregar').onclick = () => { if (sigueVigente()) abrirPaso(null); };
  $('#ep-cancelar').onclick = () => {
    if (hayCambiosPlan() && !confirm('¿Descartar los cambios que hiciste en el plan?')) return;
    const salir = EP.salir;
    EP = null;
    cerrarVista(salir);
  };
  $('#ep-revisar').onclick = () => {
    if (!sigueVigente()) return;
    if (!hayCambiosPlan()) toast('No cambiaste nada del plan');
    else abrirRevisionPlan();
  };
}

/** Formulario de un paso; `i` null = paso nuevo. Los cambios pasan al borrador recién con "Listo". */
function abrirPaso(i) {
  const c = $('#pot-cuerpo'), y = c.scrollTop;
  const M = modeloBorrador(), info = new Map(pasosConDescanso(M).map(x => [x.p.ID, x]));
  const nuevo = i === null;
  const p = nuevo ? { ID: 'PD-' + nuevoId(), Unidad_Manejo: '', Dias_ocupacion_prev: '', Notas: '' } : EP.pasos[i];
  const fijo = p.ID === EP.fijo, primero = EP.fijo ? 1 : 0;
  const otros = EP.pasos.filter(o => o !== p);
  const lugar = nuevo ? otros.length : i;
  const unidades = [...M.unidades.values()].filter(u => (si(u.En_rotacion) && si(u.Activo) && !M.madres.has(u.ID)) || u.ID === p.Unidad_Manejo)
    .sort((a, b) => a.Nombre.localeCompare(b.Nombre, 'es', { numeric: true }));
  let h = `<h2 id="pot-titulo">${nuevo ? 'Agregar un potrero' : esc(nombreUnidad(M, p.Unidad_Manejo))}</h2>`;
  if (fijo) h += '<p class="nota">Las vacas están acá: podés cambiar los días y la nota.</p>';
  else {
    h += `<label for="ep-unidad">Potrero</label><select id="ep-unidad"><option value="">Elegí el potrero…</option>${unidades.map(u =>
      `<option value="${esc(u.ID)}" ${u.ID === p.Unidad_Manejo ? 'selected' : ''}>${esc(u.Nombre)}${vacio(u.Superficie_ha) ? '' : ` · ${numero(Number(u.Superficie_ha), 1)} ha`}</option>`).join('')}</select>`;
  }
  h += `<label for="ep-dias">Días que se quedan</label><div class="contador"><button type="button" class="boton" id="ep-menos" aria-label="Un día menos">−</button>
    <input type="number" id="ep-dias" inputmode="numeric" min="1" max="200" step="1" value="${esc(p.Dias_ocupacion_prev)}"><button type="button" class="boton" id="ep-mas" aria-label="Un día más">+</button></div>
    <p id="ep-antes" class="nota"></p>`;
  if (!fijo) {
    const opciones = [];
    for (let k = primero; k <= otros.length; k++) {
      const previo = otros[k - 1], x = previo && info.get(previo.ID);
      const texto = !previo ? 'Primero' : `Después de ${nombreUnidad(M, previo.Unidad_Manejo)}${x ? ` (sale el ${fmt(x.salida)})` : ' (ahora)'}`;
      opciones.push(`<option value="${k}" ${k === lugar ? 'selected' : ''}>${esc(texto)}</option>`);
    }
    h += `<label for="ep-lugar">Lugar en el plan</label><select id="ep-lugar">${opciones.join('')}</select>`;
  }
  h += `<label for="ep-nota">Nota (opcional)</label><textarea id="ep-nota">${esc(p.Notas)}</textarea><p id="ep-error" class="error" hidden></p>`;
  if (!fijo && !nuevo) h += '<button id="ep-quitar" class="boton ancho peligro" type="button">Quitar del plan</button>';
  h += '<div class="fila-botones"><button id="ep-volver" class="boton" type="button">Volver</button><button id="ep-listo" class="boton principal" type="button">Listo</button></div>';
  c.innerHTML = h;
  c.scrollTop = 0;

  const elegida = () => (fijo ? p.Unidad_Manejo : $('#ep-unidad').value);
  const mostrarAntes = () => {
    const u = M.unidades.get(elegida()), ultimo = u && usosDe(M, u).find(x => !x.abierto);
    $('#ep-antes').textContent = ultimo ? `La última vez se quedaron ${plural(ultimo.dias, 'día', 'días')} (${rango(ultimo.e)}).` : '';
  };
  const sumar = d => { const e = $('#ep-dias'); e.value = Math.max(1, (Math.round(Number(e.value)) || 0) + d); };
  mostrarAntes();
  if (!fijo) $('#ep-unidad').onchange = mostrarAntes;
  $('#ep-menos').onclick = () => sumar(-1);
  $('#ep-mas').onclick = () => sumar(1);
  $('#ep-volver').onclick = () => volverA(vistas.length - 1);
  $('#ep-listo').onclick = () => {
    if (!sigueVigente()) return;
    const n = Number($('#ep-dias').value), e = $('#ep-error');
    const falta = !elegida() ? 'Elegí el potrero.' : !(Number.isInteger(n) && n >= 1 && n <= 200) ? 'Poné cuántos días se quedan (un número entero, de 1 en adelante).' : '';
    if (falta) { e.textContent = falta; e.hidden = false; return; }
    const paso = { ID: p.ID, Unidad_Manejo: elegida(), Dias_ocupacion_prev: n, Notas: $('#ep-nota').value.trim() };
    otros.splice(fijo ? i : Number($('#ep-lugar').value), 0, paso);
    EP.pasos = otros;
    EP.marcado = fijo ? '' : p.ID;
    volverA(vistas.length - 1);
  };
  const quitar = $('#ep-quitar');
  if (quitar) {
    quitar.onclick = () => {
      if (!sigueVigente()) return;
      if (!otros.length) { toast('El plan no puede quedar sin pasos'); return; }
      EP.pasos = otros;
      EP.marcado = '';
      volverA(vistas.length - 1);
    };
  }
  abrirVista(() => { pintarEditor(); c.scrollTop = y; });
}

/** Lista en palabras de lo que cambia entre la base y el borrador. */
function cambiosPlan(M) {
  const nombre = p => `<b>${esc(nombreUnidad(M, p.Unidad_Manejo))}</b>`;
  const antes = new Map(EP.base.map(p => [p.ID, p])), ahora = new Set(EP.pasos.map(p => p.ID));
  const lista = [];
  for (const p of EP.base) if (!ahora.has(p.ID)) lista.push(`Quitar ${nombre(p)} (${plural(p.Dias_ocupacion_prev, 'día', 'días')}).`);
  for (const p of EP.pasos) {
    const a = antes.get(p.ID), f = M.proy.get(p.ID);
    if (!a) { lista.push(`Agregar ${nombre(p)}: ${plural(p.Dias_ocupacion_prev, 'día', 'días')}, entra el ${fmt(f.entrada)}.`); continue; }
    if (a.Unidad_Manejo !== p.Unidad_Manejo) lista.push(`Poner ${nombre(p)} en lugar de ${nombre(a)}.`);
    if (a.Dias_ocupacion_prev !== p.Dias_ocupacion_prev) lista.push(`${nombre(p)}: de ${a.Dias_ocupacion_prev} a <b>${plural(p.Dias_ocupacion_prev, 'día', 'días')}</b>.`);
    if (a.Notas !== p.Notas) lista.push(p.Notas ? `Nota en ${nombre(p)}: “${esc(p.Notas)}”.` : `Borrar la nota de ${nombre(p)}.`);
  }
  const orden = (pasos, otros) => pasos.filter(p => otros.has(p.ID)).map(p => p.ID).join();
  if (orden(EP.base, ahora) !== orden(EP.pasos, antes)) lista.push(`Orden nuevo: ${EP.pasos.map(p => esc(nombreUnidad(M, p.Unidad_Manejo))).join(' → ')}.`);
  return lista;
}

function abrirRevisionPlan() {
  const c = $('#pot-cuerpo'), y = c.scrollTop, M = modeloBorrador(), siguen = pasosConDescanso(M);
  c.innerHTML = `<h2 id="pot-titulo">Revisá antes de guardar</h2>
    <ul class="pasos">${cambiosPlan(M).map(t => `<li>${t}</li>`).join('')}</ul>
    <p class="nota">Así queda el plan:</p>${resumenPlan(M, siguen)}
    <div class="fila-botones"><button id="ep-volver" class="boton" type="button">Volver</button><button id="ep-guardar" class="boton principal" type="button">Guardar</button></div>`;
  c.scrollTop = 0;
  $('#ep-volver').onclick = () => volverA(vistas.length - 1);
  $('#ep-guardar').onclick = guardarPlan;
  abrirVista(() => { pintarEditor(); c.scrollTop = y; });
}

function guardarPlan() {
  if (!sigueVigente()) return;
  const op = {
    op_id: nuevoId() + nuevoId(), tipo: 'editar_plan', creado: new Date().toISOString(), persona: S.user ? S.user.ID : '',
    plan: EP.plan, base: EP.base, pasos: EP.pasos,
  };
  const salir = EP.salir;
  EP = null;
  aplicarLocal(S.snap, op);
  S.pend.push(op);
  persistir();
  cerrarVista(salir);
  render();
  toast(S.demo ? 'Guardado (modo prueba)' : 'Plan guardado en el celular. Se envía al sincronizar.');
  sincronizar();
}

// ---------- Cambio de parcela ----------
let CP = null; // estado del formulario

function abrirCambio() {
  const M = modelo(S.snap);
  const hoy = hoyISO();
  CP = {
    M,
    fecha: hoy,
    unidad: M.pasoSiguiente ? M.pasoSiguiente.Unidad_Manejo : '',
    cabezas: M.actual && !vacio(M.actual.Cabezas) ? M.actual.Cabezas : M.rodeo.Cabezas_actual,
    agua: true,
    desvio: '',
    motivo: '',
    motivoOtro: '',
    obs: '',
  };
  pintarFormulario();
  $('#panel-cambio').hidden = false;
  abrirVista(ocultarCambio);
}
function ocultarCambio() { $('#panel-cambio').hidden = true; CP = null; if (window.speechSynthesis) speechSynthesis.cancel(); }
function cerrarCambio() { cerrarVista(ocultarCambio); }

function segunPlan() { return CP.M.pasoSiguiente && CP.unidad === CP.M.pasoSiguiente.Unidad_Manejo; }

function pintarFormulario() {
  const M = CP.M;
  const c = $('#cp-cuerpo');
  const rotacion = [...M.unidades.values()]
    .filter(u => si(u.En_rotacion) && si(u.Activo) && !M.madres.has(u.ID) && (!M.actual || u.ID !== M.actual.Unidad_Manejo))
    .sort((a, b) => a.Nombre.localeCompare(b.Nombre, 'es', { numeric: true }));
  let h = '<h2 id="cp-titulo">Cambio de parcela</h2>';
  if (M.actual) {
    h += `<div class="caja">Salen de <b>${esc(nombreUnidad(M, M.actual.Unidad_Manejo))}</b> · entraron el ${fmt(M.actual.Fecha_entrada)}</div>`;
  } else {
    h += '<div class="caja">No hay ningún pastoreo abierto: solo se registra la entrada.</div>';
  }
  h += `<label for="cp-fecha">Fecha del cambio</label>
    <input type="date" id="cp-fecha" value="${CP.fecha}" max="${hoyISO()}">
    <label for="cp-unidad">Entran a</label>
    <select id="cp-unidad">
      <option value="">Elegí el potrero…</option>
      ${rotacion.map(u => {
        const plan = M.pasoSiguiente && M.pasoSiguiente.Unidad_Manejo === u.ID ? ' — según el plan' : '';
        return `<option value="${esc(u.ID)}" ${u.ID === CP.unidad ? 'selected' : ''}>${esc(u.Nombre)}${plan}</option>`;
      }).join('')}
    </select>
    <p id="cp-plan" class="nota"></p>
    <div id="cp-desvio" hidden>
      <label>¿Por qué no se sigue el plan?</label>
      <div class="opciones" id="cp-desvio-op">
        <button type="button" data-v="Fuerza mayor">Fuerza mayor</button>
        <button type="button" data-v="Decisión de manejo">Decisión de manejo</button>
      </div>
      <label for="cp-motivo">Motivo</label>
      <select id="cp-motivo">
        <option value="">Elegí un motivo…</option>
        ${MOTIVOS.map(m => `<option ${m === CP.motivo ? 'selected' : ''}>${m}</option>`).join('')}
        <option value="otro" ${CP.motivo === 'otro' ? 'selected' : ''}>Otro…</option>
      </select>
      <input id="cp-motivo-otro" placeholder="Escribí el motivo" value="${esc(CP.motivoOtro)}" ${CP.motivo === 'otro' ? '' : 'hidden'}>
    </div>
    <label for="cp-cabezas">Cabezas</label>
    <input type="number" id="cp-cabezas" inputmode="numeric" min="1" value="${esc(CP.cabezas)}">
    <label>¿Tienen agua en el potrero nuevo?</label>
    <div class="opciones" id="cp-agua">
      <button type="button" data-v="si">Sí</button>
      <button type="button" data-v="no">No</button>
    </div>
    <label for="cp-obs">Observaciones</label>
    <div class="con-mic">
      <textarea id="cp-obs" placeholder="Opcional. Podés dictar con el micrófono.">${esc(CP.obs)}</textarea>
      <button type="button" class="mic" id="cp-mic" aria-label="Dictar">🎤</button>
    </div>
    <p id="cp-error" class="error" hidden></p>
    <div class="fila-botones">
      <button type="button" class="boton" id="cp-cancelar">Cancelar</button>
      <button type="button" class="boton principal" id="cp-seguir">Revisar</button>
    </div>`;
  c.innerHTML = h;

  const leer = () => {
    CP.fecha = $('#cp-fecha').value; CP.unidad = $('#cp-unidad').value;
    CP.cabezas = $('#cp-cabezas').value; CP.obs = $('#cp-obs').value;
    CP.motivo = $('#cp-motivo').value; CP.motivoOtro = $('#cp-motivo-otro').value;
  };
  const actualizar = () => {
    leer();
    const nota = $('#cp-plan');
    const desvio = $('#cp-desvio');
    if (!CP.unidad || !M.plan) { nota.textContent = ''; desvio.hidden = true; }
    else if (segunPlan()) { nota.textContent = '✓ Es el que toca según el plan'; nota.className = 'nota ok'; desvio.hidden = true; }
    else {
      nota.textContent = M.pasoSiguiente
        ? `Según el plan tocaba ${nombreUnidad(M, M.pasoSiguiente.Unidad_Manejo)}. Queda registrado como desvío.`
        : 'El plan no tiene pasos pendientes. Queda registrado como desvío.';
      nota.className = 'nota desvio'; desvio.hidden = false;
    }
    $('#cp-motivo-otro').hidden = CP.motivo !== 'otro';
    marcar('#cp-desvio-op', CP.desvio);
    marcar('#cp-agua', CP.agua ? 'si' : 'no');
  };
  c.querySelectorAll('#cp-desvio-op button').forEach(b => { b.onclick = () => { CP.desvio = b.dataset.v; actualizar(); }; });
  c.querySelectorAll('#cp-agua button').forEach(b => { b.onclick = () => { CP.agua = b.dataset.v === 'si'; actualizar(); }; });
  ['#cp-fecha', '#cp-unidad', '#cp-motivo', '#cp-motivo-otro', '#cp-cabezas', '#cp-obs'].forEach(s => { $(s).onchange = actualizar; });
  $('#cp-mic').onclick = () => dictar($('#cp-obs'), $('#cp-mic'));
  $('#cp-cancelar').onclick = cerrarCambio;
  $('#cp-seguir').onclick = () => { actualizar(); const e = validar(); if (e) mostrarError(e); else pintarResumen(); };
  actualizar();
}
function marcar(sel, valor) { document.querySelectorAll(sel + ' button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === valor))); }
function mostrarError(msg) { const e = $('#cp-error'); e.textContent = msg; e.hidden = false; }

function validar() {
  const M = CP.M;
  if (!CP.fecha) return 'Falta la fecha del cambio.';
  if (CP.fecha > hoyISO()) return 'La fecha no puede ser posterior a hoy.';
  if (M.actual && CP.fecha < M.actual.Fecha_entrada) return `La fecha es anterior a la entrada al potrero actual (${fmt(M.actual.Fecha_entrada)}).`;
  if (!CP.unidad) return 'Elegí a qué potrero entran.';
  if (!(Number(CP.cabezas) > 0)) return 'Falta la cantidad de cabezas.';
  if (M.plan && !segunPlan()) {
    if (!CP.desvio) return 'Indicá si el desvío del plan es por fuerza mayor o por decisión de manejo.';
    if (CP.motivo === 'otro' && !CP.motivoOtro.trim()) return 'Escribí el motivo del desvío.';
  }
  return '';
}

function textoMotivo() { return CP.motivo === 'otro' ? CP.motivoOtro.trim() : CP.motivo; }

function pintarResumen() {
  const M = CP.M;
  const nuevo = nombreUnidad(M, CP.unidad);
  const items = [];
  if (M.actual) {
    items.push(`Cerrar el pastoreo de <b>${esc(nombreUnidad(M, M.actual.Unidad_Manejo))}</b>: salida ${fmtLargo(CP.fecha)} (${plural(dias(M.actual.Fecha_entrada, CP.fecha), 'día', 'días')}).`);
    items.push(M.pasoActual
      ? `Tildar en el plan el <b>paso ${M.pasoActual.Orden}</b> (${esc(nombreUnidad(M, M.pasoActual.Unidad_Manejo))}).`
      : `No se tilda ningún paso del plan: ${esc(nombreUnidad(M, M.actual.Unidad_Manejo))} no era el paso que tocaba.`);
  }
  items.push(`Abrir el pastoreo de <b>${esc(nuevo)}</b>: entrada ${fmtLargo(CP.fecha)}, ${esc(CP.cabezas)} cabezas, ${CP.agua ? 'con agua' : '<b>sin agua</b>'}.`);
  const desvio = M.plan ? (segunPlan() ? 'Según plan' : CP.desvio) : '';
  let extra = '';
  if (desvio && desvio !== 'Según plan') extra += `<p class="nota desvio">Desvío del plan: ${esc(desvio)}${textoMotivo() ? ' — ' + esc(textoMotivo()) : ''}</p>`;
  if (CP.obs.trim()) extra += `<p class="nota">Observaciones: ${esc(CP.obs.trim())}</p>`;

  $('#cp-cuerpo').innerHTML = `
    <h2 id="cp-titulo">Revisá antes de guardar</h2>
    <p>Se van a hacer ${plural(items.length, 'cosa', 'cosas')}:</p>
    <ol class="pasos">${items.map(i => `<li>${i}</li>`).join('')}</ol>
    ${extra}
    <button type="button" class="boton ancho" id="cp-leer">🔊 Leer en voz alta</button>
    <div class="fila-botones">
      <button type="button" class="boton" id="cp-volver">Volver</button>
      <button type="button" class="boton principal" id="cp-guardar">Guardar</button>
    </div>`;
  $('#cp-leer').onclick = () => leerEnVozAlta($('#cp-cuerpo').querySelector('ol').innerText + ' ' + ($('#cp-cuerpo').querySelector('.nota')?.innerText || ''));
  $('#cp-volver').onclick = () => volverA(vistas.length - 1);
  $('#cp-guardar').onclick = () => guardarCambio(desvio);
  abrirVista(pintarFormulario);
}

function guardarCambio(desvio) {
  const M = CP.M;
  const op = {
    op_id: nuevoId() + nuevoId(),
    tipo: 'cambio_parcela',
    creado: new Date().toISOString(),
    persona: S.user ? S.user.ID : '',
    rodeo: M.rodeo.ID,
    fecha: CP.fecha,
    cerrar_evento: M.actual ? M.actual.ID : null,
    entrada_cerrado: M.actual ? M.actual.Fecha_entrada : null,
    paso_plan: M.pasoActual ? M.pasoActual.ID : null,
    nuevo_evento: {
      ID: nuevoId(),
      Unidad_Manejo: CP.unidad,
      Rodeo: M.rodeo.ID,
      Fecha_entrada: CP.fecha,
      Cabezas: Number(CP.cabezas),
      Peso_prom_kg: vacio(M.rodeo.Peso_prom_kg) ? '' : Number(M.rodeo.Peso_prom_kg),
      Agua_disponible: CP.agua,
      Plan: M.plan ? M.plan.ID : '',
      Observaciones: CP.obs.trim(),
      Desvio_plan: desvio,
      Motivo_desvio: desvio && desvio !== 'Según plan' ? textoMotivo() : '',
    },
  };
  aplicarLocal(S.snap, op);
  S.pend.push(op);
  persistir();
  cerrarCambio();
  render();
  toast(S.demo ? 'Guardado (modo prueba)' : 'Guardado en el celular. Se envía al sincronizar.');
  sincronizar();
}

// ---------- Voz ----------
function leerEnVozAlta(texto) {
  if (!('speechSynthesis' in window)) { toast('Este navegador no puede leer en voz alta'); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = 'es-AR';
  const voz = speechSynthesis.getVoices().find(v => /^es/i.test(v.lang));
  if (voz) u.voice = voz;
  speechSynthesis.speak(u);
}
function dictar(campo, boton) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Usá el micrófono del teclado para dictar'); campo.focus(); return; }
  const rec = new SR();
  rec.lang = 'es-AR'; rec.interimResults = false; rec.maxAlternatives = 1;
  rec.onresult = e => {
    const t = Array.from(e.results).map(r => r[0].transcript).join(' ');
    campo.value = (campo.value.trim() ? campo.value.trim() + ' ' : '') + t;
    campo.dispatchEvent(new Event('change'));
  };
  rec.onerror = e => toast(e.error === 'network' ? 'Sin señal: usá el micrófono del teclado' : 'No se pudo dictar');
  rec.onend = () => boton.classList.remove('grabando');
  boton.classList.add('grabando');
  try { rec.start(); } catch (e) { boton.classList.remove('grabando'); }
}

// ---------- Economía (solo consulta: los números son los de la planilla económica) ----------
const UNIDADES_ECO = [['usdHa', 'US$/ha'], ['pesosHa', '$/ha'], ['pesos', '$ total']];
let unidadEco = 'usdHa';

function numero(n, dec = 0) {
  return (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('es-AR', { maximumFractionDigits: dec });
}
/** Lleva un total en pesos a la unidad elegida. */
function enUnidad(E, pesos) {
  if (unidadEco === 'pesos') return pesos;
  if (!E.superficie || (unidadEco === 'usdHa' && !E.cambio)) return null;
  return pesos / E.superficie / (unidadEco === 'usdHa' ? E.cambio : 1);
}
function esResta(concepto) { return /^(egresos|arrendamiento|amortizaci)/i.test(concepto); }
function esResultado(concepto) { return /^(margen|resultado)/i.test(concepto); }
/** "MARGEN BRUTO (sin arrendamiento)" → "Margen bruto (sin arrendamiento)" */
function titular(t) { return t.replace(/^[A-ZÁÉÍÓÚÑ ]{4,}/, m => m.charAt(0) + m.slice(1).toLowerCase()); }

function abrirEconomia() {
  pintarEconomia();
  $('#panel-economia').hidden = false;
  abrirVista(ocultarEconomia);
}
function cerrarEconomia() { cerrarVista(ocultarEconomia); }
function ocultarEconomia() {
  $('#panel-economia').hidden = true;
  if (window.speechSynthesis) speechSynthesis.cancel();
}

function pintarEconomia() {
  const E = S.snap && S.snap.economia;
  const cuerpo = $('#eco-cuerpo');
  const cerrar = '<button id="eco-cerrar" class="boton ancho" type="button">Cerrar</button>';
  if (!E || E.error) {
    cuerpo.innerHTML = `<h2 id="eco-titulo">Economía</h2>
      ${E ? `<div class="aviso grave">No se pudo leer la planilla económica: ${esc(E.error)}</div>`
        : '<p class="nota">Todavía no hay datos económicos en este dispositivo. Tocá Sincronizar con señal.</p>'}${cerrar}`;
    $('#eco-cerrar').onclick = cerrarEconomia;
    return;
  }
  const etiqueta = UNIDADES_ECO.find(u => u[0] === unidadEco)[1];
  const valor = v => (v === null || v === undefined ? '—' : numero(v));
  const fila = (nombre, v, clase = '') => `<div class="eco-fila ${clase}"><span>${esc(nombre)}</span><b>${v}</b></div>`;

  let h = `<h2 id="eco-titulo">Economía</h2>
    <p class="nota">${E.ciclo ? `Ciclo ${esc(E.ciclo)}` : ''}${E.superficie ? ` · ${numero(E.superficie, 1)} ha` : ''}${E.escenario ? ` · precios de ${esc(E.escenario)}` : ''}</p>
    <div class="opciones eco-unidad">${UNIDADES_ECO.map(u => `<button type="button" data-v="${u[0]}" aria-pressed="${u[0] === unidadEco}">${u[1]}</button>`).join('')}</div>
    <h3>Resultado en ${etiqueta}</h3>`;
  h += E.resultado.map(r => {
    const v = r[unidadEco];
    if (esResultado(r.concepto)) return fila(titular(r.concepto), valor(v), 'total' + (v < 0 ? ' negativo' : ''));
    return fila(r.concepto, valor(esResta(r.concepto) ? -v : v));
  }).join('');
  if (E.egresos.length) h += `<h3>Detalle de costos en ${etiqueta}</h3>` + E.egresos.map(e => fila(e.concepto, valor(enUnidad(E, e.pesos)))).join('');
  if (E.indicadores.length) {
    h += '<h3>Indicadores físicos</h3>' + E.indicadores.map(i =>
      fila(i.nombre, i.unidad === '%' ? `${numero(i.valor * 100, 1)} %` : `${numero(i.valor, i.valor < 10 ? 2 : 1)} ${esc(i.unidad)}`)).join('');
  }
  if (E.precios.length) h += `<h3>Precios usados</h3>` + E.precios.map(p => fila(p.nombre, '$ ' + numero(p.valor, 0))).join('');
  h += E.notas.map(n => `<p class="nota">${esc(n)}</p>`).join('');
  h += `<div class="fila-botones"><button id="eco-leer" class="boton" type="button">🔊 Leer en voz alta</button>
    <button id="eco-cerrar" class="boton principal" type="button">Cerrar</button></div>`;
  cuerpo.innerHTML = h;
  cuerpo.querySelectorAll('.eco-unidad button').forEach(b => { b.onclick = () => { unidadEco = b.dataset.v; pintarEconomia(); }; });
  $('#eco-leer').onclick = () => leerEnVozAlta(textoEconomia(E));
  $('#eco-cerrar').onclick = cerrarEconomia;
}

function textoEconomia(E) {
  const u = { usdHa: 'dólares por hectárea', pesosHa: 'pesos por hectárea', pesos: 'pesos' }[unidadEco];
  return `Ciclo ${E.ciclo}. ` + E.resultado.map(r => {
    const v = Math.round(r[unidadEco]);
    return `${titular(r.concepto)}: ${v < 0 ? 'menos ' : ''}${Math.abs(v).toLocaleString('es-AR')} ${u}.`;
  }).join(' ');
}

// ---------- Sincronización ----------
async function api(accion, extra = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const r = await fetch(CONFIG.API_URL, {
      method: 'POST',
      // text/plain evita la consulta previa (CORS) que Apps Script no responde
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ accion, token: S.user ? S.user.codigo : '' }, extra)),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (j.error) { const e = new Error(j.error); e.codigo = j.codigo; throw e; }
    return j;
  } finally { clearTimeout(timer); }
}

async function cargarDemo() {
  const r = await fetch('dev/demo-snapshot.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('No está dev/demo-snapshot.json');
  S.snap = await r.json();
  for (const op of S.pend) aplicarLocal(S.snap, op);
  persistir();
}

async function sincronizar(manual = false) {
  if (S.sincronizando) return;
  if (S.demo) {
    if (!S.snap) { try { await cargarDemo(); } catch (e) { toast(e.message); return; } }
    render();
    if (manual) toast('Modo prueba: no hay planilla conectada');
    return;
  }
  if (!S.user) { mostrarLogin(); return; }
  S.sincronizando = true; pintarSync();
  try {
    let resp;
    if (S.pend.length) {
      resp = await api('enviar', { ops: S.pend });
      const porId = new Map(resp.resultados.map(r => [r.op_id, r]));
      const quedan = [];
      for (const op of S.pend) {
        const r = porId.get(op.op_id);
        if (!r || r.estado === 'error') quedan.push(op);
        else if (r.estado === 'conflicto') S.conf.push({ op, mensaje: r.mensaje });
      }
      S.pend = quedan;
      const errores = resp.resultados.filter(r => r.estado === 'error');
      if (errores.length) toast('No se pudo guardar un cambio: ' + errores[0].mensaje, 6000);
      else if (resp.resultados.some(r => r.estado === 'conflicto')) toast('Hay un cambio que no se guardó. Mirá el aviso en la pantalla del mapa.', 6000);
    } else {
      resp = await api('datos');
    }
    S.snap = resp.datos;
    for (const op of S.pend) aplicarLocal(S.snap, op);
    S.ultimaSync = new Date().toISOString();
    S.errorSync = false;
    persistir();
    if (manual) toast('Al día con la planilla');
  } catch (e) {
    if (e.codigo === 'auth') { S.user = null; persistir(); mostrarLogin('El código ya no es válido. Pedile uno nuevo a Emiliano.'); }
    else { S.errorSync = true; if (manual) toast('Sin conexión. Los cambios quedan guardados en el celular.'); }
  } finally {
    S.sincronizando = false;
    render();
  }
}

function pintarSync() {
  const b = $('#btn-sync');
  b.className = 'chip';
  if (S.demo) { b.textContent = S.pend.length ? `Prueba · ${S.pend.length} cambios` : 'Modo prueba'; return; }
  if (S.sincronizando) { b.textContent = 'Sincronizando…'; return; }
  if (S.pend.length) {
    b.classList.add('pendiente');
    b.textContent = `${S.pend.length} sin enviar`;
    return;
  }
  if (S.errorSync) { b.classList.add('error'); b.textContent = 'Sin conexión'; return; }
  if (S.ultimaSync) {
    const d = new Date(S.ultimaSync);
    const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    const dia = d.toDateString() === new Date().toDateString() ? '' : ' ' + d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
    b.textContent = `Al día ·${dia} ${hora}`;
  } else b.textContent = 'Sincronizar';
}

// ---------- Ingreso ----------
function mostrarLogin(msg) {
  $('#login').hidden = false;
  const e = $('#login-error');
  e.hidden = !msg; e.textContent = msg || '';
  setTimeout(() => $('#login-codigo').focus(), 50);
}
async function ingresar(ev) {
  ev.preventDefault();
  const codigo = $('#login-codigo').value.trim().toUpperCase();
  if (!codigo) return;
  const e = $('#login-error'); e.hidden = true;
  try {
    S.user = { codigo };
    const r = await api('login');
    S.user = { codigo, ID: r.persona.ID, Nombre: r.persona.Nombre };
    persistir();
    $('#login').hidden = true;
    await sincronizar(true);
  } catch (err) {
    S.user = null;
    e.textContent = err.codigo === 'auth' ? 'Código incorrecto.' : 'No hay conexión. Para ingresar la primera vez hace falta señal.';
    e.hidden = false;
  }
}

// ---------- Render general ----------
function render() {
  pintarSync();
  $('#menu-usuario').textContent = S.demo ? 'Modo prueba (sin planilla conectada)' : S.user ? `Usuario: ${S.user.Nombre}` : 'Sin ingresar';
  $('#menu-version').textContent = `Versión ${CONFIG.VERSION}`;
  $('#btn-salir').hidden = S.demo || !S.user;
  if (!S.snap) {
    $('#tarjeta').innerHTML = '<p class="linea">Todavía no hay datos en este dispositivo. Conectate a internet y tocá <b>Sincronizar</b>.</p>';
    return;
  }
  const M = modelo(S.snap);
  dibujarLotes(M);
  dibujarTarjeta(M);
  if (!$('#panel-potreros').hidden && $('#pot-cuerpo [data-vista=plan]')) { const c = $('#pot-cuerpo'), y = c.scrollTop; pintarPlan(); c.scrollTop = y; }
}

// ---------- Actualización de la app ----------
/** Busca versiones nuevas al abrir, al volver a la app y al recuperar señal, y se recarga sola. */
function vigilarVersion() {
  if (leerLS('alb.version', null) !== CONFIG.VERSION) {
    if (leerLS('alb.version', null)) toast(`App actualizada a la versión ${CONFIG.VERSION}`);
    guardarLS('alb.version', CONFIG.VERSION);
  }
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const sw = navigator.serviceWorker;
  const yaInstalada = !!sw.controller; // la primera instalación no necesita recargar
  let registro = null, espera = null;
  const buscar = () => { if (registro) registro.update().catch(() => { /* sin señal */ }); };
  // No recargar mientras se está cargando o leyendo algo
  const ocupada = () => S.sincronizando || $('#login-codigo').value !== ''
    || vistas.length > 0 || EP !== null;
  const recargar = () => { if (!ocupada()) { clearInterval(espera); location.reload(); } };
  sw.addEventListener('controllerchange', () => {
    if (!yaInstalada || espera) return;
    espera = setInterval(recargar, 2000);
    recargar();
  });
  sw.register('sw.js').then(r => { registro = r; }).catch(e => console.warn('Service worker', e));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) buscar(); });
  window.addEventListener('online', buscar);
  $('#btn-sync').addEventListener('click', buscar);
}

function iniciar() {
  iniciarMapa();
  iniciarAtras();
  $('#btn-sync').onclick = () => sincronizar(true);
  $('#btn-menu').onclick = () => { if ($('#menu').hidden) { abrirVista(ocultarMenu); $('#menu').hidden = false; } else cerrarMenu(); };
  $('#btn-economia').onclick = abrirEconomia;
  $('#btn-estados').onclick = abrirEstados;
  $('#btn-plan').onclick = abrirPlan;
  $('#mapa').addEventListener('click', cerrarMenu);
  $('#btn-salir').onclick = () => {
    if (S.pend.length && !confirm(`Hay ${plural(S.pend.length, 'cambio', 'cambios')} sin enviar. Si cerrás sesión se pierden. ¿Cerrar igual?`)) return;
    localStorage.clear();
    location.reload();
  };
  $('#form-login').addEventListener('submit', ingresar);
  window.addEventListener('online', () => sincronizar());
  render();
  if (!S.demo && !S.user) mostrarLogin();
  else sincronizar();
  vigilarVersion();
}
iniciar();
