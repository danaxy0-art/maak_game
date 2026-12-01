-- Run once in Supabase SQL Editor. Only new maak_game_* objects are touched.
begin;
create table if not exists public.maak_game_sessions (
 id uuid primary key default gen_random_uuid(),
 token_hash text not null unique check(length(token_hash)=64),
 display_name text not null check(char_length(display_name) between 2 and 30),
 character smallint not null check(character between 1 and 6),
 created_at timestamptz not null default clock_timestamp(),
 started_at timestamptz,
 completed_at timestamptz,
 current_case smallint not null default 1 check(current_case between 1 and 5),
 wrong_answers integer not null default 0,
 elapsed_ms bigint,
 check((completed_at is null and elapsed_ms is null and current_case<=4) or (completed_at is not null and elapsed_ms>=0 and current_case=5 and started_at is not null))
);
create index if not exists maak_game_leaderboard on public.maak_game_sessions(elapsed_ms,completed_at,id) where completed_at is not null;
create table if not exists public.maak_game_answers (
 request_id uuid primary key,
 session_id uuid not null references public.maak_game_sessions(id) on delete cascade,
 case_number smallint not null check(case_number between 1 and 4),
 option_id text not null,
 correct boolean not null,
 answered_at timestamptz not null default clock_timestamp()
);
alter table public.maak_game_sessions enable row level security;
alter table public.maak_game_answers enable row level security;
revoke all on public.maak_game_sessions,public.maak_game_answers from anon,authenticated;
grant select,insert,update,delete on public.maak_game_sessions,public.maak_game_answers to service_role;

create or replace function public.maak_game_begin(p_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.maak_game_sessions;
begin
 select * into s from public.maak_game_sessions where id=p_id for update;
 if not found then raise exception 'Unknown session'; end if;
 if s.started_at is null then
  update public.maak_game_sessions set started_at=clock_timestamp() where id=p_id returning * into s;
 end if;
 return jsonb_build_object('session',to_jsonb(s));
end;$$;

create or replace function public.maak_game_answer(p_id uuid,p_case integer,p_correct boolean,p_option text,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.maak_game_sessions; previous public.maak_game_answers; t timestamptz;
begin
 select * into s from public.maak_game_sessions where id=p_id for update;
 if not found then raise exception 'Unknown session'; end if;
 select * into previous from public.maak_game_answers where request_id=p_request;
 if found then
  if previous.session_id<>p_id or previous.case_number<>p_case or previous.option_id<>p_option then raise exception 'Conflicting retry'; end if;
  return jsonb_build_object('session',to_jsonb(s),'accepted',true,'correct',previous.correct);
 end if;
 if s.started_at is null or s.completed_at is not null or s.current_case<>p_case then
  return jsonb_build_object('session',to_jsonb(s),'accepted',false,'correct',false);
 end if;
 insert into public.maak_game_answers(request_id,session_id,case_number,option_id,correct) values(p_request,p_id,p_case,p_option,p_correct);
 t=clock_timestamp();
 if p_correct then
  update public.maak_game_sessions set current_case=current_case+1,
   completed_at=case when p_case=4 then t else null end,
   elapsed_ms=case when p_case=4 then floor(extract(epoch from(t-started_at))*1000)::bigint else null end
  where id=p_id returning * into s;
 else
  update public.maak_game_sessions set wrong_answers=wrong_answers+1 where id=p_id returning * into s;
 end if;
 return jsonb_build_object('session',to_jsonb(s),'accepted',true,'correct',p_correct);
end;$$;

create or replace function public.maak_game_rank(p_id uuid) returns bigint
language sql stable security definer set search_path=public,pg_temp as $$
 select place from (select id,row_number() over(order by elapsed_ms,completed_at,id) as place from public.maak_game_sessions where completed_at is not null) ranked where id=p_id;
$$;
revoke all on function public.maak_game_begin(uuid),public.maak_game_answer(uuid,integer,boolean,text,uuid),public.maak_game_rank(uuid) from public,anon,authenticated;
grant execute on function public.maak_game_begin(uuid),public.maak_game_answer(uuid,integer,boolean,text,uuid),public.maak_game_rank(uuid) to service_role;
commit;
