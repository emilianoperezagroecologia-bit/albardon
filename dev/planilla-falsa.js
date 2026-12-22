// Imita lo mínimo de Google Sheets y Apps Script para probar apps-script/Code.gs en el navegador,
// con los datos de dev/demo-snapshot.json y sin tocar la planilla real. Uso: ver README.
async function montarPlanillaFalsa(snap) {
  const aFecha = v => (/^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T00:00:00') : v);
  const hojas = {};
  const crear = (nombre, filas) => {
    const hoja = {
      filas,
      getName: () => nombre,
      getParent: () => ss,
      getLastColumn: () => filas[0].length,
      getDataRange: () => ({ getValues: () => filas.map(f => f.slice()) }),
      getRange: (f, c) => ({ setValue: v => { filas[f - 1][c - 1] = typeof v === 'string' ? v.replace(/^'/, '') : v; } }),
      appendRow: fila => { filas.push(fila.map(v => (typeof v === 'string' ? v.replace(/^'/, '') : v))); },
      deleteRow: n => { filas.splice(n - 1, 1); },
    };
    hojas[nombre] = hoja;
    return hoja;
  };
  const ss = { getSheetByName: n => hojas[n] || null, getSpreadsheetTimeZone: () => 'local' };
  for (const [nombre, objs] of Object.entries(snap.tablas)) {
    const columnas = [...new Set(objs.flatMap(o => Object.keys(o)))];
    crear(nombre, [columnas, ...objs.map(o => columnas.map(c => aFecha(o[c] ?? '')))]);
  }
  crear('App_Usuarios', [['Persona', 'Nombre', 'Codigo', 'Activo'], [snap.tablas.Personas[0].ID, 'Prueba', 'PRUEBA', 'SI']]);
  crear('App_Registro', [['op_id', 'recibido', 'persona', 'tipo', 'estado', 'mensaje', 'detalle']]);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const entorno = {
    SpreadsheetApp: { getActive: () => ss, flush() {} },
    Utilities: { formatDate: iso, parseDate: t => new Date(t + 'T00:00:00') },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ texto: t, setMimeType() { return this; } }) },
    Logger: { log: console.log },
  };
  const codigo = await (await fetch('apps-script/Code.gs', { cache: 'no-store' })).text();
  const doPost = new Function(...Object.keys(entorno), codigo + '\nreturn doPost;')(...Object.values(entorno));
  return { hojas, pedir: cuerpo => JSON.parse(doPost({ postData: { contents: JSON.stringify(cuerpo) } }).texto) };
}
