// Prueba de la edición del plan contra la planilla falsa. En la consola: await probarPlan()
async function prepararPrueba() {
  await new Promise(r => { const s = document.createElement('script'); s.src = 'dev/planilla-falsa.js?' + Date.now(); s.onload = r; document.head.append(s); });
  persistir = () => {}; // no tocar lo guardado en este navegador
  window.confirm = () => true;
  const snap = await (await fetch('dev/demo-snapshot.json', { cache: 'no-store' })).json();
  snap.tablas.Pastoreo_Plan_Detalle.find(d => d.ID === 'PD-19').Ejecutado = true;
  window.F = await montarPlanillaFalsa(snap);
  window.sinSenal = false;
  api = async (accion, extra = {}) => {
    if (window.sinSenal) throw new Error('sin señal');
    const j = F.pedir(Object.assign({ accion, token: 'PRUEBA' }, extra));
    if (j.error) { const e = new Error(j.error); e.codigo = j.codigo; throw e; }
    return JSON.parse(JSON.stringify(j));
  };
  S.user = { codigo: 'PRUEBA', ID: snap.tablas.Personas[0].ID, Nombre: 'Prueba' };
  S.pend = []; S.conf = []; EP = null;
  document.getElementById('login').hidden = true;
  await sincronizar();
}
const $id = id => document.getElementById(id);
const pausa = ms => new Promise(r => setTimeout(r, ms));
const hoja = () => { const [cab, ...fs] = F.hojas.Pastoreo_Plan_Detalle.filas; const i = n => cab.indexOf(n);
  return fs.filter(f => f[i('Ejecutado')] !== true).sort((a, b) => a[i('Orden')] - b[i('Orden')])
    .map(f => `${f[i('Orden')]} ${f[i('Unidad_Manejo')]} ${f[i('Dias_ocupacion_prev')]}d${f[i('Notas')] ? ' «' + f[i('Notas')] + '»' : ''}`); };
const local = () => pasosPendientes(S.snap, 'PL-2026-27').map(p => `${p.Orden} ${p.Unidad_Manejo} ${p.Dias_ocupacion_prev}d${p.Notas ? ' «' + p.Notas + '»' : ''}`);
const editar = id => document.querySelector(`[data-editar="${EP.pasos.findIndex(p => p.ID === id)}"]`).click();
const listo = async () => { $id('ep-listo').click(); await pausa(80); };
const guardar = async () => { $id('ep-revisar').click(); const t = $id('pot-cuerpo').innerText; $id('ep-guardar').click(); await pausa(250); return t; };

async function probarPlan() {
  const r = {}, ok = (n, v) => { r[n] = v; };
  await prepararPrueba();
  ok('acciones', S.snap.acciones.join());
  const filasAntes = F.hojas.Pastoreo_Plan_Detalle.filas.length;

  // 1. Lo que Emiliano hizo a mano: 5.3 al final con nota, 6.2 antes que 6.1 y los días cruzados
  abrirPlan(); $id('plan-editar').click();
  editar('PD-22'); $id('ep-lugar').value = $id('ep-lugar').options[$id('ep-lugar').length - 1].value; $id('ep-nota').value = 'Bebida rota'; await listo();
  document.querySelector('[data-mover="' + EP.pasos.findIndex(p => p.ID === 'PD-24') + '"][data-paso="-1"]').click();
  editar('PD-24'); $id('ep-dias').value = 4; await listo();
  editar('PD-23'); for (let i = 0; i < 6; i++) $id('ep-mas').click(); await listo();
  ok('revision', (await guardar()).split('\n').filter(Boolean));
  ok('planilla1', hoja()); ok('igual1', JSON.stringify(hoja()) === JSON.stringify(local()));
  ok('vista1', foto()); ok('pend1', S.pend.length);

  // 2. Agregar, quitar, cambiar potrero, notas que Sheets podría convertir
  $id('plan-editar').click();
  $id('ep-agregar').click(); $id('ep-listo').click(); ok('faltaPotrero', $id('ep-error').textContent);
  $id('ep-unidad').value = 'U-L71'; $id('ep-dias').value = '2.5'; $id('ep-listo').click(); ok('faltaDias', $id('ep-error').textContent);
  $id('ep-dias').value = 3; $id('ep-lugar').value = '2'; $id('ep-nota').value = '=1+1'; await listo();
  editar('PD-31'); $id('ep-quitar').click(); await pausa(80);
  editar('PD-29'); $id('ep-unidad').value = 'U-L72'; $id('ep-nota').value = '26/12 mover temprano'; await listo();
  editar('PD-20'); ok('actualSinPotrero', !$id('ep-unidad') && !$id('ep-lugar') && !$id('ep-quitar')); $id('ep-dias').value = 7; await listo();
  ok('revision2', (await guardar()).split('\n').filter(Boolean));
  ok('planilla2', hoja()); ok('igual2', JSON.stringify(hoja()) === JSON.stringify(local()));
  ok('filas', [filasAntes, F.hojas.Pastoreo_Plan_Detalle.filas.length]);
  ok('hechosIntactos', F.hojas.Pastoreo_Plan_Detalle.filas.filter(f => f[f.length - 1] === true || f.includes(true)).length);

  // 3. Alguien cambia la planilla mientras se edita
  $id('plan-editar').click(); $id('ep-agregar').click(); $id('ep-unidad').value = 'U-L73'; $id('ep-dias').value = 2; await listo();
  const cab = F.hojas.Pastoreo_Plan_Detalle.filas[0], f21 = F.hojas.Pastoreo_Plan_Detalle.filas.find(f => f[0] === 'PD-21');
  f21[cab.indexOf('Dias_ocupacion_prev')] = 9; const antesConf = hoja().join();
  await guardar();
  ok('conflicto', [S.conf.length, S.pend.length, hoja().join() === antesConf, JSON.stringify(hoja()) === JSON.stringify(local())]);
  ok('avisoTarjeta', document.querySelector('#tarjeta .aviso.grave').innerText.replace(/\n/g, ' '));
  document.querySelector('[data-descartar]').click();
  // 3b. y si el cambio llega durante la edición
  $id('plan-editar').click(); $id('ep-agregar').click(); f21[cab.indexOf('Dias_ocupacion_prev')] = 5; await sincronizar(); $id('ep-listo').click(); await pausa(200);
  ok('llegaDurante', [foto(), $id('toast').textContent, EP === null]);

  // 4. Sin señal: dos ediciones y un cambio de parcela en el medio, y después se envía todo
  window.sinSenal = true;
  $id('plan-editar').click(); editar('PD-21'); $id('ep-dias').value = 6; await listo(); await guardar();
  cerrarPotreros(); await pausa(150); abrirCambio(); $id('cp-seguir').click(); $id('cp-guardar').click(); await pausa(200);
  abrirPlan(); $id('plan-editar').click(); editar('PD-21'); ok('ahoraFijo', !$id('ep-unidad')); $id('ep-dias').value = 8; await listo(); await guardar();
  ok('sinSenal', [S.pend.map(o => o.tipo).join(), $id('btn-sync').textContent]);
  const esperado = JSON.stringify(local());
  window.sinSenal = false; await sincronizar();
  ok('alVolver', [S.pend.length, S.conf.length, JSON.stringify(hoja()) === esperado, JSON.stringify(local()) === esperado]);
  ok('registro', F.hojas.App_Registro.filas.slice(1).map(f => f[3] + ':' + f[4]).join(' '));

  // 5. Atrás con cambios sin guardar: el borrador queda y se puede seguir o descartar
  $id('plan-editar').click(); $id('ep-agregar').click(); $id('ep-unidad').value = 'U-L73'; $id('ep-dias').value = 2; await listo();
  editar(EP.marcado); history.back(); await pausa(200); const a1 = foto(); history.back(); await pausa(200);
  ok('atras', [a1, foto(), $id('plan-editar').textContent]);
  $id('plan-editar').click(); ok('sigueBorrador', EP.pasos.some(p => p.Unidad_Manejo === 'U-L73')); $id('ep-cancelar').click(); await pausa(200);
  ok('cancelar', [foto(), EP === null, $id('plan-editar').textContent]);
  // 6. Script viejo, sin edición del plan
  delete S.snap.acciones; pintarPlan(); ok('scriptViejoSinBoton', !$id('plan-editar'));
  cerrarPotreros(); await pausa(200); ok('final', foto());
  return r;
}
function foto() {
  const v = ['menu', 'panel-potreros', 'panel-cambio', 'panel-economia'].filter(p => !$id(p).hidden);
  return [v.join('+') || 'mapa', v.includes('panel-potreros') ? $id('pot-titulo').textContent : '', 'vistas ' + vistas.length, 'hist ' + ((history.state && history.state.vistas) || 0)].filter(Boolean).join(' / ');
}
