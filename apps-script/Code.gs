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
const TABLAS = ['Unidades_Manejo', 'Rodeos', 'Personas', 'Pastoreo_Eventos', 'Pastoreo_Plan', 'Pastoreo_Plan_Detalle'];
// Columnas que no viajan al celular
const COLUMNAS_PRIVADAS = { Personas: ['Email', 'Telefono'] };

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
  return { generado: new Date().toISOString(), tablas: tablas };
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

  // 1. Cerrar
  if (cerrar) escribir(ev, cerrar.fila, 'Fecha_salida', fecha);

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
    Agua_disponible: nuevo.Agua_disponible === true,
    Plan: nuevo.Plan,
    Registrado_por: usuario.ID,
    Observaciones: nuevo.Observaciones,
    Desvio_plan: nuevo.Desvio_plan,
    Motivo_desvio: nuevo.Motivo_desvio,
  };
  for (const k in valores) {
    if (ev.columnas[k] !== undefined && valores[k] !== undefined && valores[k] !== null) fila[ev.columnas[k]] = valores[k];
  }
  ev.hoja.appendRow(fila);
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
  Logger.log('Pastoreos abiertos: ' + JSON.stringify(abiertos.map(e => e.Unidad_Manejo + ' desde ' + e.Fecha_entrada)));
}
