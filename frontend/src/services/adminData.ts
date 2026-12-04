import { supabase } from './supabase'

export type EventRow = { id: string; title: string; join_code: string; status: string; participant_limit: number }
export type LevelRow = { id: string; event_id: string; level_number: number; title: string; instructions: string; status: string; duration_seconds: number | null; current_question_id: string | null; current_question_started_at: string | null; answers_revealed_at: string | null }
export type QuestionRow = {
  id: string; level_id: string; position: number; kind: string; prompt: string
  options: unknown[]; correct_answer: unknown; explanation: string; is_tricky: boolean
  points: number; is_published: boolean; time_limit_seconds: number
}
export type ParticipantRow = { id: string; display_name: string; team_name: string; program_status: string; current_level: number; joined_at: string; last_seen_at: string }
export type SubmissionRow = { participant_id: string; question_id: string | null; response: unknown; score: number | null; submitted_at: string }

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
  const { data: event, error: eventError } = await supabase.from('events').select('id,title,join_code,status,participant_limit').eq('id', eventId).single()
  if (eventError) throw eventError
  const { data: levels, error: levelError } = await supabase.from('levels').select('id,event_id,level_number,title,instructions,status,duration_seconds,current_question_id,current_question_started_at,answers_revealed_at').eq('event_id', eventId).order('level_number')
  if (levelError) throw levelError
  const rows = await Promise.all((levels ?? []).map(async (level) => {
    const result = await supabase!.from('questions').select('*').eq('level_id', level.id).order('position')
    if (result.error) throw result.error
    return (result.data ?? []) as QuestionRow[]
  }))
  const { data: participants, error: participantError } = await supabase.from('participants').select('id,display_name,team_name,program_status,current_level,joined_at,last_seen_at').eq('event_id', eventId).order('joined_at', { ascending: false })
  if (participantError) throw participantError
  const participantIds = (participants ?? []).map((participant) => participant.id)
  const { data: submissions, error: submissionError } = participantIds.length
    ? await supabase.from('answer_submissions').select('participant_id,question_id,response,score,submitted_at').in('participant_id', participantIds)
    : { data: [], error: null }
  if (submissionError) throw submissionError
  return { eventId, event, levels: (levels ?? []) as LevelRow[], questions: rows.flat(), participants: (participants ?? []) as ParticipantRow[], submissions: (submissions ?? []) as SubmissionRow[] }
}



