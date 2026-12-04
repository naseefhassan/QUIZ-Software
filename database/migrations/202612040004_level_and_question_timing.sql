-- Separate per-question timers from the total time budget for each level.
alter table public.levels add column if not exists duration_seconds integer
  check (duration_seconds is null or duration_seconds between 1 and 14400);
alter table public.questions add column if not exists time_limit_seconds integer not null default 30
  check (time_limit_seconds between 1 and 7200);

-- Existing Level 2/3 limits represented the full case/simulation duration.
update public.levels set duration_seconds=time_limit_seconds
  where duration_seconds is null and level_number in (2,3) and time_limit_seconds is not null;
-- Existing Level 1 used a short timer per question; preserve that value on its questions.
update public.questions q set time_limit_seconds=coalesce(l.time_limit_seconds,15)
  from public.levels l where q.level_id=l.id and l.level_number=1;
update public.questions q set time_limit_seconds=case when l.level_number=2 then 90 else 120 end
  from public.levels l where q.level_id=l.id and l.level_number in (2,3);
-- The legacy field is no longer used as a per-question timer.
update public.levels set time_limit_seconds=null;

create or replace function public.create_event(p_title text, p_join_code text, p_participant_limit integer default 100)
returns uuid language plpgsql security definer set search_path=public
as $$
declare v_event_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if length(trim(p_title)) not between 2 and 120 then raise exception 'Event title must be 2 to 120 characters'; end if;
  if length(regexp_replace(p_join_code,'[^A-Za-z0-9]','','g')) not between 4 and 16 then raise exception 'Join code must contain 4 to 16 letters or numbers'; end if;
  insert into public.events(title,join_code,participant_limit,created_by)
    values(trim(p_title),upper(regexp_replace(p_join_code,'[^A-Za-z0-9]','','g')),coalesce(p_participant_limit,100),auth.uid()) returning id into v_event_id;
  insert into public.event_admins(event_id,user_id,role) values(v_event_id,auth.uid(),'owner');
  insert into public.levels(event_id,level_number,title,status,instructions,duration_seconds) values
    (v_event_id,1,'The HR instinct test','ready','Decide whether each workplace situation is professionally acceptable. Complete all questions to see the correct answers and explanations.',null),
    (v_event_id,2,'The missing employee file','locked','Review Alex’s employee file, compare the evidence, identify contradictions, and choose a fair next step.',720),
    (v_event_id,3,'The HR emergency room','locked','Prioritize the response to the Monday morning crisis. Use the information available to choose the best action and measure progress.',900);
  return v_event_id;
end $$;

create or replace function public.start_participant_program(p_session_token text)
returns jsonb language plpgsql security definer set search_path=public,extensions
as $$
declare v_participant public.participants%rowtype; v_event public.events%rowtype; v_level public.levels%rowtype; v_question public.questions%rowtype; v_now timestamptz:=now();
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  if v_participant.program_status <> 'not_started' then return public.get_participant_state(p_session_token); end if;
  select * into v_event from public.events where id=v_participant.event_id and status='published';
  if not found then raise exception 'The organizer has not published this event yet'; end if;
  select * into v_level from public.levels where event_id=v_participant.event_id and level_number=1;
  select * into v_question from public.questions where level_id=v_level.id and is_published order by position limit 1;
  if not found then raise exception 'The organizer has not published a question for Level 1 yet'; end if;
  update public.participants set program_status='in_progress',started_at=v_now,current_level=1,current_level_started_at=v_now,current_question_position=v_question.position,current_question_started_at=v_now,last_seen_at=v_now where id=v_participant.id;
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
  if v_participant.program_status='not_started' then raise exception 'Click Start programme first'; end if;

  if v_participant.program_status='level_complete' then
    if v_participant.current_level>=3 then
      update public.participants set program_status='completed' where id=v_participant.id;
    else
      select * into v_level from public.levels where event_id=v_participant.event_id and level_number=v_participant.current_level+1;
      select * into v_question from public.questions where level_id=v_level.id and is_published order by position limit 1;
      if not found then raise exception 'The next level needs at least one published question'; end if;
      update public.participants set current_level=v_level.level_number,current_level_started_at=v_now,current_question_position=v_question.position,current_question_started_at=v_now,program_status='in_progress' where id=v_participant.id;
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
  if not v_answered and now() < v_participant.current_question_started_at + make_interval(secs=>v_question.time_limit_seconds) then
    raise exception 'Submit your answer or wait for the question timer to expire';
  end if;

  select * into v_next from public.questions where level_id=v_level.id and is_published and position>v_question.position order by position limit 1;
  if found then
    update public.participants set current_question_position=v_next.position,current_question_started_at=v_now,last_seen_at=v_now where id=v_participant.id;
  elsif v_participant.current_level<3 then
    update public.participants set program_status='level_complete',current_question_position=0,current_question_started_at=null,last_seen_at=v_now where id=v_participant.id;
  else
    update public.participants set program_status='completed',current_question_position=0,current_question_started_at=null,last_seen_at=v_now where id=v_participant.id;
  end if;
  return public.get_participant_state(p_session_token);
end $$;

create or replace function public.get_participant_state(p_session_token text)
returns jsonb language plpgsql security definer set search_path=public,extensions
as $$
declare v_participant public.participants%rowtype; v_event public.events%rowtype; v_level public.levels%rowtype; v_question public.questions%rowtype;
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  update public.participants set last_seen_at=now() where id=v_participant.id and last_seen_at<now()-interval '1 minute';
  select * into v_event from public.events where id=v_participant.event_id;
  select * into v_level from public.levels where event_id=v_participant.event_id and level_number=v_participant.current_level;
  if v_participant.current_question_position>0 then
    select * into v_question from public.questions where level_id=v_level.id and is_published and position=v_participant.current_question_position;
  end if;
  return jsonb_build_object(
    'event',jsonb_build_object('title',v_event.title,'join_code',v_event.join_code),
    'participant',jsonb_build_object('id',v_participant.id,'name',v_participant.display_name,'team',v_participant.team_name,'current_level',v_participant.current_level,'program_status',v_participant.program_status,'started_at',v_participant.started_at,'current_question_position',v_participant.current_question_position),
    'level',case when v_level.id is null then null else jsonb_build_object('id',v_level.id,'number',v_level.level_number,'title',v_level.title,'instructions',v_level.instructions,'status',v_level.status,'duration_seconds',v_level.duration_seconds,'current_question_id',v_question.id,'current_question_started_at',v_participant.current_question_started_at,'started_at',v_participant.current_level_started_at,'answers_revealed_at',case when v_participant.program_status='level_complete' then now() else null end) end,
    'questions',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'position',q.position,'kind',q.kind,'prompt',q.prompt,'options',q.options,'time_limit_seconds',q.time_limit_seconds,'correct_answer',case when v_participant.program_status='level_complete' and v_participant.current_level=1 then q.correct_answer else null end,'explanation',case when v_participant.program_status='level_complete' and v_participant.current_level=1 then q.explanation else null end,'is_tricky',q.is_tricky,'points',q.points) order by q.position) from public.questions q where q.level_id=v_level.id and q.is_published),'[]'::jsonb),
    'evidence',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'position',e.position,'title',e.title,'body',e.body) order by e.position) from public.evidence_items e where e.level_id=v_level.id and (not e.is_secret or e.revealed_at is not null)),'[]'::jsonb),
    'responses',coalesce((select jsonb_agg(jsonb_build_object('response_key',a.response_key,'response',a.response,'score',a.score,'submitted_at',a.submitted_at)) from public.answer_submissions a where a.participant_id=v_participant.id),'[]'::jsonb),
    'written_responses',coalesce((select jsonb_agg(jsonb_build_object('level_id',w.level_id,'response_key',w.response_key,'response',w.response,'score',w.score,'submitted_at',w.submitted_at)) from public.written_responses w where w.participant_id=v_participant.id),'[]'::jsonb)
  );
end $$;

create or replace function public.submit_quiz_answer(p_session_token text,p_question_id uuid,p_response jsonb)
returns jsonb language plpgsql security definer set search_path=public,extensions
as $$
declare v_participant public.participants%rowtype; v_question public.questions%rowtype; v_level public.levels%rowtype; v_score numeric;
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  if v_participant.program_status<>'in_progress' then raise exception 'This programme is not accepting answers'; end if;
  if p_response is null or pg_column_size(p_response)>8000 then raise exception 'Response is empty or too large'; end if;
  select q.* into v_question from public.questions q join public.levels l on l.id=q.level_id where q.id=p_question_id and q.is_published and l.event_id=v_participant.event_id and l.level_number=v_participant.current_level and q.position=v_participant.current_question_position;
  if not found then raise exception 'This is not your current question'; end if;
  select * into v_level from public.levels where id=v_question.level_id;
  if v_participant.current_question_started_at is null or now()>v_participant.current_question_started_at+make_interval(secs=>v_question.time_limit_seconds) then raise exception 'The question deadline has passed'; end if;
  if v_level.duration_seconds is not null and now()>v_participant.current_level_started_at+make_interval(secs=>v_level.duration_seconds) then raise exception 'The level deadline has passed'; end if;
  if v_question.correct_answer is null then v_score:=null; else v_score:=case when p_response=v_question.correct_answer then v_question.points else 0 end; end if;
  insert into public.answer_submissions(participant_id,question_id,response_key,response,score) values(v_participant.id,v_question.id,'question:'||v_question.id::text,p_response,v_score) on conflict(participant_id,response_key) do nothing;
  return jsonb_build_object('accepted',true,'saved_at',now());
end $$;

revoke all on function public.start_participant_program(text) from public;
revoke all on function public.advance_participant_program(text) from public;
revoke all on function public.get_participant_state(text) from public;
revoke all on function public.submit_quiz_answer(text,uuid,jsonb) from public;
grant execute on function public.start_participant_program(text) to anon,authenticated;
grant execute on function public.advance_participant_program(text) to anon,authenticated;
grant execute on function public.get_participant_state(text) to anon,authenticated;
grant execute on function public.submit_quiz_answer(text,uuid,jsonb) to anon,authenticated;
