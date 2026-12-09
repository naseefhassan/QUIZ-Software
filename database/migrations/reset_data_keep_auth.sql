-- Manual reset query (NOT a numbered schema migration).
-- Run manually in Supabase Dashboard -> SQL Editor when you want to wipe all
-- quiz data while keeping admin login accounts (auth.users) and schema intact.

truncate table
  public.tie_breaker_submissions,
  public.tie_breaker_questions,
  public.participant_evidence_opens,
  public.written_responses,
  public.answer_submissions,
  public.participants,
  public.evidence_items,
  public.questions,
  public.levels,
  public.event_admins,
  public.events
cascade;

-- Alternative: uncomment and run ONLY the line below if you want to clear
-- test participants and answers while keeping your event and questions:
-- truncate table public.participants cascade;
