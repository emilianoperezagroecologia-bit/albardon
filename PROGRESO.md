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

- Módulo 1 completo y probado en modo prueba (computadora, tamaño celular): mapa con potrero ocupado
  en rojo y próximo en celeste, ensayo 7.1, ubicación; cambio de parcela con plan, desvío, resumen,
  voz y cola sin señal. Ver README.md.
- `apps-script/Code.gs` escrito; sintaxis verificada, todavía NO probado contra la planilla real.
- El modo sin señal (`sw.js`) no se pudo probar en el navegador interno (no admite service workers):
  probarlo en el celular cuando esté publicado.

## Falta (en este orden)

1. Emiliano: pegar Code.gs en la planilla, ejecutar `configurarApp`, implementar como app web.
2. Poner la URL en `js/config.js`; probar primero solo lectura contra la planilla real.
3. Crear el repositorio en GitHub, subir, activar Pages.
4. Instalar en el celular y probar sin señal (modo avión).
5. Después: próximos módulos (muestreos de forraje, condición corporal, informes).

## Para revisar con Emiliano

- En la descarga de la planilla del 21/12 (tarde), el **paso 19 del plan (Lote 5.2) figura sin tildar**;
  a la mañana estaba tildado. Si quedó así, el plan cree que el 5.2 está pendiente.
