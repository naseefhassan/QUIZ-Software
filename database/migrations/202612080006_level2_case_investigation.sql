-- Level 2 Case Investigation: Action Points budget, evidence files with +/- scoring & bias tags,
-- participant evidence tracking, and single-submission Level 2 ruling RPC.

alter table public.levels
  add column if not exists case_prompt text not null default '',
  add column if not exists action_points_budget integer not null default 8
    check (action_points_budget between 1 and 100);

alter table public.evidence_items
  add column if not exists icon text not null default 'file',
  add column if not exists ap_cost integer not null default 1 check (ap_cost between 1 and 20),
  add column if not exists points numeric(6,2) not null default 0,
  add column if not exists is_biased boolean not null default false,
  add column if not exists bias_note text not null default '',
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.participant_evidence_opens (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete cascade,
  evidence_id uuid not null references public.evidence_items(id) on delete cascade,
  ap_spent integer not null default 1,
  score numeric(7,2) not null default 0,
  opened_at timestamptz not null default now(),
  unique (participant_id, evidence_id)
);

create index if not exists participant_evidence_opens_participant_idx
  on public.participant_evidence_opens(participant_id, opened_at);

alter table public.participant_evidence_opens enable row level security;

drop policy if exists "Admins read participant evidence opens" on public.participant_evidence_opens;
create policy "Admins read participant evidence opens"
  on public.participant_evidence_opens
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

revoke all on public.participant_evidence_opens from anon, authenticated;
grant select on public.participant_evidence_opens to authenticated;

-- Rebuild get_participant_state to include Level 2 case_prompt, action_points_budget,
-- AP-gated evidence content, post-ruling bias/score reveal, and ruling keys/explanations.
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
        'answers_revealed_at', case when v_reveal_level then now() else null end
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
          'correct_answer', case when v_reveal_level then q.correct_answer else null end,
          'explanation', case when v_reveal_level then q.explanation else null end,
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
          'points', case when v_reveal_level then e.points else null end,
          'is_biased', case when v_reveal_level then e.is_biased else null end,
          'bias_note', case when v_reveal_level then e.bias_note else null end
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
          'score', case when v_reveal_level then o.score else null end,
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
    ), '[]'::jsonb)
  );
end $$;

-- Spend Action Points to unlock an evidence file during Level 2 investigation.
create or replace function public.open_level2_evidence(p_session_token text, p_evidence_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_participant public.participants%rowtype;
  v_level public.levels%rowtype;
  v_evidence public.evidence_items%rowtype;
  v_ap_spent integer;
begin
  select * into v_participant
  from public.participants
  where session_token_hash = encode(extensions.digest(p_session_token, 'sha256'), 'hex')
  for update;
  if not found then
    raise exception 'Participant session not found';
  end if;

  if v_participant.program_status <> 'in_progress' or v_participant.current_level <> 2 then
    raise exception 'Level 2 investigation is not active';
  end if;

  select * into v_level
  from public.levels
  where event_id = v_participant.event_id and level_number = 2;
  if not found then
    raise exception 'Level 2 not found';
  end if;

  if v_level.duration_seconds is not null
     and v_participant.current_level_started_at is not null
     and now() > v_participant.current_level_started_at + make_interval(secs => v_level.duration_seconds) then
    raise exception 'Level 2 time has expired';
  end if;

  select * into v_evidence
  from public.evidence_items
  where id = p_evidence_id and level_id = v_level.id
    and (not is_secret or revealed_at is not null);
  if not found then
    raise exception 'Evidence file not found';
  end if;

  if exists (
    select 1
    from public.participant_evidence_opens o
    where o.participant_id = v_participant.id and o.evidence_id = v_evidence.id
  ) then
    return public.get_participant_state(p_session_token);
  end if;

  select coalesce(sum(o.ap_spent), 0) into v_ap_spent
  from public.participant_evidence_opens o
  join public.evidence_items e on e.id = o.evidence_id
  where o.participant_id = v_participant.id and e.level_id = v_level.id;

  if v_ap_spent + v_evidence.ap_cost > v_level.action_points_budget then
    raise exception 'Not enough Action Points left to open this file';
  end if;

  insert into public.participant_evidence_opens(participant_id, evidence_id, ap_spent, score)
  values (v_participant.id, v_evidence.id, v_evidence.ap_cost, v_evidence.points)
  on conflict (participant_id, evidence_id) do nothing;

  update public.participants set last_seen_at = now() where id = v_participant.id;
  return public.get_participant_state(p_session_token);
end $$;

-- Submit all Level 2 ruling answers at once and reveal the Level 2 result breakdown.
create or replace function public.submit_level2_ruling(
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
  v_level public.levels%rowtype;
  v_question public.questions%rowtype;
  v_item jsonb;
  v_response jsonb;
  v_score numeric;
begin
  select * into v_participant
  from public.participants
  where session_token_hash = encode(extensions.digest(p_session_token, 'sha256'), 'hex')
  for update;
  if not found then
    raise exception 'Participant session not found';
  end if;

  if v_participant.program_status = 'level_complete' and v_participant.current_level = 2 then
    return public.get_participant_state(p_session_token);
  end if;

  if v_participant.program_status <> 'in_progress' or v_participant.current_level <> 2 then
    raise exception 'Level 2 is not accepting ruling submissions';
  end if;

  select * into v_level
  from public.levels
  where event_id = v_participant.event_id and level_number = 2;
  if not found then
    raise exception 'Level 2 not found';
  end if;

  if not p_allow_partial
     and v_level.duration_seconds is not null
     and v_participant.current_level_started_at is not null
     and now() > v_participant.current_level_started_at + make_interval(secs => v_level.duration_seconds + 3) then
    raise exception 'Level 2 time has expired';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'array' then
    raise exception 'Ruling answers must be provided as a list';
  end if;

  for v_question in
    select *
    from public.questions
    where level_id = v_level.id and is_published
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
        raise exception 'Please answer every ruling question before submitting';
      end if;
      continue;
    end if;

    if pg_column_size(v_response) > 8000 then
      raise exception 'Response is too large';
    end if;

    if v_question.correct_answer is null then
      v_score := null;
    else
      v_score := case when v_response = v_question.correct_answer then v_question.points else 0 end;
    end if;

    insert into public.answer_submissions(participant_id, question_id, response_key, response, score)
    values (v_participant.id, v_question.id, 'question:' || v_question.id::text, v_response, v_score)
    on conflict (participant_id, response_key) do nothing;
  end loop;

  update public.participants
  set program_status = 'level_complete',
      current_question_position = 0,
      current_question_started_at = null,
      last_seen_at = now()
  where id = v_participant.id;

  return public.get_participant_state(p_session_token);
end $$;

revoke all on function public.get_participant_state(text) from public;
revoke all on function public.open_level2_evidence(text, uuid) from public;
revoke all on function public.submit_level2_ruling(text, jsonb, boolean) from public;
grant execute on function public.get_participant_state(text) to anon, authenticated;
grant execute on function public.open_level2_evidence(text, uuid) to anon, authenticated;
grant execute on function public.submit_level2_ruling(text, jsonb, boolean) to anon, authenticated;
