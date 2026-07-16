create table public.mosaic_rooms (
  code text primary key,
  state jsonb not null,
  revision bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint mosaic_rooms_code_format check (code ~ '^[A-Z0-9]{5,8}$'),
  constraint mosaic_rooms_state_object check (jsonb_typeof(state) = 'object')
);

create index mosaic_rooms_expires_at_idx on public.mosaic_rooms (expires_at);

alter table public.mosaic_rooms enable row level security;

create policy mosaic_rooms_read_active
on public.mosaic_rooms
for select
to anon, authenticated
using (expires_at > now());

revoke all on table public.mosaic_rooms from anon, authenticated;
grant select (code, state, revision, updated_at, expires_at)
on table public.mosaic_rooms
to anon, authenticated;

create or replace function public.mosaic_create_room(p_code text, p_state jsonb)
returns table(state jsonb, revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_code text := upper(trim(p_code));
begin
  if normalized_code !~ '^[A-Z0-9]{5,8}$' then
    raise exception 'Invalid room code';
  end if;
  if jsonb_typeof(p_state) <> 'object'
    or upper(coalesce(p_state ->> 'roomCode', '')) <> normalized_code then
    raise exception 'Room state does not match room code';
  end if;
  if pg_column_size(p_state) > 1048576 then
    raise exception 'Room state is too large';
  end if;

  return query
  insert into public.mosaic_rooms as room (code, state)
  values (normalized_code, p_state)
  returning room.state, room.revision;
end;
$$;

create or replace function public.mosaic_save_room(
  p_code text,
  p_expected_revision bigint,
  p_state jsonb
)
returns table(state jsonb, revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_code text := upper(trim(p_code));
begin
  if normalized_code !~ '^[A-Z0-9]{5,8}$' then
    raise exception 'Invalid room code';
  end if;
  if p_expected_revision < 0 then
    raise exception 'Invalid room revision';
  end if;
  if jsonb_typeof(p_state) <> 'object'
    or upper(coalesce(p_state ->> 'roomCode', '')) <> normalized_code then
    raise exception 'Room state does not match room code';
  end if;
  if pg_column_size(p_state) > 1048576 then
    raise exception 'Room state is too large';
  end if;

  return query
  update public.mosaic_rooms as room
  set state = p_state,
      revision = room.revision + 1,
      updated_at = now(),
      expires_at = now() + interval '24 hours'
  where room.code = normalized_code
    and room.revision = p_expected_revision
    and room.expires_at > now()
  returning room.state, room.revision;
end;
$$;

revoke all on function public.mosaic_create_room(text, jsonb) from public;
revoke all on function public.mosaic_save_room(text, bigint, jsonb) from public;
grant execute on function public.mosaic_create_room(text, jsonb) to anon, authenticated;
grant execute on function public.mosaic_save_room(text, bigint, jsonb) to anon, authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'mosaic_rooms'
  ) then
    alter publication supabase_realtime add table public.mosaic_rooms;
  end if;
end
$$;
