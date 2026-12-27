-- Horta Brava — backend de contas e progresso na nuvem (Supabase / Postgres)
-- Isolado de qualquer outro app do mesmo projeto: esquema próprio `hortabrava`
-- (não exposto pela API) e funções RPC públicas com prefixo `hb_`.
-- Não usa o Supabase Auth: contas por apelido + senha (bcrypt via pgcrypto),
-- sessões por token aleatório (guardado só como hash SHA-256).
-- Requer a extensão pgcrypto no esquema `extensions` (padrão do Supabase).

create schema if not exists hortabrava;
revoke all on schema hortabrava from public, anon, authenticated;

create table if not exists hortabrava.players (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  display_name text not null,
  avatar int not null default 0,
  pass_hash text not null,
  progress jsonb not null default '{}'::jsonb,
  stars int not null default 0,
  levels_done int not null default 0,
  survival_best int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists hortabrava.sessions (
  token_hash text primary key,
  player_id uuid not null references hortabrava.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '180 days'
);
create index if not exists sessions_player_id_idx on hortabrava.sessions(player_id);
create table if not exists hortabrava.login_failures (
  username text not null,
  at timestamptz not null default now()
);
create index if not exists login_failures_username_at_idx on hortabrava.login_failures(username, at);
alter table hortabrava.players enable row level security;
alter table hortabrava.sessions enable row level security;
alter table hortabrava.login_failures enable row level security;

-- ---------- helpers privados ----------
create or replace function hortabrava._hash(t text) returns text language sql immutable set search_path = '' as
$$ select encode(extensions.digest(t, 'sha256'), 'hex') $$;

create or replace function hortabrava._new_session(pid uuid) returns text language plpgsql set search_path = '' as $$
declare tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from hortabrava.sessions where player_id = pid and expires_at < now();
  insert into hortabrava.sessions(token_hash, player_id) values (hortabrava._hash(tok), pid);
  return tok;
end $$;

create or replace function hortabrava._player_by_token(p_token text) returns uuid language sql stable set search_path = '' as $$
  select s.player_id from hortabrava.sessions s
  where s.token_hash = hortabrava._hash(coalesce(p_token,'')) and s.expires_at > now()
$$;

create or replace function hortabrava._player_json(pid uuid, with_progress boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'displayName', p.display_name, 'avatar', p.avatar,
    'stars', p.stars, 'levelsDone', p.levels_done, 'survivalBest', p.survival_best, 'updatedAt', p.updated_at)
    || case when with_progress then jsonb_build_object('progress', p.progress) else '{}'::jsonb end
  from hortabrava.players p where p.id = pid
$$;

-- ---------- API pública (POST /rest/v1/rpc/<nome>) ----------
create or replace function public.hb_register(p_username text, p_password text, p_display_name text, p_avatar int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u text := lower(trim(coalesce(p_username,''))); d text := trim(coalesce(p_display_name,'')); pid uuid;
begin
  if u !~ '^[a-z0-9_.-]{3,20}$' then raise exception 'hb:usuario_invalido'; end if;
  if length(coalesce(p_password,'')) < 4 or length(p_password) > 72 then raise exception 'hb:senha_invalida'; end if;
  if d = '' then d := u; end if;
  d := left(d, 20);
  if exists (select 1 from hortabrava.players where username = u) then raise exception 'hb:usuario_existe'; end if;
  insert into hortabrava.players(username, display_name, avatar, pass_hash)
  values (u, d, greatest(0, least(coalesce(p_avatar,0), 31)), extensions.crypt(p_password, extensions.gen_salt('bf', 8)))
  returning id into pid;
  return jsonb_build_object('token', hortabrava._new_session(pid), 'player', hortabrava._player_json(pid, true));
end $$;

create or replace function public.hb_login(p_username text, p_password text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u text := lower(trim(coalesce(p_username,''))); r record;
begin
  delete from hortabrava.login_failures where at < now() - interval '1 day';
  if (select count(*) from hortabrava.login_failures where username = u and at > now() - interval '10 minutes') >= 8 then
    raise exception 'hb:muitas_tentativas';
  end if;
  select id, pass_hash into r from hortabrava.players where username = u;
  if r.id is null or r.pass_hash <> extensions.crypt(coalesce(p_password,''), r.pass_hash) then
    insert into hortabrava.login_failures(username) values (u);
    raise exception 'hb:login_invalido';
  end if;
  return jsonb_build_object('token', hortabrava._new_session(r.id), 'player', hortabrava._player_json(r.id, true));
end $$;

create or replace function public.hb_me(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare pid uuid := hortabrava._player_by_token(p_token);
begin
  if pid is null then raise exception 'hb:sessao_invalida'; end if;
  return hortabrava._player_json(pid, true);
end $$;

create or replace function public.hb_logout(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from hortabrava.sessions where token_hash = hortabrava._hash(coalesce(p_token,''))
$$;

create or replace function public.hb_save_progress(p_token text, p_progress jsonb, p_display_name text default null, p_avatar int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare pid uuid := hortabrava._player_by_token(p_token); st int := 0; lv int := 0; sb int := 0;
begin
  if pid is null then raise exception 'hb:sessao_invalida'; end if;
  if p_progress is null or jsonb_typeof(p_progress) <> 'object' or length(p_progress::text) > 32768 then
    raise exception 'hb:progresso_invalido';
  end if;
  if jsonb_typeof(p_progress->'completed') = 'object' then
    select coalesce(sum(least(greatest(case when jsonb_typeof(value)='number' then value::text::numeric else 0 end,0),3)),0)::int, count(*)::int
      into st, lv from jsonb_each(p_progress->'completed');
  end if;
  if jsonb_typeof(p_progress->'survivalBest') = 'number' then
    sb := least(greatest((p_progress->>'survivalBest')::numeric, 0), 100000)::int;
  end if;
  update hortabrava.players set progress = p_progress, stars = st, levels_done = lv, survival_best = sb,
    display_name = coalesce(nullif(left(trim(p_display_name),20),''), display_name),
    avatar = case when p_avatar is null then avatar else greatest(0, least(p_avatar, 31)) end,
    updated_at = now()
  where id = pid;
  return hortabrava._player_json(pid, false);
end $$;

create or replace function public.hb_leaderboard(p_limit int default 50)
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('username', username, 'displayName', display_name, 'avatar', avatar,
      'stars', stars, 'levelsDone', levels_done, 'survivalBest', survival_best)
      order by stars desc, survival_best desc, levels_done desc, created_at), '[]'::jsonb)
  from (select * from hortabrava.players order by stars desc, survival_best desc, levels_done desc, created_at
        limit greatest(1, least(coalesce(p_limit,50), 100))) x
$$;

create or replace function public.hb_delete_account(p_token text, p_password text)
returns void language plpgsql security definer set search_path = '' as $$
declare pid uuid := hortabrava._player_by_token(p_token); h text;
begin
  if pid is null then raise exception 'hb:sessao_invalida'; end if;
  select pass_hash into h from hortabrava.players where id = pid;
  if h <> extensions.crypt(coalesce(p_password,''), h) then raise exception 'hb:login_invalido'; end if;
  delete from hortabrava.players where id = pid;
end $$;

-- ---------- permissões ----------
revoke all on all functions in schema hortabrava from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['hb_register(text,text,text,int)','hb_login(text,text)','hb_me(text)','hb_logout(text)',
    'hb_save_progress(text,jsonb,text,int)','hb_leaderboard(int)','hb_delete_account(text,text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
