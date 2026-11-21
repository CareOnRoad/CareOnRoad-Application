-- Repairs the reservation overlap guard on environments where migration 035
-- was recorded as applied but its `create extension btree_gist` and
-- `add constraint assignments_reservation_no_overlap` never took effect.
--
-- Why this is a separate file instead of an edit to 035:
--   migration 035 is already recorded in `supabase_migrations.schema_migrations`
--   on hosted/dev, so editing it would never re-run. A new migration is the
--   only way to reach an environment that is already past 035.
--
-- Both statements are idempotent:
--   - `create extension if not exists` is a no-op when btree_gist is present.
--   - the constraint is only added when it is absent, and it is validated
--     against existing rows, so overlapping reservations would fail the apply
--     instead of being silently accepted.
--
-- `btree_gist` is required because the exclusion constraint compares
-- `mechanic_id` with `=`, which GiST does not support for `uuid` on its own.

create extension if not exists btree_gist;

do $$
begin
  if not exists (
    select 1
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'assignments'
      and k.conname = 'assignments_reservation_no_overlap'
  ) then
    alter table assignments
      add constraint assignments_reservation_no_overlap exclude using gist (
        mechanic_id with =,
        tstzrange(reservation_start_at, reservation_end_at, '[)') with &&
      ) where (reservation_start_at is not null and status in
        ('accepted', 'en_route', 'on_site', 'diagnosis', 'quoted', 'awaiting_payment', 'in_progress'));
  end if;
end;
$$;
