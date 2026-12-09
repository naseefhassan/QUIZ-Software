  -- Tie-Breaker module: shared-timer rapid round published by organizer when needed.

  alter table public.events
    add column if not exists tie_breaker_status text not null default 'draft'
      check (tie_breaker_status in ('draft', 'live', 'closed')),
    add column if not exists tie_breaker_duration_seconds integer not null default 90
      check (tie_breaker_duration_seconds between 10 and 3600),
    add column if not exists tie_breaker_started_at timestamptz,
    add column if not exists tie_breaker_target text not null default 'all_completed'
      check (tie_breaker_target in ('all_completed', 'selected')),
    add column if not exists tie_breaker_participant_ids uuid[] not null default '{}'::uuid[];

  alter table public.participants
    add column if not exists tie_breaker_started_at timestamptz,
    add column if not exists tie_breaker_submitted_at timestamptz;

  create table if not exists public.tie_breaker_questions (
    id uuid primary key default gen_random_uuid(),
    event_id uuid not null references public.events(id) on delete cascade,
    position integer not null,
    prompt text not null,
    options jsonb not null default '[]'::jsonb,
    correct_answer jsonb not null,
    points numeric(6,2) not null default 1 check (points >= 0),
    is_published boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (event_id, position)
  );

  create table if not exists public.tie_breaker_submissions (
    id uuid primary key default gen_random_uuid(),
    participant_id uuid not null references public.participants(id) on delete cascade,
    question_id uuid not null references public.tie_breaker_questions(id) on delete cascade,
    response jsonb not null,
    score numeric(7,2) not null default 0,
    submitted_at timestamptz not null default now(),
    unique (participant_id, question_id)
  );

  create index if not exists tie_breaker_questions_event_idx
    on public.tie_breaker_questions(event_id, position);
  create index if not exists tie_breaker_submissions_participant_idx
    on public.tie_breaker_submissions(participant_id, submitted_at);

  alter table public.tie_breaker_questions enable row level security;
  alter table public.tie_breaker_submissions enable row level security;

  drop policy if exists "Admins manage tie breaker questions" on public.tie_breaker_questions;
  create policy "Admins manage tie breaker questions"
    on public.tie_breaker_questions
    for all
    to authenticated
    using (public.is_event_admin(event_id))
    with check (public.is_event_admin(event_id));

  drop policy if exists "Admins read tie breaker submissions" on public.tie_breaker_submissions;
  create policy "Admins read tie breaker submissions"
    on public.tie_breaker_submissions
    for select
    to authenticated
    using (
      exists (
        select 1
        from public.participants p
        where p.id = participant_id
          and public.is_event_admin(p.event_id)
      )
    );

  revoke all on public.tie_breaker_questions, public.tie_breaker_submissions from anon, authenticated;
  grant select, insert, update, delete on public.tie_breaker_questions to authenticated;
  grant select on public.tie_breaker_submissions to authenticated;

  -- Extend get_participant_state to include live/completed Tie-Breaker round data.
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
    v_tb_eligible boolean;
    v_tb_active boolean;
    v_tb_reveal boolean;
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

    v_tb_eligible := v_is_completed and (
      v_event.tie_breaker_target = 'all_completed'
      or v_participant.id = any(v_event.tie_breaker_participant_ids)
    );
    v_tb_active := v_tb_eligible and v_event.tie_breaker_status = 'live';
    v_tb_reveal := v_participant.tie_breaker_submitted_at is not null;

    if v_tb_active and v_participant.tie_breaker_started_at is null and v_participant.tie_breaker_submitted_at is null then
      update public.participants
      set tie_breaker_started_at = now()
      where id = v_participant.id
      returning * into v_participant;
    end if;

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
      end,
      'tie_breaker', case
        when not (v_tb_active or v_tb_reveal) then null
        else jsonb_build_object(
          'status', v_event.tie_breaker_status,
          'duration_seconds', v_event.tie_breaker_duration_seconds,
          'started_at', v_participant.tie_breaker_started_at,
          'submitted_at', v_participant.tie_breaker_submitted_at,
          'questions', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', tq.id,
                'position', tq.position,
                'prompt', tq.prompt,
                'options', tq.options,
                'points', tq.points,
                'correct_answer', case when v_tb_reveal then tq.correct_answer else null end
              )
              order by tq.position
            )
            from public.tie_breaker_questions tq
            where tq.event_id = v_event.id and tq.is_published
          ), '[]'::jsonb),
          'submissions', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'question_id', ts.question_id,
                'response', ts.response,
                'score', ts.score,
                'submitted_at', ts.submitted_at
              )
            )
            from public.tie_breaker_submissions ts
            where ts.participant_id = v_participant.id
          ), '[]'::jsonb)
        )
      end
    );
  end $$;

  -- Submit all Tie-Breaker questions at once under the shared Tie-Breaker timer.
  create or replace function public.submit_tie_breaker(
    p_session_token text,
    p_answers jsonb,
    p_allow_partial boolean default false
  )
  returns jsonb
  language plpgsql
  security definer
  set search_path = public, extensions
  as $$
  declare
    v_participant public.participants%rowtype;
    v_event public.events%rowtype;
    v_question public.tie_breaker_questions%rowtype;
    v_item jsonb;
    v_response jsonb;
    v_score numeric;
    v_now timestamptz := now();
  begin
    select * into v_participant
    from public.participants
    where session_token_hash = encode(extensions.digest(p_session_token, 'sha256'), 'hex')
    for update;
    if not found then
      raise exception 'Participant session not found';
    end if;

    if v_participant.tie_breaker_submitted_at is not null then
      return public.get_participant_state(p_session_token);
    end if;

    if v_participant.program_status <> 'completed' then
      raise exception 'Complete all three levels before answering the tie-breaker';
    end if;

    select * into v_event from public.events where id = v_participant.event_id;
    if not found or v_event.tie_breaker_status <> 'live' then
      raise exception 'The tie-breaker round is not open';
    end if;

    if v_event.tie_breaker_target <> 'all_completed'
      and not (v_participant.id = any(v_event.tie_breaker_participant_ids)) then
      raise exception 'You are not assigned to this tie-breaker round';
    end if;

    if not p_allow_partial
      and v_participant.tie_breaker_started_at is not null
      and v_now > v_participant.tie_breaker_started_at + make_interval(secs => v_event.tie_breaker_duration_seconds + 3) then
      raise exception 'Tie-breaker time has expired';
    end if;

    if p_answers is null or jsonb_typeof(p_answers) <> 'array' then
      raise exception 'Tie-breaker answers must be provided as a list';
    end if;

    for v_question in
      select *
      from public.tie_breaker_questions
      where event_id = v_event.id and is_published
      order by position
    loop
      v_response := null;
      for v_item in select value from jsonb_array_elements(p_answers)
      loop
        if (v_item->>'question_id') = v_question.id::text then
          v_response := v_item->'response';
          exit;
        end if;
      end loop;

      if v_response is null or v_response = 'null'::jsonb or btrim(v_response::text, '" ') = '' then
        if not p_allow_partial then
          raise exception 'Please answer every tie-breaker question before submitting';
        end if;
        continue;
      end if;

      if pg_column_size(v_response) > 8000 then
        raise exception 'Response is too large';
      end if;

      v_score := case when v_response = v_question.correct_answer then v_question.points else 0 end;

      insert into public.tie_breaker_submissions(participant_id, question_id, response, score, submitted_at)
      values (v_participant.id, v_question.id, v_response, v_score, v_now)
      on conflict (participant_id, question_id) do nothing;
    end loop;

    update public.participants
    set tie_breaker_started_at = coalesce(tie_breaker_started_at, v_now),
        tie_breaker_submitted_at = v_now,
        last_seen_at = v_now
    where id = v_participant.id;

    return public.get_participant_state(p_session_token);
  end $$;

  revoke all on function public.get_participant_state(text) from public;
  revoke all on function public.submit_tie_breaker(text, jsonb, boolean) from public;
  grant execute on function public.get_participant_state(text) to anon, authenticated;
  grant execute on function public.submit_tie_breaker(text, jsonb, boolean) to anon, authenticated;
