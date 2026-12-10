import { supabase } from './supabase'

export type EventRow = {
  id: string
  title: string
  join_code: string
  status: string
  participant_limit: number
  tie_breaker_status?: 'draft' | 'live' | 'closed'
  tie_breaker_duration_seconds?: number
  tie_breaker_started_at?: string | null
  tie_breaker_target?: 'all_completed' | 'selected'
  tie_breaker_participant_ids?: string[]
}
export type LevelRow = {
  id: string; event_id: string; level_number: number; title: string; instructions: string
  case_prompt: string; action_points_budget: number
  status: string; duration_seconds: number | null; current_question_id: string | null
  current_question_started_at: string | null; answers_revealed_at: string | null
}
export type QuestionRow = {
  id: string; level_id: string; position: number; kind: string; prompt: string
  options: unknown[]; correct_answer: unknown; explanation: string; is_tricky: boolean
  points: number; is_published: boolean; time_limit_seconds: number
}
export type EvidenceItemRow = {
  id: string; level_id: string; position: number; title: string; body: string
  icon: string; ap_cost: number; points: number; is_biased: boolean; bias_note: string
  is_secret: boolean; revealed_at: string | null
}
export type ParticipantEvidenceOpenRow = {
  participant_id: string; evidence_id: string; ap_spent: number; score: number; opened_at: string
}
export type ParticipantRow = {
  id: string
  display_name: string
  team_name: string
  program_status: string
  current_level: number
  started_at: string | null
  joined_at: string
  last_seen_at: string
  tie_breaker_started_at?: string | null
  tie_breaker_submitted_at?: string | null
}
export type SubmissionRow = { participant_id: string; question_id: string | null; response: unknown; score: number | null; submitted_at: string }
export type TieBreakerQuestionRow = {
  id: string
  event_id: string
  position: number
  prompt: string
  options: unknown[]
  correct_answer: unknown
  points: number
  is_published: boolean
}
export type TieBreakerSubmissionRow = {
  participant_id: string
  question_id: string
  response: unknown
  score: number
  submitted_at: string
}

/** Format a submitted or correct choice value, resolving green_red keys to their configured label. */
export function formatQuestionChoiceLabel(
  question: { kind?: string; options?: unknown[] },
  raw: unknown,
): string {
  if (raw == null) return 'No answer submitted'
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw)
  if (question.kind === 'green_red') {
    const isRed = text.toLowerCase().startsWith('red')
    const options = Array.isArray(question.options) ? question.options : []
    const match = options.find((opt) => {
      const label = typeof opt === 'object' && opt !== null ? (opt as { label?: string }).label : undefined
      return typeof label === 'string' && label.toLowerCase().startsWith(isRed ? 'red' : 'green')
    }) as { description?: string } | undefined
    if (match?.description?.trim()) return match.description.trim()
    return isRed ? 'Professionally unacceptable' : 'Professionally acceptable'
  }
  return text
}

/** Compute the highest positive evidence score achievable within the Action Points budget. */
export function maxEvidencePointsWithinBudget(items: { ap_cost: number; points: number }[], budget: number): number {
  const cap = Math.max(0, Math.min(200, Math.floor(budget)))
  const dp = new Array<number>(cap + 1).fill(0)
  for (const item of items) {
    const cost = Math.max(1, Math.floor(Number(item.ap_cost) || 1))
    const value = Number(item.points) || 0
    if (value <= 0 || cost > cap) continue
    for (let w = cap; w >= cost; w -= 1) {
      dp[w] = Math.max(dp[w], dp[w - cost] + value)
    }
  }
  return dp[cap]
}

export async function loadAdminEvent(userId: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  let { data: membership, error } = await supabase.from('event_admins').select('event_id').eq('user_id', userId).limit(1).maybeSingle()
  if (error) throw error
  let eventId = membership?.event_id
  if (!eventId) {
    const created = await supabase.rpc('create_event', { p_title: 'HR Fest 2026', p_join_code: 'HRFEST26', p_participant_limit: 100 })
    if (created.error) {
      const retry = await supabase.from('event_admins').select('event_id').eq('user_id', userId).limit(1).maybeSingle()
      if (retry.error || !retry.data) throw created.error
      eventId = retry.data.event_id
    } else eventId = created.data
  }
  const { data: event, error: eventError } = await supabase
    .from('events')
    .select('id,title,join_code,status,participant_limit,tie_breaker_status,tie_breaker_duration_seconds,tie_breaker_started_at,tie_breaker_target,tie_breaker_participant_ids')
    .eq('id', eventId)
    .single()
  if (eventError) throw eventError
  const { data: levels, error: levelError } = await supabase
    .from('levels')
    .select('id,event_id,level_number,title,instructions,case_prompt,action_points_budget,status,duration_seconds,current_question_id,current_question_started_at,answers_revealed_at')
    .eq('event_id', eventId)
    .order('level_number')
  if (levelError) throw levelError
  const levelList = (levels ?? []) as LevelRow[]
  const levelIds = levelList.map((level) => level.id)
  const [questionRows, evidenceResult, tieBreakerQuestionsResult] = await Promise.all([
    Promise.all(levelList.map(async (level) => {
      const result = await supabase!.from('questions').select('*').eq('level_id', level.id).order('position')
      if (result.error) throw result.error
      return (result.data ?? []) as QuestionRow[]
    })),
    levelIds.length
      ? supabase.from('evidence_items').select('id,level_id,position,title,body,icon,ap_cost,points,is_biased,bias_note,is_secret,revealed_at').in('level_id', levelIds).order('position')
      : Promise.resolve({ data: [], error: null }),
    supabase.from('tie_breaker_questions').select('id,event_id,position,prompt,options,correct_answer,points,is_published').eq('event_id', eventId).order('position'),
  ])
  if (evidenceResult.error) throw evidenceResult.error
  if (tieBreakerQuestionsResult.error) throw tieBreakerQuestionsResult.error
  const { data: participants, error: participantError } = await supabase
    .from('participants')
    .select('id,display_name,team_name,program_status,current_level,started_at,joined_at,last_seen_at,tie_breaker_started_at,tie_breaker_submitted_at')
    .eq('event_id', eventId)
    .order('joined_at', { ascending: false })
  if (participantError) throw participantError
  const participantIds = (participants ?? []).map((participant) => participant.id)
  const [submissionResult, evidenceOpenResult, tieBreakerSubmissionsResult] = participantIds.length
    ? await Promise.all([
        supabase.from('answer_submissions').select('participant_id,question_id,response,score,submitted_at').in('participant_id', participantIds),
        supabase.from('participant_evidence_opens').select('participant_id,evidence_id,ap_spent,score,opened_at').in('participant_id', participantIds),
        supabase.from('tie_breaker_submissions').select('participant_id,question_id,response,score,submitted_at').in('participant_id', participantIds),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }]
  if (submissionResult.error) throw submissionResult.error
  if (evidenceOpenResult.error) throw evidenceOpenResult.error
  if (tieBreakerSubmissionsResult.error) throw tieBreakerSubmissionsResult.error
  return {
    eventId,
    event,
    levels: levelList,
    questions: questionRows.flat(),
    evidenceItems: (evidenceResult.data ?? []) as EvidenceItemRow[],
    participants: (participants ?? []) as ParticipantRow[],
    submissions: (submissionResult.data ?? []) as SubmissionRow[],
    evidenceOpens: (evidenceOpenResult.data ?? []) as ParticipantEvidenceOpenRow[],
    tieBreakerQuestions: (tieBreakerQuestionsResult.data ?? []) as TieBreakerQuestionRow[],
    tieBreakerSubmissions: (tieBreakerSubmissionsResult.data ?? []) as TieBreakerSubmissionRow[],
  }
}
