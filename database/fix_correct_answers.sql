-- Run in the SAME Supabase project after code_upgrade.sql. Does not delete any data.
begin;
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

revoke all on function public.maak_code_answer(uuid,integer,text,uuid),public.maak_code_finish(uuid,boolean) from public,anon,authenticated;
grant execute on function public.maak_code_answer(uuid,integer,text,uuid),public.maak_code_finish(uuid,boolean) to service_role;
commit;
