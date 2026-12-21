# App El Albardón — estado del trabajo

Última sesión: 21/12/2026. Módulo 1 en construcción: **mapa + cambio de parcela**.

## Decisiones tomadas

- App web instalable en el celular (PWA), **funciona sin señal**: guarda en el celular y envía al sincronizar.
- Base de datos: la misma Hoja de Google `Albardon_Produccion` (id `1hZFD8DCU7HgVI5wDA_gKtx2dXcTmI6l-X4Gq56gaYyA`).
- "Servidor" gratis: **Google Apps Script** pegado en la planilla, implementado como app web.
- Alojamiento gratis: **GitHub Pages**. Cuenta creada: `emilianoperezagroecologia-bit` (con la cuenta de Google).
- Varios usuarios: cada persona entra con un código (hoja nueva `App_Usuarios`, que AppSheet ignora).
- AppSheet sigue en uso hasta que la app nueva lo reemplace. Las fórmulas a reimplementar están en
  `Mi unidad\01_El Albardón\APP SHEET\Documentacion_app_CE_El_Albardon.md`.
- El código vive acá (fuera de Google Drive, porque Drive y git se pisan). Respaldo: GitHub.

## Hecho

- `index.html` — estructura de pantallas (mapa, tarjeta del rodeo, panel de cambio de parcela, ingreso).
- `css/app.css` — estilos, pensado para celular.
- `js/config.js` — `API_URL` vacía = modo prueba con datos locales.
- `js/capas.js` — polígonos de los 18 lotes y 14 sectores del ensayo 7.1, generados del KML.
- `dev/demo-snapshot.json` — copia de prueba de la planilla al 21/12 (NO se sube a GitHub).

## Falta (en este orden)

1. `js/app.js` — lógica: mapa (potrero ocupado pintado en rojo, próximo en celeste, ensayo, "estás en…"
   con GPS), tarjeta del rodeo, cambio de parcela en 3 pasos automáticos con desvío del plan,
   dictado y lectura en voz alta, cola de envíos sin señal y sincronización.
2. `sw.js` + `manifest.webmanifest` + íconos — instalación y funcionamiento sin señal.
3. `apps-script/Code.gs` — lee las tablas y aplica los cambios con control de conflictos
   (si dos personas cargan el mismo cambio sin señal).
4. `dev/servir.ps1` — servidor local para probar en la computadora.
5. Probar todo en modo prueba; después pegar el Apps Script en la planilla y publicar en GitHub.

## Para revisar con Emiliano

- En la descarga de la planilla del 21/12 (tarde), el **paso 19 del plan (Lote 5.2) figura sin tildar**;
  a la mañana estaba tildado. Si quedó así, el plan cree que el 5.2 está pendiente.
