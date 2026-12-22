# App El Albardón

App para el celular de la Chacra Experimental El Albardón (MDA, Rauch). Usa como base de datos la
Hoja de Google **Albardon_Produccion**, la misma que AppSheet, así que las dos apps pueden convivir.

- **Funciona sin señal.** Lo que se carga en el campo queda guardado en el celular y se manda a la
  planilla al sincronizar (botón de arriba a la derecha, o solo cuando vuelve la conexión).
- **Varios usuarios.** Cada persona entra con su código de la hoja `App_Usuarios`.
- **Sin costos.** La app se aloja en GitHub Pages; el "servidor" es un Apps Script dentro de la planilla.

## Qué hace (versión 0.1)

- **Mapa** con imagen satelital, los lotes y el ensayo 7.1. El potrero con vacas se pinta de rojo y el
  próximo según el plan, de celeste punteado. Tocando un lote: días de ocupación o de descanso y su
  próximo paso en el plan.
- **Usos de cada potrero:** al tocar un lote en el mapa se ven sus últimos tres usos y un botón para verlos
  todos, con días, cabezas, descanso previo, mediciones, desvíos y observaciones.
- **Ficha de cada pastoreo** (tocando un uso): carga en EV y EV/ha, demanda y consumo de forraje, raciones, eficiencia de
  cosecha, alturas y remanente, con las mismas fórmulas que AppSheet (hoja Requerimientos). Desde ahí se cargan o
  corrigen alturas, forraje, remanente, cabezas, peso, agua y observaciones. Las alturas y el forraje también se
  pueden cargar en el cambio de parcela. Las fechas y el potrero de un pastoreo se corrigen en la planilla.
- **Estado de los potreros** (botón *Potreros* o menú ☰): ocupados y en descanso, del que más descansó al
  que menos, con la próxima entrada según el plan. Los potreros madre (5 y 6, ya subdivididos) no se
  muestran, y los usos de las subdivisiones cuentan desde que existen como tales.
- **Plan de pastoreo** (botón *Plan* o menú ☰): dónde están ahora, los pasos que faltan con fechas, días y
  descanso de cada potrero al entrar, y los pasos ya hechos. Con *Editar plan* se cambian el orden, los días, el
  potrero y las notas, y se agregan o quitan pasos (también sin señal). Si la planilla cambió mientras tanto, no se
  pisa nada y la app avisa. El botón aparece solo si el script de la planilla ya sabe guardar el plan.
- **Mi ubicación** (◎): punto azul y aviso de en qué lote y en qué sector del ensayo estás.
  El GPS funciona sin señal de celular. La imagen satelital se ve sin señal solo en las zonas que ya
  se miraron con conexión: conviene recorrer el mapa en el casco antes de salir.
- **Cambio de parcela**: hace en un solo paso lo que en AppSheet eran tres (cerrar el pastoreo, tildar
  el paso del plan, abrir el nuevo). Si el potrero elegido no es el que toca según el plan, pide si es
  por fuerza mayor o por decisión de manejo, y el motivo. Antes de guardar muestra un resumen que se
  puede escuchar en voz alta. Observaciones con dictado.

- **Economía** (menú ☰): resultado del ciclo, detalle de costos, indicadores y precios usados, en US$/ha,
  $/ha o $ total. Es solo consulta: los números salen de otra planilla de Google, y la app no los
  recalcula. También se ve sin señal, con los datos de la última sincronización.

## Cómo está armada

| Archivo | Qué es |
|---|---|
| `index.html`, `css/app.css` | Pantallas |
| `js/app.js` | Lógica: cálculos del plan, mapa, cambio de parcela, sincronización |
| `js/capas.js` | Polígonos de lotes y ensayo (generados del KML de la app de AppSheet) |
| `js/config.js` | Dirección del Apps Script. Vacía = modo prueba con datos locales |
| `sw.js`, `manifest.webmanifest`, `icons/` | Instalación en el celular y funcionamiento sin señal |
| `apps-script/Code.gs` | El "servidor": se pega en la planilla |
| `dev/servir.ps1` | Servidor para probar en la computadora (`http://localhost:8123/`) |
| `dev/demo-snapshot.json` | Copia de prueba de la planilla. No se sube a GitHub |

Los cálculos replican las columnas virtuales de AppSheet documentadas en
`Mi unidad\01_El Albardón\APP SHEET\Documentacion_app_CE_El_Albardon.md` (sección 5, plan que se
reproyecta solo).

### Reglas del cambio de parcela

- Se tilda **Ejecutado** solo en el paso del plan del potrero que se deja, y solo si era el primer
  paso pendiente. Si las vacas estaban fuera del plan, no se tilda nada.
- El potrero sugerido es el siguiente paso pendiente del plan. Elegir otro = desvío
  (`Desvio_plan` y `Motivo_desvio` en Pastoreo_Eventos).
- `Peso_prom_kg` del pastoreo nuevo se toma de Rodeos.
- **Conflictos:** si al sincronizar el pastoreo que se quería cerrar ya está cerrado en la planilla
  (otra persona cargó el cambio), no se escribe nada y la app avisa.
- Todo lo que llega de la app queda anotado en la hoja `App_Registro`.

### Planilla económica

- `Code.gs` la abre por su id (`ECONOMIA_ID`) y lee las pestañas `MB` y `Costos Directos`. Busca por el
  texto de la columna A: se pueden insertar filas, pero no cambiar los títulos de los bloques.
- En este repositorio `ECONOMIA_ID` queda vacío. El id real está en `dev/economia-id.txt` (no se sube) y
  va solo en la copia pegada en Apps Script.
- Si esa planilla falla, el aviso aparece en la pantalla Economía y el resto de la app sigue igual.

## Instalación

1. **Apps Script.** En la planilla: Extensiones → Apps Script. Pegar `apps-script/Code.gs`, guardar.
   Ejecutar `configurarApp` (pide permisos la primera vez). Después: Implementar → Nueva
   implementación → Aplicación web · Ejecutar como: Yo · Acceso: Cualquier persona. Copiar la URL /exec.
2. **Config.** Pegar esa URL en `js/config.js` (`API_URL`).
3. **GitHub Pages.** Subir esta carpeta a un repositorio público y activar Pages (rama `main`, carpeta raíz).
4. **Celular.** Abrir la dirección de Pages en Chrome → menú → *Instalar app*.

Cada vez que se cambie `Code.gs`: Implementar → Gestionar implementaciones → editar → Versión nueva
(así la URL no cambia).

Cada vez que se cambie la app hay que subir `CONFIG.VERSION` en `js/config.js` **y** `APP` en `sw.js`: sin eso los
celulares no reciben el cambio. Con señal, la app busca versiones nuevas al abrir, al volver a ella y al tocar
*Sincronizar*; baja la versión completa y se recarga sola cuando no hay ningún panel abierto.

## Pruebas contra la planilla falsa

Con `dev\servir.ps1` andando, abrir http://localhost:8123/, cargar `dev/prueba-plan.js` y ejecutar en la consola
`await probarPlan()`; después cargar `dev/prueba-usos.js` y ejecutar `await probarUsos()`, y lo mismo con `dev/prueba-desvios.js` y `await probarDesvios()`. Corren `Code.gs` sobre una planilla falsa (`dev/planilla-falsa.js`), sin tocar la real.
