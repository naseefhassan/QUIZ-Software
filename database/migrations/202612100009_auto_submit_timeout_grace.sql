-- Allow a short 5-second network/auto-submit grace window on submit_quiz_answer
-- so a participant's selected option can be saved automatically when the timer reaches 0.

create or replace function public.submit_quiz_answer(p_session_token text, p_question_id uuid, p_response jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_participant public.participants%rowtype;
  v_question public.questions%rowtype;
  v_level public.levels%rowtype;
  v_score numeric;
begin
  select * into v_participant
  from public.participants
  where session_token_hash = encode(extensions.digest(p_session_token, 'sha256'), 'hex');
  if not found then
    raise exception 'Participant session not found';
  end if;
  if v_participant.program_status <> 'in_progress' then
    raise exception 'This programme is not accepting answers';
  end if;
  if p_response is null or pg_column_size(p_response) > 8000 then
    raise exception 'Response is empty or too large';
  end if;

  select q.* into v_question
  from public.questions q
  join public.levels l on l.id = q.level_id
  where q.id = p_question_id
    and q.is_published
    and l.event_id = v_participant.event_id
    and l.level_number = v_participant.current_level
    and q.position = v_participant.current_question_position;
  if not found then
    raise exception 'This is not your current question';
  end if;

  select * into v_level from public.levels where id = v_question.level_id;
  if v_participant.current_question_started_at is null
     or now() > v_participant.current_question_started_at + make_interval(secs => v_question.time_limit_seconds + 5) then
    raise exception 'The question deadline has passed';
  end if;
  if v_level.duration_seconds is not null
     and now() > v_participant.current_level_started_at + make_interval(secs => v_level.duration_seconds + 5) then
    raise exception 'The level deadline has passed';
  end if;

  if v_question.correct_answer is null then
    v_score := null;
  else
    v_score := case when p_response = v_question.correct_answer then v_question.points else 0 end;
  end if;

  insert into public.answer_submissions(participant_id, question_id, response_key, response, score)
  values (v_participant.id, v_question.id, 'question:' || v_question.id::text, p_response, v_score)
  on conflict (participant_id, response_key) do nothing;

  return jsonb_build_object('accepted', true, 'saved_at', now());
end $$;

revoke all on function public.submit_quiz_answer(text, uuid, jsonb) from public;
grant execute on function public.submit_quiz_answer(text, uuid, jsonb) to anon, authenticated;
