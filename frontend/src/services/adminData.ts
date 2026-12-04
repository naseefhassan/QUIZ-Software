import { supabase } from './supabase'

export type EventRow = { id: string; title: string; join_code: string; status: string; participant_limit: number }
export type LevelRow = { id: string; event_id: string; level_number: number; title: string; status: string; time_limit_seconds: number | null; current_question_id: string | null; current_question_started_at: string | null; answers_revealed_at: string | null }
export type QuestionRow = {
  id: string; level_id: string; position: number; kind: string; prompt: string
  options: unknown[]; correct_answer: unknown; explanation: string; is_tricky: boolean
  points: number; is_published: boolean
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
  const { data: event, error: eventError } = await supabase.from('events').select('id,title,join_code,status,participant_limit').eq('id', eventId).single()
  if (eventError) throw eventError
  const { data: levels, error: levelError } = await supabase.from('levels').select('id,event_id,level_number,title,status,time_limit_seconds,current_question_id,current_question_started_at,answers_revealed_at').eq('event_id', eventId).order('level_number')
  if (levelError) throw levelError
  const rows = await Promise.all((levels ?? []).map(async (level) => {
    const result = await supabase!.from('questions').select('*').eq('level_id', level.id).order('position')
    if (result.error) throw result.error
    return (result.data ?? []) as QuestionRow[]
  }))
  return { eventId, event, levels: (levels ?? []) as LevelRow[], questions: rows.flat() }
}



