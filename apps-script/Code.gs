/**
 * Backend de la app El Albardón sobre la planilla "Albardon_Produccion".
 *
 * Instalación (una sola vez):
 *  1. En la planilla: Extensiones → Apps Script. Pegar este archivo entero en Code.gs y guardar.
 *  2. Elegir la función configurarApp y tocar Ejecutar. Crea las hojas App_Usuarios (códigos de
 *     acceso) y App_Registro (historial de lo que manda la app). AppSheet ignora esas hojas.
 *  3. Implementar → Nueva implementación → tipo "Aplicación web".
 *     Ejecutar como: Yo · Quién tiene acceso: Cualquier persona.
 *     Copiar la URL que termina en /exec y ponerla en js/config.js (API_URL).
 *
 * La app solo puede hacer lo que está programado acá, y solo con un código válido de App_Usuarios.
 */

const HOJA_USUARIOS = 'App_Usuarios';
const HOJA_REGISTRO = 'App_Registro';
const TABLAS = ['Unidades_Manejo', 'Rodeos', 'Personas', 'Pastoreo_Eventos', 'Pastoreo_Plan', 'Pastoreo_Plan_Detalle', 'Requerimientos'];
// Lo que este script sabe guardar: la app muestra solo los botones que puede usar
const ACCIONES = ['cambio_parcela', 'editar_plan', 'editar_pastoreo'];
// Columnas que no viajan al celular
const COLUMNAS_PRIVADAS = { Personas: ['Email', 'Telefono'] };
// Id de la planilla económica (hoja de Google). Vacío = la app no muestra datos en Economía.
// En el repositorio queda vacío; el id va solo en la copia pegada en Apps Script.
const ECONOMIA_ID = '';

// ---------- Entrada ----------

function doGet() {
  return json({ ok: true, app: 'El Albardón', mensaje: 'El backend funciona. La app usa POST.' });
}

function doPost(e) {
  let pedido;
  try {
    pedido = JSON.parse(e.postData.contents);
  } catch (err) {
    return json({ error: 'Pedido mal formado' });
  }
  try {
    const usuario = autenticar(pedido.token);
    if (!usuario) return json({ error: 'Código de acceso no válido', codigo: 'auth' });
    switch (pedido.accion) {
      case 'login': return json({ persona: usuario });
      case 'datos': return json({ datos: leerDatos() });
      case 'enviar': return json(enviar(pedido.ops || [], usuario));
      default: return json({ error: 'Acción desconocida: ' + pedido.accion });
    }
  } catch (err) {
    return json({ error: String((err && err.message) || err) });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Usuarios ----------

function autenticar(codigo) {
  codigo = String(codigo || '').trim().toUpperCase();
  if (!codigo) return null;
  const hoja = SpreadsheetApp.getActive().getSheetByName(HOJA_USUARIOS);
  if (!hoja) throw new Error('Falta la hoja ' + HOJA_USUARIOS + '. Ejecutar configurarApp.');
  const u = leerHoja(hoja).filas.map(f => f.obj)
    .find(r => String(r.Codigo).trim().toUpperCase() === codigo && esSi(r.Activo));
  if (!u) return null;
  const persona = leerHoja(hoja.getParent().getSheetByName('Personas')).filas.map(f => f.obj)
    .find(p => p.ID === u.Persona);
  return { ID: u.Persona, Nombre: persona ? persona.Nombre : u.Persona };
}

/** Ejecutar una vez desde el editor. No pisa nada que ya exista. */
function configurarApp() {
  const ss = SpreadsheetApp.getActive();
  let usuarios = ss.getSheetByName(HOJA_USUARIOS);
  if (!usuarios) {
    usuarios = ss.insertSheet(HOJA_USUARIOS);
    usuarios.appendRow(['Persona', 'Nombre', 'Codigo', 'Activo']);
    const personas = leerHoja(ss.getSheetByName('Personas')).filas.map(f => f.obj);
    for (const p of personas) usuarios.appendRow([p.ID, p.Nombre, codigoNuevo(), 'SI']);
    usuarios.setFrozenRows(1);
  }
  if (!ss.getSheetByName(HOJA_REGISTRO)) {
    const reg = ss.insertSheet(HOJA_REGISTRO);
    reg.appendRow(['op_id', 'recibido', 'persona', 'tipo', 'estado', 'mensaje', 'detalle']);
    reg.setFrozenRows(1);
  }
  Logger.log('Listo. Los códigos de acceso están en la hoja ' + HOJA_USUARIOS + '.');
}

function codigoNuevo() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin O/0 ni I/1
  let c = '';
  for (let i = 0; i < 6; i++) c += letras.charAt(Math.floor(Math.random() * letras.length));
  return c;
}

// ---------- Lectura ----------

function leerDatos() {
  const ss = SpreadsheetApp.getActive();
  const tz = ss.getSpreadsheetTimeZone();
  const tablas = {};
  for (const nombre of TABLAS) {
    const hoja = ss.getSheetByName(nombre);
    if (!hoja) throw new Error('No existe la hoja ' + nombre);
    const privadas = COLUMNAS_PRIVADAS[nombre] || [];
    tablas[nombre] = leerHoja(hoja).filas.map(f => {
      const o = {};
      for (const k in f.obj) {
        if (privadas.indexOf(k) >= 0) continue;
        const v = f.obj[k];
        o[k] = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v;
      }
      return o;
    });
  }
  return { generado: new Date().toISOString(), acciones: ACCIONES, tablas: tablas, economia: leerEconomia() };
}

/** Devuelve { columnas: {nombre: índice}, filas: [{fila, obj}] } sin las filas vacías. */
function leerHoja(hoja) {
  const valores = hoja.getDataRange().getValues();
  const encabezado = valores[0].map(String);
  const columnas = {};
  encabezado.forEach((n, i) => { if (n) columnas[n] = i; });
  const filas = [];
  for (let r = 1; r < valores.length; r++) {
    const fila = valores[r];
    if (fila.every(v => v === '' || v === null)) continue;
    const obj = {};
    encabezado.forEach((n, i) => { if (n) obj[n] = fila[i]; });
    filas.push({ fila: r + 1, obj: obj });
  }
  return { hoja: hoja, columnas: columnas, filas: filas };
}

// ---------- Economía (planilla aparte) ----------

/** Lee la planilla económica. Si falla, avisa en la pantalla Economía y el resto de la app sigue igual. */
function leerEconomia() {
  if (!ECONOMIA_ID) return null;
  try {
    const ss = SpreadsheetApp.openById(ECONOMIA_ID);
    const valores = nombre => {
      const hoja = ss.getSheetByName(nombre);
      if (!hoja) throw new Error('Falta la pestaña "' + nombre + '" en la planilla económica');
      return hoja.getDataRange().getValues();
    };
    return armarEconomia(valores('MB'), valores('Costos Directos'));
  } catch (err) {
    return { error: String((err && err.message) || err) };
  }
}

/**
 * Pasa las pestañas "MB" y "Costos Directos" a datos para la app. No calcula nada: los números son
 * los de la planilla. Busca por el texto de la columna A, así se pueden insertar filas sin romperlo.
 */
function armarEconomia(mb, costos) {
  const txt = v => String(v === null || v === undefined ? '' : v).trim();
  const esNum = v => typeof v === 'number' && isFinite(v);
  const buscar = (filas, re) => filas.findIndex(f => re.test(txt(f[0])));

  const titulo = txt(mb[0][0]);
  const filaSup = mb[buscar(mb, /^superficie ganadera/i)] || [];
  const iInd = buscar(mb, /^indicadores/i);

  const resultado = mb.filter(f => txt(f[0]) && esNum(f[1]) && esNum(f[5]))
    .map(f => ({ concepto: txt(f[0]), pesos: f[1], pesosHa: f[2], usd: f[4], usdHa: f[5] }));
  if (!resultado.length) throw new Error('No se encontraron los resultados en la pestaña "MB"');
  const filaCambio = mb.find(f => txt(f[0]) && esNum(f[1]) && esNum(f[5]));

  const debajo = iInd < 0 ? [] : mb.slice(iInd + 1);
  const indicadores = debajo.filter(f => txt(f[0]) && esNum(f[2]))
    .map(f => ({ nombre: txt(f[0]), valor: f[2], unidad: txt(f[3]) }));
  const notas = debajo.filter(f => txt(f[0]) && f.slice(1).every(v => txt(v) === '')).map(f => txt(f[0]));

  const iEgr = buscar(costos, /^egresos del ciclo/i);
  const iTot = buscar(costos, /^total egresos/i);
  const egresos = iEgr < 0 || iTot < 0 ? [] : costos.slice(iEgr + 1, iTot)
    .filter(f => txt(f[0]) && esNum(f[5]) && !/^(sub)?total/i.test(txt(f[0])))
    .map(f => ({ concepto: txt(f[0]), pesos: f[5] }));

  const iEsc = buscar(costos, /^escenario de precios/i);
  let escenario = '', precios = [];
  if (iEsc >= 0) {
    const bloque = costos.slice(iEsc + 1);
    const uso = bloque.find(f => /^criterio en uso/i.test(txt(f[0])));
    escenario = uso ? txt(uso[3]) : '';
    const encabezado = bloque.find(f => /^par[aá]metro/i.test(txt(f[0]))) || [];
    escenario = encabezado.map(txt).find(t => escenario && t.toLowerCase().indexOf(escenario.toLowerCase()) === 0) || escenario;
    precios = bloque.filter(f => txt(f[0]) && esNum(f[3])).map(f => ({ nombre: txt(f[0]), valor: f[3] }));
  }

  return {
    ciclo: (titulo.match(/ciclo\s+(.+)$/i) || [])[1] || '',
    superficie: esNum(filaSup[1]) ? filaSup[1] : null,
    cambio: filaCambio && esNum(filaCambio[3]) ? filaCambio[3] : null,
    escenario: escenario, precios: precios,
    resultado: resultado, egresos: egresos, indicadores: indicadores, notas: notas,
  };
}

// ---------- Escritura ----------

function enviar(ops, usuario) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActive();
    const registro = ss.getSheetByName(HOJA_REGISTRO);
    if (!registro) throw new Error('Falta la hoja ' + HOJA_REGISTRO + '. Ejecutar configurarApp.');
    const yaHechas = {};
    leerHoja(registro).filas.forEach(f => {
      if (f.obj.estado === 'ok' || f.obj.estado === 'repetida') yaHechas[f.obj.op_id] = true;
    });

    const resultados = ops.map(op => {
      let res;
      if (yaHechas[op.op_id]) res = { estado: 'repetida' };
      else {
        try {
          if (op.tipo === 'cambio_parcela') res = cambioParcela(op, usuario);
          else if (op.tipo === 'editar_plan') res = editarPlan(op);
          else if (op.tipo === 'editar_pastoreo') res = editarPastoreo(op);
          else res = { estado: 'error', mensaje: 'Tipo de cambio desconocido: ' + op.tipo };
        } catch (err) {
          res = { estado: 'error', mensaje: String((err && err.message) || err) };
        }
        registro.appendRow([op.op_id, new Date(), usuario.ID, op.tipo, res.estado, res.mensaje || '', JSON.stringify(op)]);
      }
      res.op_id = op.op_id;
      return res;
    });
    SpreadsheetApp.flush();
    return { resultados: resultados, datos: leerDatos() };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Cambio de parcela: los tres pasos del aviso de AppSheet, juntos.
 *  1. Fecha de salida en el pastoreo abierto.
 *  2. Ejecutado = TRUE en el paso del plan que terminó (solo si era el que tocaba).
 *  3. Pastoreo nuevo, con la salida vacía.
 * Si el pastoreo abierto ya no es el que el celular conocía, no se toca nada (conflicto).
 */
function cambioParcela(op, usuario) {
  const ss = SpreadsheetApp.getActive();
  const tz = ss.getSpreadsheetTimeZone();
  const ev = leerHoja(ss.getSheetByName('Pastoreo_Eventos'));
  const nuevo = op.nuevo_evento || {};
  if (!nuevo.ID || !nuevo.Unidad_Manejo || !op.fecha) return { estado: 'error', mensaje: 'Faltan datos del pastoreo nuevo' };
  if (ev.filas.some(f => f.obj.ID === nuevo.ID)) return { estado: 'repetida' };

  const abiertos = ev.filas.filter(f => f.obj.Rodeo === op.rodeo && f.obj.Fecha_entrada !== '' && f.obj.Fecha_salida === '');
  let cerrar = null;
  if (op.cerrar_evento) {
    cerrar = abiertos.find(f => f.obj.ID === op.cerrar_evento);
    if (!cerrar) {
      return { estado: 'conflicto', mensaje: 'Ese pastoreo ya estaba cerrado en la planilla: alguien registró el cambio antes. Revisá el mapa.' };
    }
  } else if (abiertos.length) {
    return { estado: 'conflicto', mensaje: 'En la planilla había un pastoreo abierto que este celular no conocía. Revisá el mapa.' };
  }

  const fecha = Utilities.parseDate(op.fecha, tz, 'yyyy-MM-dd');
  if (cerrar && cerrar.obj.Fecha_entrada instanceof Date && fecha < cerrar.obj.Fecha_entrada) {
    return { estado: 'error', mensaje: 'La fecha del cambio es anterior a la entrada al potrero actual' };
  }

  // Mediciones cargadas junto con el cambio (opcionales)
  const alSalir = op.al_salir || {};
  const alEntrar = { Altura_entrada_cm: nuevo.Altura_entrada_cm, Forraje_entrada_kgMS_ha: nuevo.Forraje_entrada_kgMS_ha };
  for (const grupo of [alSalir, alEntrar]) {
    for (const k in grupo) {
      const problema = grupo[k] === undefined ? '' : revisarCampo(k, grupo[k]);
      if (problema) return { estado: 'conflicto', mensaje: problema };
    }
  }

  // 1. Cerrar
  if (cerrar) {
    escribir(ev, cerrar.fila, 'Fecha_salida', fecha);
    for (const k in alSalir) if (alSalir[k] !== '') escribir(ev, cerrar.fila, k, alSalir[k]);
  }

  // 2. Plan
  if (op.paso_plan) {
    const det = leerHoja(ss.getSheetByName('Pastoreo_Plan_Detalle'));
    const paso = det.filas.find(f => f.obj.ID === op.paso_plan);
    if (paso && !esSi(paso.obj.Ejecutado)) {
      escribir(det, paso.fila, 'Ejecutado', true);
      if (paso.obj.Fecha_entrada_prev === '' && op.entrada_cerrado) {
        escribir(det, paso.fila, 'Fecha_entrada_prev', Utilities.parseDate(op.entrada_cerrado, tz, 'yyyy-MM-dd'));
      }
      if (paso.obj.Fecha_salida_prev === '') escribir(det, paso.fila, 'Fecha_salida_prev', fecha);
    }
  }

  // 3. Abrir
  const fila = new Array(ev.hoja.getLastColumn()).fill('');
  const valores = {
    ID: nuevo.ID,
    Unidad_Manejo: nuevo.Unidad_Manejo,
    Rodeo: op.rodeo,
    Fecha_entrada: fecha,
    Cabezas: nuevo.Cabezas,
    Peso_prom_kg: nuevo.Peso_prom_kg,
    Altura_entrada_cm: nuevo.Altura_entrada_cm,
    Forraje_entrada_kgMS_ha: nuevo.Forraje_entrada_kgMS_ha,
    Agua_disponible: nuevo.Agua_disponible === true,
    Plan: nuevo.Plan,
    Registrado_por: usuario.ID,
    Observaciones: comoTexto(String(nuevo.Observaciones || '')),
    Desvio_plan: nuevo.Desvio_plan,
    Motivo_desvio: comoTexto(String(nuevo.Motivo_desvio || '')),
  };
  for (const k in valores) {
    if (ev.columnas[k] !== undefined && valores[k] !== undefined && valores[k] !== null) fila[ev.columnas[k]] = valores[k];
  }
  ev.hoja.appendRow(fila);
  return { estado: 'ok' };
}

/**
 * Edición del plan: op.pasos es la secuencia completa de los pasos que faltan, en orden.
 * op.base es cómo los veía el celular antes de editar: si la planilla ya no está así, no se toca nada.
 * Los pasos ya ejecutados no se modifican. Lo que se quita queda guardado en App_Registro.
 * Los datos inválidos vuelven como "conflicto" (y no "error") para que el celular no los reintente.
 */
function editarPlan(op) {
  const ss = SpreadsheetApp.getActive();
  const tz = ss.getSpreadsheetTimeZone();
  const no = mensaje => ({ estado: 'conflicto', mensaje: mensaje });
  const det = leerHoja(ss.getSheetByName('Pastoreo_Plan_Detalle'));
  const delPlan = det.filas.filter(f => f.obj.Plan === op.plan);
  const antes = delPlan.filter(f => !esSi(f.obj.Ejecutado)).sort((a, b) => Number(a.obj.Orden) - Number(b.obj.Orden));
  if (huellaPlan(op.base || [], tz) !== huellaPlan(antes.map(f => f.obj), tz)) {
    return no('El plan cambió en la planilla mientras lo editabas. Miralo de nuevo y repetí la edición.');
  }

  // Revisar todo antes de escribir nada
  const pasos = op.pasos || [];
  if (!pasos.length) return no('El plan no puede quedar sin pasos.');
  const porId = {}, ajenos = {}, vistos = {}, unidades = {};
  antes.forEach(f => { porId[f.obj.ID] = f; });
  det.filas.forEach(f => { if (!porId[f.obj.ID]) ajenos[f.obj.ID] = true; });
  leerHoja(ss.getSheetByName('Unidades_Manejo')).filas.forEach(f => { unidades[f.obj.ID] = true; });
  for (const p of pasos) {
    const d = Number(p.Dias_ocupacion_prev);
    if (!p.ID || vistos[p.ID] || ajenos[p.ID]) return no('Hay un paso repetido en el plan.');
    if (!unidades[p.Unidad_Manejo]) return no('Hay un potrero que no está en la planilla: ' + p.Unidad_Manejo);
    if (!(d >= 1 && d <= 200 && d === Math.floor(d))) return no('Los días de cada paso tienen que ser un número entero, de 1 en adelante.');
    vistos[p.ID] = true;
  }

  // Los pasos que faltan se numeran a continuación del último ejecutado
  let orden = 0;
  delPlan.forEach(f => { if (!porId[f.obj.ID]) orden = Math.max(orden, Number(f.obj.Orden) || 0); });
  const nuevas = [];
  for (const p of pasos) {
    orden++;
    const valores = { Orden: orden, Unidad_Manejo: p.Unidad_Manejo, Dias_ocupacion_prev: Number(p.Dias_ocupacion_prev) };
    const nota = String(p.Notas || '').trim();
    const f = porId[p.ID];
    if (f) {
      for (const k in valores) if (f.obj[k] !== valores[k]) escribir(det, f.fila, k, valores[k]);
      if (textoPlano(f.obj.Notas, tz) !== nota) escribir(det, f.fila, 'Notas', comoTexto(nota));
    } else {
      const fila = new Array(det.hoja.getLastColumn()).fill('');
      Object.assign(valores, { ID: p.ID, Plan: op.plan, Notas: comoTexto(nota) });
      for (const k in valores) if (det.columnas[k] !== undefined) fila[det.columnas[k]] = valores[k];
      nuevas.push(fila);
    }
  }
  nuevas.forEach(fila => det.hoja.appendRow(fila));
  // Se borra al final y de abajo hacia arriba, para no correr las filas que falta tocar
  antes.filter(f => !vistos[f.obj.ID]).map(f => f.fila).sort((a, b) => b - a).forEach(n => det.hoja.deleteRow(n));
  return { estado: 'ok' };
}

/** Resume una lista de pasos para compararla con otra. Tiene que dar lo mismo que huellaPlan de js/app.js. */
function huellaPlan(pasos, tz) {
  return JSON.stringify(pasos.map(p => [p.ID, p.Unidad_Manejo, Number(p.Dias_ocupacion_prev) || 0, textoPlano(p.Notas, tz)]));
}
function textoPlano(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  return String(v === null || v === undefined ? '' : v).trim();
}
/** Que Sheets no convierta una nota en fórmula, fecha o número. */
function comoTexto(t) { return /^[=+\-'\d]/.test(t) ? "'" + t : t; }

/** Datos del pastoreo que se pueden cargar desde la app: [mínimo, máximo] para los números. */
const CAMPOS_PASTOREO = {
  Altura_entrada_cm: [0, 300], Altura_salida_cm: [0, 300],
  Forraje_entrada_kgMS_ha: [0, 30000], Remanente_kgMS_ha: [0, 30000],
  Cabezas: [1, 5000], Peso_prom_kg: [30, 1500],
  Agua_disponible: 'si/no', Observaciones: 'texto',
};
/** Devuelve el problema, o '' si el valor sirve. Vacío siempre sirve: borra el dato. */
function revisarCampo(campo, v) {
  const regla = CAMPOS_PASTOREO[campo];
  if (!regla) return 'Ese dato no se puede cambiar desde la app: ' + campo;
  if (v === '') return '';
  if (regla === 'texto') return typeof v === 'string' ? '' : 'Texto no válido en ' + campo;
  if (regla === 'si/no') return typeof v === 'boolean' ? '' : 'Valor no válido en ' + campo;
  return typeof v === 'number' && v >= regla[0] && v <= regla[1] ? '' : 'Valor fuera de rango en ' + campo + ': ' + v;
}

/**
 * Carga o corrige datos de un pastoreo (alturas, forraje, cabezas…). No toca fechas ni potrero.
 * op.cambios trae solo lo que se cambió y op.base cómo estaba: si otro lo cambió antes, no se pisa.
 */
function editarPastoreo(op) {
  const ss = SpreadsheetApp.getActive();
  const tz = ss.getSpreadsheetTimeZone();
  const no = mensaje => ({ estado: 'conflicto', mensaje: mensaje });
  const ev = leerHoja(ss.getSheetByName('Pastoreo_Eventos'));
  const f = ev.filas.find(x => x.obj.ID === op.evento);
  if (!f) return no('Ese pastoreo ya no está en la planilla.');
  const cambios = op.cambios || {}, base = op.base || {};
  for (const k in cambios) {
    const problema = revisarCampo(k, cambios[k]);
    if (problema) return no(problema);
    const hay = textoPlano(f.obj[k], tz);
    if (hay !== textoPlano(base[k], tz) && hay !== textoPlano(cambios[k], tz)) {
      return no('Alguien ya había cambiado ese dato en la planilla (' + k + '). Miralo de nuevo.');
    }
  }
  for (const k in cambios) escribir(ev, f.fila, k, typeof cambios[k] === 'string' ? comoTexto(cambios[k].trim()) : cambios[k]);
  return { estado: 'ok' };
}

function escribir(tabla, fila, columna, valor) {
  const c = tabla.columnas[columna];
  if (c === undefined) throw new Error('Falta la columna ' + columna + ' en ' + tabla.hoja.getName());
  tabla.hoja.getRange(fila, c + 1).setValue(valor);
}

function esSi(v) {
  return v === true || v === 1 || /^(true|y|yes|si|sí|1)$/i.test(String(v === null || v === undefined ? '' : v).trim());
}

// ---------- Prueba desde el editor ----------

/** Lee los datos como lo haría la app y muestra un resumen en el registro de ejecución. */
function probarLectura() {
  const d = leerDatos();
  for (const t in d.tablas) Logger.log(t + ': ' + d.tablas[t].length + ' filas');
  const abiertos = d.tablas.Pastoreo_Eventos.filter(e => e.Fecha_salida === '');
  Logger.log('Economía: ' + (!d.economia ? 'sin conectar' : d.economia.error ? 'ERROR: ' + d.economia.error
    : 'conectada, ' + d.economia.resultado.length + ' resultados, ciclo ' + d.economia.ciclo));
  Logger.log('Puede guardar: ' + d.acciones.join(', '));
  Logger.log('Pastoreos abiertos: ' + JSON.stringify(abiertos.map(e => e.Unidad_Manejo + ' desde ' + e.Fecha_entrada)));
}
