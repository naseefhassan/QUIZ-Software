-- Participants must read each level brief before that level's timers begin.
alter table public.participants drop constraint if exists participants_program_status_check;
alter table public.participants add constraint participants_program_status_check
  check (program_status in ('not_started','level_intro','in_progress','level_complete','completed'));

create or replace function public.start_participant_program(p_session_token text)
returns jsonb language plpgsql security definer set search_path=public,extensions
as $$
declare v_participant public.participants%rowtype; v_event public.events%rowtype; v_level public.levels%rowtype; v_question public.questions%rowtype; v_now timestamptz:=now();
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  if v_participant.program_status='in_progress' then return public.get_participant_state(p_session_token); end if;
  if v_participant.program_status not in ('not_started','level_intro') then raise exception 'This level cannot be started now'; end if;
  select * into v_event from public.events where id=v_participant.event_id and status='published';
  if not found then raise exception 'The organizer has not published this event yet'; end if;
  select * into v_level from public.levels where event_id=v_participant.event_id and level_number=v_participant.current_level;
  select * into v_question from public.questions where level_id=v_level.id and is_published order by position limit 1;
  if not found then raise exception 'The organizer has not published a question for this level yet'; end if;
  update public.participants set program_status='in_progress',started_at=coalesce(started_at,v_now),current_level_started_at=v_now,current_question_position=v_question.position,current_question_started_at=v_now,last_seen_at=v_now where id=v_participant.id;
  return public.get_participant_state(p_session_token);
end $$;

create or replace function public.advance_participant_program(p_session_token text)
returns jsonb language plpgsql security definer set search_path=public,extensions
as $$
declare v_participant public.participants%rowtype; v_level public.levels%rowtype; v_question public.questions%rowtype; v_next public.questions%rowtype; v_answered boolean; v_now timestamptz:=now();
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  if v_participant.program_status='completed' then return public.get_participant_state(p_session_token); end if;
  if v_participant.program_status in ('not_started','level_intro') then raise exception 'Read the level brief and click Begin level'; end if;
  if v_participant.program_status='level_complete' then
    if v_participant.current_level>=3 then
      update public.participants set program_status='completed' where id=v_participant.id;
    else
      select * into v_level from public.levels where event_id=v_participant.event_id and level_number=v_participant.current_level+1;
      if not exists(select 1 from public.questions where level_id=v_level.id and is_published) then raise exception 'The next level needs at least one published question'; end if;
      update public.participants set current_level=v_level.level_number,current_level_started_at=null,current_question_position=0,current_question_started_at=null,program_status='level_intro' where id=v_participant.id;
    end if;
    return public.get_participant_state(p_session_token);
  end if;
  select * into v_level from public.levels where event_id=v_participant.event_id and level_number=v_participant.current_level;
  if v_level.duration_seconds is not null and now() >= v_participant.current_level_started_at + make_interval(secs=>v_level.duration_seconds) then
    update public.participants set program_status=case when v_participant.current_level<3 then 'level_complete' else 'completed' end,current_question_position=0,current_question_started_at=null,last_seen_at=v_now where id=v_participant.id;
    return public.get_participant_state(p_session_token);
  end if;
  select * into v_question from public.questions where level_id=v_level.id and is_published and position=v_participant.current_question_position;
  if not found then raise exception 'Current question is unavailable'; end if;
  select exists(select 1 from public.answer_submissions a where a.participant_id=v_participant.id and a.response_key='question:'||v_question.id::text) into v_answered;
  if not v_answered and now() < v_participant.current_question_started_at + make_interval(secs=>v_question.time_limit_seconds) then raise exception 'Submit your answer or wait for the question timer to expire'; end if;
  select * into v_next from public.questions where level_id=v_level.id and is_published and position>v_question.position order by position limit 1;
  if found then update public.participants set current_question_position=v_next.position,current_question_started_at=v_now,last_seen_at=v_now where id=v_participant.id;
  elsif v_participant.current_level<3 then update public.participants set program_status='level_complete',current_question_position=0,current_question_started_at=null,last_seen_at=v_now where id=v_participant.id;
  else update public.participants set program_status='completed',current_question_position=0,current_question_started_at=null,last_seen_at=v_now where id=v_participant.id;
  end if;
  return public.get_participant_state(p_session_token);
end $$;

revoke all on function public.start_participant_program(text) from public;
revoke all on function public.advance_participant_program(text) from public;
grant execute on function public.start_participant_program(text) to anon,authenticated;
grant execute on function public.advance_participant_program(text) to anon,authenticated;
