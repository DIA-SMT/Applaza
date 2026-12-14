-- Archivo semestral de evidencias fotográficas.
--
-- Cada seis meses (al terminar enero-junio y julio-diciembre) la app avisa a administración y
-- auditoría que hay fotos para archivar. Al archivar un mes, la app:
--   1. guarda una copia reducida de cada foto en el bucket privado "archivo-evidencias";
--   2. guarda en photo_archives el informe del mes (resumen por cooperativa, controles,
--      observaciones, puntajes de Migue y la lista de fotos archivadas);
--   3. recién entonces borra las fotos originales (maintenance_photos y bucket maintenance-photos).
-- Los registros de control y las observaciones no se borran.
--
-- MIGRACIÓN ADITIVA: solo crea una tabla, un bucket y políticas nuevas. Seguro de volver a ejecutar.
-- Reversión (borra los informes archivados; las fotos originales ya borradas no vuelven):
--   drop table if exists public.photo_archives;
--   delete from storage.objects where bucket_id = 'archivo-evidencias';
--   delete from storage.buckets where id = 'archivo-evidencias';

create table if not exists public.photo_archives (
  period_month date primary key check (extract(day from period_month) = 1),
  -- Resumen congelado del mes: cooperativas, espacios, controles y observaciones.
  summary jsonb not null,
  -- Fotos archivadas: ruta de la copia reducida, espacio, cooperativa, tipo, fecha y Migue.
  photos jsonb not null default '[]'::jsonb,
  photo_count integer not null default 0,
  archived_bytes bigint not null default 0,
  original_bytes bigint not null default 0,
  cover_path text,
  archived_by uuid references auth.users(id) on delete set null,
  archived_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.photo_archives enable row level security;

drop policy if exists "Audit read photo archives" on public.photo_archives;
create policy "Audit read photo archives" on public.photo_archives
for select to authenticated
using (public.current_user_role()::text in ('admin','auditor'));

drop policy if exists "Audit insert photo archives" on public.photo_archives;
create policy "Audit insert photo archives" on public.photo_archives
for insert to authenticated
with check (public.current_user_role()::text in ('admin','auditor'));

-- Se actualiza solo para sumar fotos cargadas tarde a un mes ya archivado.
drop policy if exists "Audit update photo archives" on public.photo_archives;
create policy "Audit update photo archives" on public.photo_archives
for update to authenticated
using (public.current_user_role()::text in ('admin','auditor'))
with check (public.current_user_role()::text in ('admin','auditor'));
-- Sin política de borrado: un informe archivado no se puede borrar desde la app.

-- Bucket privado: las copias se ven con enlaces firmados temporales.
insert into storage.buckets (id, name, public)
values ('archivo-evidencias', 'archivo-evidencias', false)
on conflict (id) do update set public = false;

drop policy if exists "Audit read archived evidence" on storage.objects;
create policy "Audit read archived evidence" on storage.objects
for select to authenticated
using (bucket_id = 'archivo-evidencias' and public.current_user_role()::text in ('admin','auditor'));

drop policy if exists "Audit upload archived evidence" on storage.objects;
create policy "Audit upload archived evidence" on storage.objects
for insert to authenticated
with check (bucket_id = 'archivo-evidencias' and public.current_user_role()::text in ('admin','auditor'));

-- Necesaria para reintentar un archivo interrumpido (vuelve a subir la misma copia).
drop policy if exists "Audit replace archived evidence" on storage.objects;
create policy "Audit replace archived evidence" on storage.objects
for update to authenticated
using (bucket_id = 'archivo-evidencias' and public.current_user_role()::text in ('admin','auditor'))
with check (bucket_id = 'archivo-evidencias' and public.current_user_role()::text in ('admin','auditor'));
