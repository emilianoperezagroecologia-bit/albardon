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

- 21/12: Apps Script instalado en la planilla (hojas App_Usuarios y App_Registro creadas) e
  implementado como app web con acceso "Cualquier usuario". Lectura real probada: datos correctos.
- 21/12: publicada en **https://emilianoperezagroecologia-bit.github.io/albardon/**
  (repositorio `emilianoperezagroecologia-bit/albardon`, GitHub Pages desde `main` / raíz).

## Falta (en este orden)

1. ~~Instalar en el celular y probar sin señal~~ — hecho 21/12: instalada en el Android de Emiliano, abre en modo avión con mapa y datos.
2. Primer cambio de parcela real desde la app → revisar en la planilla que se grabó bien.
3. Repartir los códigos de App_Usuarios al equipo.
4. Después: próximos módulos (muestreos de forraje, condición corporal, informes).

## Para revisar con Emiliano

- (Resuelto 21/12: Emiliano volvió a tildar el paso 19, Lote 5.2.)

## A futuro

- Usarla con varios productores (asesoramiento privado): pasar a **una sola app para varios campos**
  (cada código de acceso lleva a su campo y su planilla; polígonos del mapa leídos de la planilla).
  Se retoma cuando haya un campo concreto para sumar.

## Economía (22/12)

- Hecha la pantalla (v0.3.0) y la lectura en `Code.gs`, probadas en la computadora con una copia local.
- Conectada el 22/12: la planilla Albardon_Economia (hoja de Google, reemplaza al Excel) se lee desde
  `Code.gs` y Emiliano ya ve la pantalla en el celular.
- Más adelante: cargar gastos y ventas desde el celular.

## Potreros (22/12)

- v0.4.0: sección **Estado de los potreros** y usos de cada lote desde el mapa.
- Decisión de Emiliano: los potreros madre 5 y 6 no aparecen en ninguna lista y no se cuentan sus usos ni
  descansos anteriores a la subdivisión.
- v0.4.1: la app se actualiza sola (antes había que cerrarla y abrirla dos veces, y no avisaba).
- Plan reordenado por Emiliano en la planilla: 5.3 al final (orden 32), 6.2 en el 22, y 10 días para el 6.1 y 4 para el 6.2.
- v0.5.0: sección **Plan de pastoreo** (solo lectura).
- v0.5.1: el botón "atrás" del celular cierra la última vista (ficha → lista → mapa) en vez de salir de la app. Toda vista
  nueva tiene que abrirse con `abrirVista()` y cerrarse con `cerrarVista()`.
- v0.6.0: **editar el plan desde la app**. Necesita la versión nueva de `Code.gs` (acción `editar_plan`) implementada en la
  planilla; mientras tanto el botón no aparece. Probado con `dev/prueba-plan.js`.
- 22/12: script con `editar_plan` implementado en la planilla; el botón *Editar plan* ya aparece en el celular de Emiliano.
  Primera edición real (nota de prueba en el Lote 3) verificada en la planilla: solo cambió eso y la numeración.
- La planilla tenía la zona horaria del Pacífico (App_Registro salía 5 h atrasado). Corregida el 22/12 a São Paulo, GMT-3;
  los dos primeros registros quedaron con la hora vieja. Las fechas de pastoreo no se
  afectaron.
- v0.7.0: **ficha de cada pastoreo** con carga en EV, demanda y mediciones, y carga de esos datos (acción `editar_pastoreo`,
  más las mediciones dentro del cambio de parcela). Cuentas verificadas contra AppSheet: Lote 5.2 145,01 EV, 5,55 EV/ha,
  45% de cosecha. Necesita la versión nueva de `Code.gs`: mientras tanto no aparecen las cuentas ni el botón de carga.
- v0.7.1: en el cambio de parcela, "¿Se siguió el plan?" está siempre a la vista (antes solo si el potrero no era el que
  tocaba), porque también hay desvíos de fecha. Los motivos escritos en "Otro" quedan en la lista. No necesitó cambiar
  `Code.gs`. Prueba: `dev/prueba-desvios.js`. El script con `editar_pastoreo` ya está implementado (22/12, según Emiliano).
