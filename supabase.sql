-- Rode este script UMA vez no Supabase: SQL Editor > New query > Run.
create table if not exists public.records (
  id         text        not null,
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  store      text        not null,
  data       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null,
  deleted    boolean     not null default false,
  synced_at  timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists records_pull_idx on public.records (user_id, synced_at);

alter table public.records enable row level security;
drop policy if exists "somente o dono" on public.records;
create policy "somente o dono" on public.records
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Regra "último a editar vence": ignora versões mais antigas que a já salva
-- e carimba o horário do servidor usado na sincronização.
create or replace function public.records_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at <= old.updated_at then return null; end if;
  end if;
  new.synced_at := now();
  return new;
end $$;
drop trigger if exists records_guard on public.records;
create trigger records_guard before insert or update on public.records
  for each row execute function public.records_guard();

-- Permissões para o app (necessárias quando "Grant API access to new tables" não foi marcado)
grant usage on schema public to authenticated;
grant select, insert, update on public.records to authenticated;
