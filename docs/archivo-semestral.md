# Archivo semestral de evidencias

Cada seis meses las fotos de evidencia se pasan a informes mensuales archivados. Así la app no
acumula fotos originales sin límite y cada mes queda documentado en Auditoría.

## Cuándo

- Los semestres son enero a junio y julio a diciembre.
- Cuando empieza un semestre nuevo, administración y auditoría ven un aviso: un punto en el menú
  de Auditoría y un cartel en Inicio y en Auditoría. Lo muestra la app; no hay tareas programadas.
- El archivo lo inicia una persona desde **Auditoría → Informes archivados → Archivar semestre**.
- Si después se carga una foto con fecha de un mes ya archivado, el aviso vuelve a aparecer. Al
  archivar de nuevo, esa foto se suma al informe del mes.

## Qué hace, mes por mes

1. Guarda una copia reducida de cada foto (1280 px de lado mayor, JPEG calidad 0,8) en el bucket
   privado `archivo-evidencias`, en `AAAA-MM/<id de la foto>.jpg`.
2. Guarda el informe del mes en `photo_archives`: el resumen por cooperativa, los espacios con sus
   controles, las observaciones, el análisis de Migue de cada foto y la lista de fotos archivadas.
   Este resumen queda congelado.
3. Comprueba que el informe quedó guardado y recién entonces borra las fotos originales: las filas
   de `maintenance_photos` (con su análisis de Migue y su cola) y los archivos de `maintenance-photos`.

Los registros de control y las observaciones no se borran. Si el proceso se corta (por ejemplo, si
se cierra la pestaña), volver a archivar retoma donde quedó: lo que ya se copió no se copia de nuevo
y no se borra nada que no esté en el informe.

## Galería

En Auditoría, **Informes archivados** muestra una tarjeta por mes. Al abrir una tarjeta se ven:

- el resumen por cooperativa;
- las fotos agrupadas por espacio, con el puntaje de Migue;
- el visor de cada foto;
- **Descargar PDF**, que genera el informe con el resumen, las observaciones y el book de fotos. El
  PDF se puede pedir para todas las cooperativas o para una sola.

El PDF se arma en el momento con lo archivado. Por eso no ocupa lugar extra.

Solo administración y auditoría pueden ver y archivar (políticas RLS de `supabase/photo_archives.sql`).
Desde la app no se pueden borrar informes archivados.

## Instalación

Ejecutar `supabase/photo_archives.sql` una vez en la base. Es aditivo y se puede volver a ejecutar.

Antes del primer archivo conviene tener un respaldo de las fotos. Hay uno completo del 11/12/2026,
fuera del repositorio.
