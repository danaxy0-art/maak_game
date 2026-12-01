-- Run once in the same Supabase project. Previous game data stays untouched.
begin;
create table if not exists public.maak_code_sessions (
 id uuid primary key default gen_random_uuid(), token_hash text not null unique check(length(token_hash)=64),
 display_name text not null check(char_length(display_name) between 2 and 30),
 character smallint not null check(character between 1 and 6),
 created_at timestamptz not null default clock_timestamp(), started_at timestamptz, completed_at timestamptz,
 current_case smallint not null default 1 check(current_case between 1 and 5),
 choices jsonb not null default '[null,null,null,null]'::jsonb check(jsonb_array_length(choices)=4),
 wrong_answers integer not null default 0, elapsed_ms bigint,
 check((completed_at is null and elapsed_ms is null) or(completed_at is not null and elapsed_ms>=0 and current_case=5 and started_at is not null))
);
create index if not exists maak_code_ranking on public.maak_code_sessions(elapsed_ms,completed_at,id) where completed_at is not null;
create table if not exists public.maak_code_answers (
 request_id uuid primary key, session_id uuid not null references public.maak_code_sessions(id) on delete cascade,
 case_number smallint not null check(case_number between 1 and 4), option_id text not null check(option_id in ('A','B','C')),
 answered_at timestamptz not null default clock_timestamp()
);
alter table public.maak_code_sessions enable row level security;
alter table public.maak_code_answers enable row level security;
revoke all on public.maak_code_sessions,public.maak_code_answers from anon,authenticated;
grant select,insert,update,delete on public.maak_code_sessions,public.maak_code_answers to service_role;
create or replace function public.maak_code_begin(p_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.maak_code_sessions;
begin
 select * into s from public.maak_code_sessions where id=p_id for update;
 if not found then raise exception 'Unknown session'; end if;
 if s.started_at is null then update public.maak_code_sessions set started_at=clock_timestamp() where id=p_id returning * into s; end if;
 return jsonb_build_object('session',to_jsonb(s));
end;$$;
create or replace function public.maak_code_answer(p_id uuid,p_case integer,p_option text,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.maak_code_sessions; previous public.maak_code_answers;
begin
 select * into s from public.maak_code_sessions where id=p_id for update;
 if not found then raise exception 'Unknown session'; end if;
 select * into previous from public.maak_code_answers where request_id=p_request;
 if found then
  if previous.session_id<>p_id or previous.case_number<>p_case or previous.option_id<>p_option then raise exception 'Conflicting retry'; end if;
  return jsonb_build_object('session',to_jsonb(s),'accepted',true,'correct',p_option=(array['B','C','B','C'])[p_case]);
 end if;
 if s.started_at is null or s.completed_at is not null or p_case<1 or p_case>4 or p_case>s.current_case or p_option not in('A','B','C') then
  return jsonb_build_object('session',to_jsonb(s),'accepted',false);
 end if;
 insert into public.maak_code_answers values(p_request,p_id,p_case,p_option,clock_timestamp());
 if p_option<>(array['B','C','B','C'])[p_case] then
  update public.maak_code_sessions set wrong_answers=wrong_answers+1 where id=p_id returning * into s;
  return jsonb_build_object('session',to_jsonb(s),'accepted',true,'correct',false);
 end if;
 update public.maak_code_sessions set choices=jsonb_set(choices,array[(p_case-1)::text],to_jsonb(p_option)),
  current_case=case when p_case=current_case then current_case+1 else current_case end
 where id=p_id returning * into s;
 return jsonb_build_object('session',to_jsonb(s),'accepted',true,'correct',true);
end;$$;
create or replace function public.maak_code_finish(p_id uuid,p_valid boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.maak_code_sessions; t timestamptz;
begin
 select * into s from public.maak_code_sessions where id=p_id for update;
 if not found then raise exception 'Unknown session'; end if;
 if s.completed_at is not null then return jsonb_build_object('session',to_jsonb(s),'codeCorrect',true); end if;
 if s.started_at is null or s.current_case<>5 or s.choices <> '["B","C","B","C"]'::jsonb then
  return jsonb_build_object('session',to_jsonb(s),'codeCorrect',false);
 end if;
 if p_valid then
  t=clock_timestamp();update public.maak_code_sessions set completed_at=t,elapsed_ms=floor(extract(epoch from(t-started_at))*1000)::bigint where id=p_id returning * into s;
 else update public.maak_code_sessions set wrong_answers=wrong_answers+1 where id=p_id returning * into s;
 end if;
 return jsonb_build_object('session',to_jsonb(s),'codeCorrect',p_valid);
end;$$;
create or replace function public.maak_code_rank(p_id uuid) returns bigint
language sql stable security definer set search_path=public,pg_temp as $$
 select place from(select id,row_number() over(order by elapsed_ms,completed_at,id) place from public.maak_code_sessions where completed_at is not null) ranked where id=p_id;
$$;
revoke all on function public.maak_code_begin(uuid),public.maak_code_answer(uuid,integer,text,uuid),public.maak_code_finish(uuid,boolean),public.maak_code_rank(uuid) from public,anon,authenticated;
grant execute on function public.maak_code_begin(uuid),public.maak_code_answer(uuid,integer,text,uuid),public.maak_code_finish(uuid,boolean),public.maak_code_rank(uuid) to service_role;
commit;
