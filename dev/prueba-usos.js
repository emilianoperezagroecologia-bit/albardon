// Prueba de la ficha del pastoreo y de las mediciones contra la planilla falsa.
// Cargar antes dev/prueba-plan.js. En la consola: await probarUsos()
const celda = (id, col) => { const [cab, ...fs] = F.hojas.Pastoreo_Eventos.filas; return fs.find(f => f[cab.indexOf('ID')] === id)[cab.indexOf(col)]; };
const ponerCelda = (id, col, v) => { const [cab, ...fs] = F.hojas.Pastoreo_Eventos.filas; fs.find(f => f[cab.indexOf('ID')] === id)[cab.indexOf(col)] = v; };
const textoPanel = () => $id('pot-cuerpo').innerText.split('\n').map(t => t.trim()).filter(Boolean).join(' | ');
const abrirDesdeMapa = (u, id) => { abrirPotrero(u, null); document.querySelector(`[data-uso="${id}"]`).click(); };

async function probarUsos() {
  const r = {};
  await prepararPrueba();
  const M = modelo(S.snap), k = id => cuentasDe(M, buscarUso(id)), n = (v, d) => (v === null ? null : Number(v.toFixed(d)));
  const a = k('PE-0033'), b = k('PE-0037');
  r.contraAppSheet = { 'L5.2 dias 21': a.dias, 'EV 145,01': n(a.ev, 2), 'EV/ha 5,55': n(a.evHa, 2), 'cosecha 45%': n(a.eficiencia * 100, 0), 'L6 dias 15': b.dias, 'kgMS/ha 748,47': n(b.consumoHa, 2) };
  r.sinCabezas = [k('PE-0001').ev, k('PE-0001').coef]; r.pesoVivo = [n(a.kgPvHa, 0), Math.round(152 * 450 / 26.13)];

  // Ficha del pastoreo abierto y de uno viejo
  const abierto = modelo(S.snap).actual.ID;
  abrirDesdeMapa('U-L4', abierto); r.fichaAbierta = textoPanel(); r.vista = foto();
  $id('uso-cargar').click();
  // Errores de carga
  $id('me-Altura_entrada_cm').value = 'alta'; $id('me-guardar').click(); r.errorTexto = $id('me-error').textContent;
  $id('me-Altura_entrada_cm').value = '900'; $id('me-guardar').click(); r.errorRango = $id('me-error').textContent;
  // Carga con coma, forraje y peso
  $id('me-Altura_entrada_cm').value = '17,5'; $id('me-Forraje_entrada_kgMS_ha').value = '2100'; $id('me-Peso_prom_kg').value = '450';
  $id('me-Peso_prom_kg').oninput(); r.cuentaEnVivo = $id('me-cuenta').textContent;
  $id('me-obs').value = '3 terneros nuevos'; $id('me-guardar').click(); await pausa(250);
  r.planilla = ['Altura_entrada_cm', 'Forraje_entrada_kgMS_ha', 'Peso_prom_kg', 'Cabezas', 'Observaciones', 'Agua_disponible', 'Fecha_salida'].map(c => celda(abierto, c));
  r.opSoloCambios = Object.keys(JSON.parse(F.hojas.App_Registro.filas.at(-1)[6]).cambios).join(); r.pend = [S.pend.length, S.conf.length];
  r.fichaDespues = [foto(), textoPanel().match(/Raciones ofrecidas.*?Si comieran/)[0]];
  // Corregir y borrar un dato
  $id('uso-cargar').click(); $id('me-Altura_entrada_cm').value = ''; document.querySelector('#me-agua [data-v=no]').click(); $id('me-guardar').click(); await pausa(250);
  r.borrado = [celda(abierto, 'Altura_entrada_cm'), celda(abierto, 'Agua_disponible'), celda(abierto, 'Forraje_entrada_kgMS_ha')];
  $id('uso-cargar').click(); $id('me-guardar').click(); r.sinCambios = $id('toast').textContent;
  // Otro cambió OTRO dato: no molesta. Cambió EL MISMO: conflicto y no se pisa
  ponerCelda(abierto, 'Remanente_kgMS_ha', 800); $id('me-Altura_salida_cm').value = '6'; $id('me-guardar').click(); await pausa(250);
  r.otroDato = [celda(abierto, 'Altura_salida_cm'), celda(abierto, 'Remanente_kgMS_ha'), S.conf.length];
  $id('uso-cargar').click(); ponerCelda(abierto, 'Cabezas', 140); $id('me-Cabezas').value = '150'; $id('me-guardar').click(); await pausa(250);
  r.mismoDato = [celda(abierto, 'Cabezas'), S.conf.length, S.pend.length, document.querySelector('#tarjeta .aviso.grave').innerText.replace(/\n/g, ' '), 'ficha muestra ' + textoPanel().match(/Cabezas \| (\d+)/)[1]];
  S.conf = []; render();
  history.back(); await pausa(200); const v1 = foto(); history.back(); await pausa(200); r.atras = [v1, foto()];

  // Sin señal: mediciones + cambio de parcela con mediciones + mediciones del pastoreo nuevo
  window.sinSenal = true;
  abrirDesdeMapa('U-L4', abierto); $id('uso-cargar').click(); $id('me-Cabezas').value = '156'; $id('me-guardar').click(); await pausa(150); cerrarPotreros(); await pausa(200);
  abrirCambio(); r.formTraeAltura = $id('cp-alt-sal').value; $id('cp-alt-sal').value = '5,5'; $id('cp-rem-sal').value = '700'; $id('cp-alt-ent').value = '20'; $id('cp-for-ent').value = '2400';
  $id('cp-obs').value = '26/12 todo bien';
  $id('cp-seguir').click(); r.resumen = $id('cp-cuerpo').innerText.split('\n').filter(Boolean).slice(5, -3);
  $id('cp-volver').click(); await pausa(200); r.alVolverConserva = ['cp-alt-sal', 'cp-for-ent'].map(i => $id(i).value);
  $id('cp-alt-ent').value = '-3'; $id('cp-seguir').click(); r.errorCambio = $id('cp-error').textContent; $id('cp-alt-ent').value = '20'; $id('cp-seguir').click(); $id('cp-guardar').click(); await pausa(250);
  const nuevo = modelo(S.snap).actual.ID;
  abrirDesdeMapa('U-L3', nuevo); $id('uso-cargar').click(); $id('me-Peso_prom_kg').value = '460'; $id('me-guardar').click(); await pausa(150);
  const copia = JSON.stringify(S.snap.tablas.Pastoreo_Eventos.filter(e => [abierto, nuevo].includes(e.ID)).map(e => [e.ID, e.Cabezas, e.Altura_entrada_cm, e.Altura_salida_cm, e.Forraje_entrada_kgMS_ha, e.Remanente_kgMS_ha, e.Peso_prom_kg, e.Observaciones].map(v => v ?? '')));
  window.sinSenal = false; await sincronizar();
  const planilla = JSON.stringify([abierto, nuevo].map(id => [id, ...['Cabezas', 'Altura_entrada_cm', 'Altura_salida_cm', 'Forraje_entrada_kgMS_ha', 'Remanente_kgMS_ha', 'Peso_prom_kg', 'Observaciones'].map(c => celda(id, c))]));
  r.sinSenal = { igual: copia === planilla, planilla, pend: S.pend.length, conf: S.conf.length };
  r.registro = F.hojas.App_Registro.filas.slice(1).map(f => f[3] + ':' + f[4]).join(' ');
  cerrarPotreros(); await pausa(200);
  // Script viejo: se ven los datos pero no se ofrecen las cargas
  S.snap.acciones = ['cambio_parcela', 'editar_plan']; delete S.snap.tablas.Requerimientos;
  abrirDesdeMapa('U-L3', nuevo); r.scriptViejo = [!$id('uso-cargar'), /EV del rodeo \| —/.test(textoPanel())]; cerrarPotreros(); await pausa(200);
  abrirCambio(); r.scriptViejo.push(!$id('cp-alt-sal')); $id('cp-seguir').click(); r.scriptViejo.push($id('cp-titulo').textContent); cerrarCambio(); await pausa(200); r.final = foto();
  return r;
}
