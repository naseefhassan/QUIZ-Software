-- Participant portal: reveal answer keys only after the organizer releases them,
-- resume participants on the live level, and keep last-seen writes low-frequency.
create or replace function public.get_participant_state(p_session_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions
as $$
declare v_participant public.participants%rowtype; v_level public.levels%rowtype;
begin
  select * into v_participant from public.participants
    where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  update public.participants set last_seen_at=now()
    where id=v_participant.id and last_seen_at < now()-interval '1 minute';

  select * into v_level from public.levels
    where event_id=v_participant.event_id and status='live'
    order by level_number desc limit 1;
  if not found then
    select * into v_level from public.levels
      where event_id=v_participant.event_id and level_number=v_participant.current_level;
  else
    update public.participants set current_level=v_level.level_number where id=v_participant.id and current_level<>v_level.level_number;
    v_participant.current_level := v_level.level_number;
  end if;

  return jsonb_build_object(
    'participant',jsonb_build_object('id',v_participant.id,'name',v_participant.display_name,'team',v_participant.team_name,'current_level',v_participant.current_level),
    'level',case when v_level.id is null then null else jsonb_build_object('id',v_level.id,'number',v_level.level_number,'title',v_level.title,'instructions',v_level.instructions,'status',v_level.status,'time_limit_seconds',v_level.time_limit_seconds,'current_question_id',v_level.current_question_id,'current_question_started_at',v_level.current_question_started_at,'started_at',v_level.started_at,'answers_revealed_at',v_level.answers_revealed_at) end,
    'questions',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'position',q.position,'kind',q.kind,'prompt',q.prompt,'options',q.options,'correct_answer',case when v_level.answers_revealed_at is not null then q.correct_answer else null end,'explanation',case when v_level.answers_revealed_at is not null then q.explanation else null end,'is_tricky',q.is_tricky,'points',q.points) order by q.position) from public.questions q where q.level_id=v_level.id and q.is_published), '[]'::jsonb),
    'evidence',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'position',e.position,'title',e.title,'body',e.body) order by e.position) from public.evidence_items e where e.level_id=v_level.id and (not e.is_secret or e.revealed_at is not null)), '[]'::jsonb),
    'responses',coalesce((select jsonb_agg(jsonb_build_object('response_key',a.response_key,'response',a.response,'score',a.score,'submitted_at',a.submitted_at)) from public.answer_submissions a where a.participant_id=v_participant.id), '[]'::jsonb),
    'written_responses',coalesce((select jsonb_agg(jsonb_build_object('level_id',w.level_id,'response_key',w.response_key,'response',w.response,'score',w.score,'submitted_at',w.submitted_at)) from public.written_responses w where w.participant_id=v_participant.id), '[]'::jsonb)
  );
end $$;
revoke all on function public.get_participant_state(text) from public;
grant execute on function public.get_participant_state(text) to anon,authenticated;

-- Enforce the same server clock shown on screen: Level 1 is timed per question;
-- Levels 2 and 3 use their total level timer.
create or replace function public.submit_quiz_answer(p_session_token text,p_question_id uuid,p_response jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions
as $$
declare v_participant public.participants%rowtype; v_question public.questions%rowtype; v_level public.levels%rowtype; v_score numeric; v_deadline_start timestamptz;
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  if p_response is null or pg_column_size(p_response)>8000 then raise exception 'Response is empty or too large'; end if;
  select q.* into v_question from public.questions q join public.levels l on l.id=q.level_id
    where q.id=p_question_id and q.is_published and l.event_id=v_participant.event_id and l.status='live' and l.current_question_id=q.id;
  if not found then raise exception 'This question is not accepting answers'; end if;
  select * into v_level from public.levels where id=v_question.level_id;
  v_deadline_start := case when v_level.level_number=1 then v_level.current_question_started_at else v_level.started_at end;
  if v_deadline_start is null or now() > v_deadline_start + make_interval(secs=>coalesce(v_level.time_limit_seconds,900)) then raise exception 'The answer deadline has passed'; end if;
  if v_question.correct_answer is null then v_score := null; else v_score := case when p_response=v_question.correct_answer then v_question.points else 0 end; end if;
  insert into public.answer_submissions(participant_id,question_id,response_key,response,score)
    values(v_participant.id,v_question.id,'question:'||v_question.id::text,p_response,v_score)
    on conflict(participant_id,response_key) do nothing;
  return jsonb_build_object('accepted',true,'saved_at',now());
end $$;
revoke all on function public.submit_quiz_answer(text,uuid,jsonb) from public;
grant execute on function public.submit_quiz_answer(text,uuid,jsonb) to anon,authenticated;
