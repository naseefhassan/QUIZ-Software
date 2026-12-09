-- Return complete results for all three levels in get_participant_state
-- once the participant has completed the entire programme.

create or replace function public.get_participant_state(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_participant public.participants%rowtype;
  v_event public.events%rowtype;
  v_level public.levels%rowtype;
  v_question public.questions%rowtype;
  v_reveal_level boolean;
  v_is_completed boolean;
begin
  select * into v_participant
  from public.participants
  where session_token_hash = encode(extensions.digest(p_session_token, 'sha256'), 'hex');
  if not found then
    raise exception 'Participant session not found';
  end if;

  update public.participants
  set last_seen_at = now()
  where id = v_participant.id
    and last_seen_at < now() - interval '1 minute';

  select * into v_event from public.events where id = v_participant.event_id;
  select * into v_level
  from public.levels
  where event_id = v_participant.event_id
    and level_number = v_participant.current_level;

  if v_participant.current_question_position > 0 then
    select * into v_question
    from public.questions
    where level_id = v_level.id
      and is_published
      and position = v_participant.current_question_position;
  end if;

  v_reveal_level := v_participant.program_status = 'level_complete' and v_participant.current_level in (1, 2);
  v_is_completed := v_participant.program_status = 'completed';

  return jsonb_build_object(
    'event', jsonb_build_object('title', v_event.title, 'join_code', v_event.join_code),
    'participant', jsonb_build_object(
      'id', v_participant.id,
      'name', v_participant.display_name,
      'team', v_participant.team_name,
      'current_level', v_participant.current_level,
      'program_status', v_participant.program_status,
      'started_at', v_participant.started_at,
      'current_question_position', v_participant.current_question_position
    ),
    'level', case
      when v_level.id is null then null
      else jsonb_build_object(
        'id', v_level.id,
        'number', v_level.level_number,
        'title', v_level.title,
        'instructions', v_level.instructions,
        'case_prompt', v_level.case_prompt,
        'action_points_budget', v_level.action_points_budget,
        'status', v_level.status,
        'duration_seconds', v_level.duration_seconds,
        'current_question_id', v_question.id,
        'current_question_started_at', v_participant.current_question_started_at,
        'started_at', v_participant.current_level_started_at,
        'answers_revealed_at', case when v_reveal_level or v_is_completed then now() else null end
      )
    end,
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', q.id,
          'position', q.position,
          'kind', q.kind,
          'prompt', q.prompt,
          'options', q.options,
          'time_limit_seconds', q.time_limit_seconds,
          'correct_answer', case when v_reveal_level or v_is_completed then q.correct_answer else null end,
          'explanation', case when v_reveal_level or v_is_completed then q.explanation else null end,
          'is_tricky', q.is_tricky,
          'points', q.points
        )
        order by q.position
      )
      from public.questions q
      where q.level_id = v_level.id and q.is_published
    ), '[]'::jsonb),
    'evidence', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', e.id,
          'position', e.position,
          'title', e.title,
          'icon', e.icon,
          'ap_cost', e.ap_cost,
          'opened', exists(
            select 1
            from public.participant_evidence_opens o
            where o.participant_id = v_participant.id and o.evidence_id = e.id
          ),
          'body', case
            when exists(
              select 1
              from public.participant_evidence_opens o
              where o.participant_id = v_participant.id and o.evidence_id = e.id
            ) or v_level.level_number <> 2
            then e.body
            else null
          end,
          'points', case when v_reveal_level or v_is_completed then e.points else null end,
          'is_biased', case when v_reveal_level or v_is_completed then e.is_biased else null end,
          'bias_note', case when v_reveal_level or v_is_completed then e.bias_note else null end
        )
        order by e.position
      )
      from public.evidence_items e
      where e.level_id = v_level.id
        and (not e.is_secret or e.revealed_at is not null)
    ), '[]'::jsonb),
    'evidence_opens', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'evidence_id', o.evidence_id,
          'ap_spent', o.ap_spent,
          'score', case when v_reveal_level or v_is_completed then o.score else null end,
          'opened_at', o.opened_at
        )
        order by o.opened_at
      )
      from public.participant_evidence_opens o
      where o.participant_id = v_participant.id
    ), '[]'::jsonb),
    'responses', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'response_key', a.response_key,
          'response', a.response,
          'score', a.score,
          'submitted_at', a.submitted_at
        )
      )
      from public.answer_submissions a
      where a.participant_id = v_participant.id
    ), '[]'::jsonb),
    'written_responses', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'level_id', w.level_id,
          'response_key', w.response_key,
          'response', w.response,
          'score', w.score,
          'submitted_at', w.submitted_at
        )
      )
      from public.written_responses w
      where w.participant_id = v_participant.id
    ), '[]'::jsonb),
    'final_levels', case
      when not v_is_completed then '[]'::jsonb
      else coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', l.id,
            'number', l.level_number,
            'title', l.title,
            'action_points_budget', l.action_points_budget,
            'questions', coalesce((
              select jsonb_agg(
                jsonb_build_object(
                  'id', q.id,
                  'position', q.position,
                  'kind', q.kind,
                  'prompt', q.prompt,
                  'options', q.options,
                  'correct_answer', q.correct_answer,
                  'explanation', q.explanation,
                  'points', q.points
                )
                order by q.position
              )
              from public.questions q
              where q.level_id = l.id and q.is_published
            ), '[]'::jsonb),
            'evidence', coalesce((
              select jsonb_agg(
                jsonb_build_object(
                  'id', e.id,
                  'position', e.position,
                  'title', e.title,
                  'icon', e.icon,
                  'ap_cost', e.ap_cost,
                  'opened', exists(
                    select 1
                    from public.participant_evidence_opens o
                    where o.participant_id = v_participant.id and o.evidence_id = e.id
                  ),
                  'body', e.body,
                  'points', e.points,
                  'is_biased', e.is_biased,
                  'bias_note', e.bias_note
                )
                order by e.position
              )
              from public.evidence_items e
              where e.level_id = l.id
                and (not e.is_secret or e.revealed_at is not null)
            ), '[]'::jsonb)
          )
          order by l.level_number
        )
        from public.levels l
        where l.event_id = v_participant.event_id
      ), '[]'::jsonb)
    end
  );
end $$;

revoke all on function public.get_participant_state(text) from public;
grant execute on function public.get_participant_state(text) to anon, authenticated;
