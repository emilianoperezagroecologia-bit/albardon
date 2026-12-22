// Prueba de los desvíos del plan en el cambio de parcela. Cargar antes prueba-plan.js y prueba-usos.js.
// En la consola: await probarDesvios()
async function probarDesvios() {
  const r = {};
  const elegir = (id, v) => { $id(id).value = v; $id(id).onchange(); };
  const boton = v => document.querySelector(`#cp-desvio-op [data-v="${v}"]`);
  const marcado = () => { const b = document.querySelector('#cp-desvio-op [aria-pressed=true]'); return b ? b.dataset.v : ''; };
  const ultimo = () => { const id = modelo(S.snap).actual.ID; return ['Unidad_Manejo', 'Desvio_plan', 'Motivo_desvio'].map(c => celda(id, c)).join(' / '); };
  const guardarCP = async () => { $id('cp-seguir').click(); const t = [...document.querySelectorAll('#cp-cuerpo .desvio')].map(e => e.textContent).join(); $id('cp-guardar').click(); await pausa(250); return t; };
  await prepararPrueba();
  abrirCambio(); r.porDefecto = [marcado(), $id('cp-motivos').hidden, $id('cp-desvio').hidden];
  r.guardaSegunPlan = [await guardarCP(), ultimo()];

  await prepararPrueba(); // mismo potrero que el plan, pero con un desvío
  abrirCambio(); boton('Fuerza mayor').click(); r.motivos = [...$id('cp-motivo').options].map(o => o.textContent);
  elegir('cp-motivo', 'Bebida rota'); r.mismoPotreroConDesvio = [await guardarCP(), ultimo()];
  r.pasoTildado = F.hojas.Pastoreo_Plan_Detalle.filas.find(f => f[0] === 'PD-20').includes(true);

  await prepararPrueba(); // otro potrero
  abrirCambio(); elegir('cp-unidad', 'U-L62'); r.otroPotrero = [marcado(), boton('Según plan').disabled, $id('cp-plan').textContent];
  $id('cp-seguir').click(); r.pideDesvio = $id('cp-error').textContent;
  boton('Decisión de manejo').click(); elegir('cp-motivo', 'otro'); $id('cp-seguir').click(); r.pideTexto = $id('cp-error').textContent;
  r.casilleroOtro = !$id('cp-motivo-otro').hidden;
  elegir('cp-motivo-otro', 'Visita de la facultad'); $id('cp-seguir').click(); $id('cp-volver').click(); await pausa(200);
  r.volverConserva = [marcado(), $id('cp-motivo').value, $id('cp-motivo-otro').value, !$id('cp-motivo-otro').hidden];
  elegir('cp-unidad', 'U-L3'); r.vuelveAlDelPlan = [marcado(), $id('cp-motivo').value, $id('cp-motivos').hidden];
  elegir('cp-unidad', 'U-L62'); boton('Decisión de manejo').click(); elegir('cp-motivo', 'otro'); elegir('cp-motivo-otro', 'Visita de la facultad');
  r.guardaOtro = [await guardarCP(), ultimo()];

  // El motivo nuevo queda en la lista, y escrito de otra forma no se duplica
  abrirCambio(); boton('Fuerza mayor').click(); r.quedaEnLista = [...$id('cp-motivo').options].map(o => o.textContent).slice(-2);
  elegir('cp-motivo', 'otro'); elegir('cp-motivo-otro', 'bebida ROTA'); r.sinDuplicar = [await guardarCP(), ultimo()];
  abrirDesdeMapa('U-L62', modelo(S.snap).usos.get('U-L62').at(-1).ID); r.ficha = textoPanel().match(/Plan \| .*? \| CARGA/i)[0]; cerrarPotreros(); await pausa(200);

  S.snap.tablas.Pastoreo_Plan[0].Estado = 'Cerrado'; abrirCambio(); elegir('cp-unidad', 'U-L1'); r.sinPlan = [$id('cp-desvio').hidden, desvioCargado()]; cerrarCambio(); await pausa(200);
  r.final = [foto(), S.pend.length, S.conf.length];
  return r;
}
