-- HR Expo Quiz: initial Supabase schema
-- Apply with Supabase CLI: supabase db push (after linking your project)
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  join_code text not null unique,
  status text not null default 'draft' check (status in ('draft','published','closed')),
  participant_limit integer not null default 100 check (participant_limit between 1 and 10000),
  settings jsonb not null default '{}'::jsonb,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.event_admins (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','admin','reviewer')),
  created_at timestamptz not null default now(),
  primary key (event_id,user_id)
);

create table if not exists public.levels (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  level_number smallint not null check (level_number between 1 and 3),
  title text not null,
  instructions text not null default '',
  status text not null default 'draft' check (status in ('draft','ready','live','completed','locked')),
  time_limit_seconds integer check (time_limit_seconds is null or time_limit_seconds > 0),
  current_question_id uuid,
  current_question_started_at timestamptz,
  answers_revealed_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id,level_number)
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  level_id uuid not null references public.levels(id) on delete cascade,
  position integer not null,
  kind text not null default 'green_red' check (kind in ('green_red','multiple_choice','short_text','action_plan')),
  prompt text not null,
  options jsonb not null default '[]'::jsonb,
  correct_answer jsonb,
  explanation text not null default '',
  is_tricky boolean not null default false,
  points numeric(6,2) not null default 1 check (points >= 0),
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (level_id,position)
);

alter table public.levels drop constraint if exists levels_current_question_id_fkey;
alter table public.levels add constraint levels_current_question_id_fkey
  foreign key (current_question_id) references public.questions(id) on delete set null;

create table if not exists public.evidence_items (
  id uuid primary key default gen_random_uuid(),
  level_id uuid not null references public.levels(id) on delete cascade,
  position integer not null,
  title text not null,
  body text not null default '',
  is_secret boolean not null default false,
  revealed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (level_id,position)
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  display_name text not null,
  team_name text not null default '',
  session_token_hash text not null unique,
  current_level smallint not null default 1 check (current_level between 1 and 3),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (event_id,display_name,team_name)
);

create table if not exists public.answer_submissions (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete cascade,
  question_id uuid references public.questions(id) on delete cascade,
  response_key text not null,
  response jsonb not null,
  score numeric(7,2),
  submitted_at timestamptz not null default now(),
  unique (participant_id,response_key)
);

create table if not exists public.written_responses (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete cascade,
  level_id uuid not null references public.levels(id) on delete cascade,
  response_key text not null,
  response jsonb not null,
  score numeric(7,2),
  reviewer_id uuid references auth.users(id),
  reviewer_notes text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (participant_id,level_id,response_key)
);

create index if not exists levels_event_idx on public.levels(event_id,level_number);
create index if not exists questions_level_idx on public.questions(level_id,position);
create index if not exists participants_event_idx on public.participants(event_id,joined_at);
create index if not exists answers_participant_idx on public.answer_submissions(participant_id,submitted_at);
create index if not exists written_level_idx on public.written_responses(level_id,submitted_at);

create or replace function public.is_event_admin(p_event_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.event_admins ea where ea.event_id=p_event_id and ea.user_id=auth.uid()) $$;

create or replace function public.create_event(p_title text, p_join_code text, p_participant_limit integer default 100)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_event_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if length(trim(p_title)) not between 2 and 120 then raise exception 'Event title must be 2 to 120 characters'; end if;
  if length(regexp_replace(p_join_code,'[^A-Za-z0-9]','','g')) not between 4 and 16 then raise exception 'Join code must contain 4 to 16 letters or numbers'; end if;
  insert into public.events(title,join_code,participant_limit,created_by)
    values(trim(p_title),upper(regexp_replace(p_join_code,'[^A-Za-z0-9]','','g')),coalesce(p_participant_limit,100),auth.uid()) returning id into v_event_id;
  insert into public.event_admins(event_id,user_id,role) values(v_event_id,auth.uid(),'owner');
  insert into public.levels(event_id,level_number,title,status,time_limit_seconds) values
    (v_event_id,1,'The HR instinct test','ready',15),
    (v_event_id,2,'The missing employee file','locked',720),
    (v_event_id,3,'The HR emergency room','locked',900);
  return v_event_id;
end $$;

create or replace function public.join_event(p_join_code text,p_display_name text,p_team_name text default '')
returns jsonb language plpgsql security definer set search_path = public, extensions
as $$
declare v_event public.events%rowtype; v_participant_id uuid; v_token text;
begin
  select * into v_event from public.events where join_code=upper(trim(p_join_code)) and status='published';
  if not found then raise exception 'This event is not open'; end if;
  if length(trim(p_display_name)) not between 2 and 80 then raise exception 'Enter a name between 2 and 80 characters'; end if;
  if length(trim(coalesce(p_team_name,''))) > 80 then raise exception 'Team name is too long'; end if;
  if (select count(*) from public.participants where event_id=v_event.id) >= v_event.participant_limit then raise exception 'This event has reached its participant limit'; end if;
  v_token := encode(extensions.gen_random_bytes(32),'hex');
  insert into public.participants(event_id,display_name,team_name,session_token_hash)
    values(v_event.id,trim(p_display_name),trim(coalesce(p_team_name,'')),encode(extensions.digest(v_token,'sha256'),'hex'))
    returning id into v_participant_id;
  return jsonb_build_object('participant_id',v_participant_id,'session_token',v_token,'event_title',v_event.title);
end $$;

create or replace function public.get_participant_state(p_session_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions
as $$
declare v_participant public.participants%rowtype; v_level public.levels%rowtype;
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  update public.participants set last_seen_at=now() where id=v_participant.id;
  select * into v_level from public.levels where event_id=v_participant.event_id and level_number=v_participant.current_level;
  return jsonb_build_object(
    'participant',jsonb_build_object('id',v_participant.id,'name',v_participant.display_name,'team',v_participant.team_name,'current_level',v_participant.current_level),
    'level',case when v_level.id is null then null else jsonb_build_object('id',v_level.id,'number',v_level.level_number,'title',v_level.title,'instructions',v_level.instructions,'status',v_level.status,'time_limit_seconds',v_level.time_limit_seconds,'current_question_id',v_level.current_question_id,'current_question_started_at',v_level.current_question_started_at,'answers_revealed_at',v_level.answers_revealed_at) end,
    'questions',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'position',q.position,'kind',q.kind,'prompt',q.prompt,'options',q.options,'explanation',case when v_level.answers_revealed_at is not null then q.explanation else null end,'is_tricky',q.is_tricky,'points',q.points) order by q.position) from public.questions q where q.level_id=v_level.id and q.is_published), '[]'::jsonb),
    'evidence',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'position',e.position,'title',e.title,'body',e.body) order by e.position) from public.evidence_items e where e.level_id=v_level.id and (not e.is_secret or e.revealed_at is not null)), '[]'::jsonb),
    'responses',coalesce((select jsonb_agg(jsonb_build_object('response_key',a.response_key,'response',a.response,'score',a.score,'submitted_at',a.submitted_at)) from public.answer_submissions a where a.participant_id=v_participant.id), '[]'::jsonb)
  );
end $$;

create or replace function public.submit_quiz_answer(p_session_token text,p_question_id uuid,p_response jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions
as $$
declare v_participant public.participants%rowtype; v_question public.questions%rowtype; v_level public.levels%rowtype; v_score numeric;
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  select q.* into v_question from public.questions q join public.levels l on l.id=q.level_id
    where q.id=p_question_id and q.is_published and l.event_id=v_participant.event_id and l.status='live' and l.current_question_id=q.id;
  if not found then raise exception 'This question is not accepting answers'; end if;
  select * into v_level from public.levels where id=v_question.level_id;
  if v_level.current_question_started_at is null or now() > v_level.current_question_started_at + make_interval(secs=>coalesce(v_level.time_limit_seconds,900)) then raise exception 'The answer deadline has passed'; end if;
  if v_question.correct_answer is null then v_score := null; else v_score := case when p_response=v_question.correct_answer then v_question.points else 0 end; end if;
  insert into public.answer_submissions(participant_id,question_id,response_key,response,score)
    values(v_participant.id,v_question.id,'question:'||v_question.id::text,p_response,v_score)
    on conflict(participant_id,response_key) do nothing;
  return jsonb_build_object('accepted',true,'saved_at',now());
end $$;

create or replace function public.submit_written_response(p_session_token text,p_level_number smallint,p_response_key text,p_response jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions
as $$
declare v_participant public.participants%rowtype; v_level public.levels%rowtype;
begin
  select * into v_participant from public.participants where session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex');
  if not found then raise exception 'Participant session not found'; end if;
  select * into v_level from public.levels where event_id=v_participant.event_id and level_number=p_level_number and status='live';
  if not found then raise exception 'This level is not accepting responses'; end if;
  if length(trim(p_response_key)) not between 1 and 48 then raise exception 'Invalid response step'; end if;
  insert into public.written_responses(participant_id,level_id,response_key,response)
    values(v_participant.id,v_level.id,p_response_key,p_response)
    on conflict(participant_id,level_id,response_key) do update set response=excluded.response,submitted_at=now();
  return jsonb_build_object('accepted',true,'saved_at',now());
end $$;

alter table public.events enable row level security;
alter table public.event_admins enable row level security;
alter table public.levels enable row level security;
alter table public.questions enable row level security;
alter table public.evidence_items enable row level security;
alter table public.participants enable row level security;
alter table public.answer_submissions enable row level security;
alter table public.written_responses enable row level security;

create policy "Admins read own events" on public.events for select to authenticated using(public.is_event_admin(id));
create policy "Admins update own events" on public.events for update to authenticated using(public.is_event_admin(id)) with check(public.is_event_admin(id));
create policy "Users read own event memberships" on public.event_admins for select to authenticated using(user_id=auth.uid() or public.is_event_admin(event_id));
create policy "Admins manage levels" on public.levels for all to authenticated using(public.is_event_admin(event_id)) with check(public.is_event_admin(event_id));
create policy "Admins manage questions" on public.questions for all to authenticated using(exists(select 1 from public.levels l where l.id=level_id and public.is_event_admin(l.event_id))) with check(exists(select 1 from public.levels l where l.id=level_id and public.is_event_admin(l.event_id)));
create policy "Admins manage evidence" on public.evidence_items for all to authenticated using(exists(select 1 from public.levels l where l.id=level_id and public.is_event_admin(l.event_id))) with check(exists(select 1 from public.levels l where l.id=level_id and public.is_event_admin(l.event_id)));
create policy "Admins read participants" on public.participants for select to authenticated using(public.is_event_admin(event_id));
create policy "Admins read answer submissions" on public.answer_submissions for select to authenticated using(exists(select 1 from public.participants p where p.id=participant_id and public.is_event_admin(p.event_id)));
create policy "Admins review written responses" on public.written_responses for all to authenticated using(exists(select 1 from public.levels l where l.id=level_id and public.is_event_admin(l.event_id))) with check(exists(select 1 from public.levels l where l.id=level_id and public.is_event_admin(l.event_id)));

revoke all on public.events,public.event_admins,public.levels,public.questions,public.evidence_items,public.participants,public.answer_submissions,public.written_responses from anon,authenticated;
grant select,update on public.events to authenticated;
grant select on public.event_admins to authenticated;
grant select,insert,update,delete on public.levels,public.questions,public.evidence_items to authenticated;
grant select on public.participants,public.answer_submissions to authenticated;
grant select,insert,update on public.written_responses to authenticated;
grant execute on function public.is_event_admin(uuid) to authenticated;
grant execute on function public.create_event(text,text,integer) to authenticated;
grant execute on function public.join_event(text,text,text) to anon,authenticated;
grant execute on function public.get_participant_state(text) to anon,authenticated;
grant execute on function public.submit_quiz_answer(text,uuid,jsonb) to anon,authenticated;
grant execute on function public.submit_written_response(text,smallint,text,jsonb) to anon,authenticated;
