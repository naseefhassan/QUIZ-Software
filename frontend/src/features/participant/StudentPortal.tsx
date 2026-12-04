import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Clock3, FileText, RotateCcw, ShieldCheck, Users } from 'lucide-react'
import { supabase, supabaseConfigured } from '../../services/supabase'

type QuizQuestion = { id: string; position: number; kind: string; prompt: string; options: { label: string }[]; correct_answer: unknown; explanation: string | null; is_tricky: boolean }
type ParticipantState = {
  event: { title: string; join_code: string }
  participant: { id: string; name: string; team: string; current_level: number; program_status: 'not_started' | 'in_progress' | 'level_complete' | 'completed'; current_question_position: number }
  level: { id: string; number: number; title: string; instructions: string; time_limit_seconds: number | null; current_question_id: string | null; current_question_started_at: string | null; answers_revealed_at: string | null } | null
  questions: QuizQuestion[]
  evidence: { id: string; title: string; body: string }[]
  responses: { response_key: string; response: unknown; score: number | null; submitted_at: string }[]
  written_responses: { response_key: string; response: unknown; score: number | null; submitted_at: string }[]
}
type Joined = { participant_id: string; session_token: string; event_title: string }
const answerKey = (code: string) => `hr-quiz-session:${code.trim().toUpperCase()}`

export default function StudentPortal() {
  const pathCode = decodeURIComponent(window.location.pathname.split('/')[2] || '')
  const queryCode = new URLSearchParams(window.location.search).get('code') || ''
  const [joinCode, setJoinCode] = useState((pathCode || queryCode).toUpperCase())
  const [name, setName] = useState('')
  const [team, setTeam] = useState('')
  const [token, setToken] = useState(() => localStorage.getItem(answerKey(pathCode || queryCode)) || '')
  const [state, setState] = useState<ParticipantState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('')
  const [written, setWritten] = useState('')
  const [tick, setTick] = useState(Date.now())

  async function loadState(sessionToken: string) {
    if (!supabase) return
    const { data, error: loadError } = await supabase.rpc('get_participant_state', { p_session_token: sessionToken })
    if (loadError) throw loadError
    setState(data as unknown as ParticipantState)
    setError('')
  }

  useEffect(() => {
    if (!token) return
    let active = true
    const refresh = async () => {
      try {
        if (!supabase) return
        const { data, error: refreshError } = await supabase.rpc('get_participant_state', { p_session_token: token })
        if (refreshError) throw refreshError
        if (active) { setState(data as unknown as ParticipantState); setError('') }
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : 'Could not reconnect to the event.') }
    }
    void refresh()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 5000)
    const onFocus = () => { if (document.visibilityState === 'visible') void refresh() }
    window.addEventListener('focus', onFocus)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [token])

  const level = state?.level
  const programStatus = state?.participant.program_status
  const currentQuestion = useMemo(() => level?.current_question_id ? state?.questions.find((question) => question.id === level.current_question_id) ?? null : null, [level?.current_question_id, state?.questions])
  const priorResponse = currentQuestion && state ? state.responses.find((response) => response.response_key === `question:${currentQuestion.id}`) : undefined
  const remaining = level?.current_question_started_at && level.time_limit_seconds
    ? Math.max(0, Math.ceil((new Date(level.current_question_started_at).getTime() + level.time_limit_seconds * 1000 - tick) / 1000))
    : null
  const options = Array.isArray(currentQuestion?.options) ? currentQuestion.options : []
  const revealed = programStatus === 'level_complete' && level?.number === 1

  useEffect(() => {
    setSelected(currentQuestion && token ? localStorage.getItem(`hr-quiz-selection:${token}:${currentQuestion.id}`) || '' : '')
    setWritten(currentQuestion && token ? localStorage.getItem(`hr-quiz-draft:${token}:${currentQuestion.id}`) || '' : '')
  }, [currentQuestion?.id, token])

  useEffect(() => {
    if (!level?.current_question_started_at || !level.time_limit_seconds || programStatus !== 'in_progress') return
    const timer = window.setInterval(() => setTick(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [level?.current_question_started_at, level?.time_limit_seconds, programStatus])

  async function join(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!supabase) return
    setBusy(true); setError('')
    const { data, error: joinError } = await supabase.rpc('join_event', { p_join_code: joinCode.trim().toUpperCase(), p_display_name: name.trim(), p_team_name: team.trim() })
    if (joinError) { setError(joinError.message); setBusy(false); return }
    const result = data as unknown as Joined
    localStorage.setItem(answerKey(joinCode), result.session_token)
    setToken(result.session_token); setBusy(false)
    try { await loadState(result.session_token) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Joined, but could not load the event yet.') }
  }

  async function startProgramme() {
    if (!supabase || !token) return
    setBusy(true); setError('')
    const { data, error: startError } = await supabase.rpc('start_participant_program', { p_session_token: token })
    setBusy(false)
    if (startError) { setError(startError.message); return }
    setState(data as unknown as ParticipantState)
  }

  async function advanceProgramme() {
    if (!supabase || !token || busy) return
    setBusy(true); setError('')
    const { data, error: advanceError } = await supabase.rpc('advance_participant_program', { p_session_token: token })
    setBusy(false)
    if (advanceError) { setError(advanceError.message); return }
    setState(data as unknown as ParticipantState)
  }

  useEffect(() => {
    if (programStatus !== 'in_progress' || remaining !== 0 || priorResponse || busy) return
    const timer = window.setTimeout(() => { void advanceProgramme() }, 2200)
    return () => window.clearTimeout(timer)
  }, [programStatus, remaining, priorResponse, busy, currentQuestion?.id])

  async function submitAnswer(value: unknown) {
    if (!supabase || !token || !currentQuestion || remaining === 0) return
    setBusy(true); setError('')
    const responseValue = currentQuestion.kind === 'green_red' && typeof value === 'string' ? (value.toLowerCase().startsWith('red') ? 'Red' : 'Green') : value
    const { error: submitError } = await supabase.rpc('submit_quiz_answer', { p_session_token: token, p_question_id: currentQuestion.id, p_response: responseValue as never })
    setBusy(false)
    if (submitError) { setError(submitError.message); return }
    localStorage.removeItem(`hr-quiz-selection:${token}:${currentQuestion.id}`)
    localStorage.removeItem(`hr-quiz-draft:${token}:${currentQuestion.id}`)
    setSelected(''); setWritten('')
    await loadState(token)
  }

  function resumeFromStart() {
    localStorage.removeItem(answerKey(joinCode)); setToken(''); setState(null); setError('')
  }

  if (!supabaseConfigured) return <main className="student-shell"><section className="student-card"><div className="student-brand">p</div><h1>Event setup in progress</h1><p>The organizer needs to connect the event database before students can join.</p></section></main>
  if (!token) return <main className="student-shell"><section className="student-card join-card"><div className="student-brand">p</div><div className="student-kicker">HR FEST · STUDENT CHALLENGE</div><h1>Join the challenge</h1><p>Enter your event code and details to join. Your progress will be saved so you can resume if the page refreshes.</p><form onSubmit={join} className="student-form"><label>Event code<input required autoCapitalize="characters" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder="e.g. HRFEST26" maxLength={16}/></label><label>Your name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Name you want the organizer to see" maxLength={80}/></label><label>Team name <span>Optional</span><input value={team} onChange={(event) => setTeam(event.target.value)} placeholder="Leave blank if playing individually" maxLength={80}/></label>{error && <div className="student-error">{error}</div>}<button className="student-primary" disabled={busy}>{busy ? 'Joining…' : 'Join event'} <ArrowRight size={16}/></button></form><div className="student-privacy"><ShieldCheck size={14}/> Your answers are saved securely for the event organizer.</div></section><div className="student-footer">People First <span>·</span> HR Fest</div></main>

  if (!state || !level || !programStatus) return <main className="student-shell"><section className="student-card"><div className="student-brand">p</div><div className="student-kicker">RECONNECTING TO YOUR EVENT</div><h1>Loading your place…</h1>{error && <div className="student-error">{error}</div>}<button className="student-secondary" onClick={() => void loadState(token)}><RotateCcw size={15}/> Try again</button></section></main>

  const questionNumber = currentQuestion?.position ?? 0
  const totalQuestions = state.questions.length
  return <main className="student-shell quiz-shell"><header className="student-top"><div className="student-brand small-brand">p</div><div className="student-event-title"><strong>{state.event.title}</strong><span>{state.participant.team || 'Individual participant'}</span></div><div className="student-sync"><i/> Progress saved</div></header><section className="student-content"><div className="student-welcome"><div><div className="student-kicker">WELCOME, {state.participant.name.toUpperCase()}</div><h1>{programStatus === 'completed' ? 'Programme complete' : level.title}</h1><p>{programStatus === 'not_started' ? 'Start once when you are ready. Each question timer begins as you start or move to the next question.' : level.instructions || 'Submit each answer to continue. The timer will move you forward if time runs out.'}</p></div><div className="student-level-badge">LEVEL {level.number} / 3</div></div>
    {state.evidence.length > 0 && programStatus === 'in_progress' && <details className="student-evidence"><summary><FileText size={15}/> Employee file evidence <span>{state.evidence.length} items</span></summary><div>{state.evidence.map((item) => <article key={item.id}><strong>{item.title}</strong><p>{item.body}</p></article>)}</div></details>}
    {programStatus === 'not_started' ? <div className="student-wait"><div className="wait-pulse"/><div className="student-kicker">READY WHEN YOU ARE</div><h2>Start the programme</h2><p>Your timer begins when you click. After you submit an answer, continue whenever you’re ready. If time runs out, we’ll move you forward automatically.</p>{error && <div className="student-error">{error}</div>}<button className="student-primary start-programme" disabled={busy} onClick={() => void startProgramme()}>{busy ? 'Starting…' : 'Start programme'} <ArrowRight size={16}/></button></div>
      : programStatus === 'completed' ? <div className="student-wait"><div className="wait-check"><Check size={19}/></div><div className="student-kicker">ALL DONE</div><h2>Thanks for taking part.</h2><p>Your responses are saved. The organizer will review the written parts and final results.</p></div>
      : programStatus === 'level_complete' ? revealed ? <section className="student-reveal"><div className="reveal-banner"><div><div className="student-kicker">LEVEL 1 ANSWER REVEAL</div><h2>Answers and explanations</h2></div><span><Check size={16}/> Complete</span></div>{state.questions.map((question) => <article className="reveal-question" key={question.id}><div className="student-kicker">SITUATION {question.position}{question.is_tricky ? ' · CONTEXT MATTERS' : ''}</div><p>{question.prompt}</p><div className="correct-answer"><strong>Best answer</strong><span>{question.correct_answer ? String(question.correct_answer) : 'Organizer-reviewed response'}</span></div>{question.explanation && <div className="question-explanation">{question.explanation}</div>}</article>)}<div className="continue-programme">{error && <div className="student-error">{error}</div>}<button className="student-primary" disabled={busy} onClick={() => void advanceProgramme()}>{busy ? 'Continuing…' : 'Continue to Level 2'} <ArrowRight size={16}/></button></div></section> : <div className="student-wait"><div className="wait-check"><Check size={19}/></div><div className="student-kicker">LEVEL {level.number} COMPLETE</div><h2>Continue the programme</h2><p>Your answers are saved. Move on when you’re ready.</p>{error && <div className="student-error">{error}</div>}<button className="student-primary start-programme" disabled={busy} onClick={() => void advanceProgramme()}>{busy ? 'Continuing…' : 'Continue'} <ArrowRight size={16}/></button></div>
      : currentQuestion ? <section className="live-question"><div className="question-progress"><div><span>QUESTION {questionNumber} <small>OF {totalQuestions}</small></span><span className="participant-live"><i/> IN PROGRESS</span></div><div className="student-progress-track"><i style={{width:`${Math.min(100,questionNumber/Math.max(totalQuestions,1)*100)}%`}}/></div></div><article className="question-card"><div className="question-meta"><span>LEVEL {level.number} · {currentQuestion.kind.replace('_',' ').toUpperCase()}</span>{remaining !== null && <div className={`student-timer ${remaining <= 5 ? 'timer-low' : ''}`}><Clock3 size={15}/><strong>{remaining > 0 ? `${remaining}s` : 'Time up'}</strong></div>}</div><h2>{currentQuestion.prompt}</h2>{currentQuestion.is_tricky && <div className="tricky-hint"><FileText size={14}/> This situation may depend on context. Consider what else HR should check.</div>}
        {priorResponse ? <div className="answer-saved"><div className="answer-saved-icon"><Check size={18}/></div><h3>Answer saved</h3><p>Continue to the next question when you are ready. You don’t need to wait for the timer.</p><div className="saved-response"><span>Your response</span><strong>{String(priorResponse.response)}</strong></div>{error && <div className="student-error">{error}</div>}<button className="student-primary next-question" disabled={busy} onClick={() => void advanceProgramme()}>{busy ? 'Loading…' : level.number === 1 && questionNumber === totalQuestions ? 'View answers' : level.number < 3 && questionNumber === totalQuestions ? 'Continue to next level' : 'Next question'} <ArrowRight size={16}/></button></div>
        : remaining === 0 ? <div className="answer-saved timeout-card"><div className="student-kicker">TIME IS UP</div><h3>Moving to the next question…</h3><p>{error || 'Your answer was not received. We’ll continue automatically.'}</p>{error && <button className="student-secondary" onClick={() => void advanceProgramme()}>Try again</button>}</div>
        : currentQuestion.kind === 'green_red' || (options.length > 0 && currentQuestion.kind === 'multiple_choice') ? <div className="student-options">{options.map((option,index) => {const label=typeof option?.label==='string'?option.label:String(option);const isGreen=label.toLowerCase().startsWith('green');const isRed=label.toLowerCase().startsWith('red');return <button key={index} className={`student-option ${isGreen?'green-option':isRed?'red-option':'choice-option'} ${selected===label?'selected':''}`} onClick={()=>{setSelected(label);localStorage.setItem(`hr-quiz-selection:${token}:${currentQuestion.id}`,label)}}><span className="choice-mark">{isGreen?'G':isRed?'R':String.fromCharCode(65+index)}</span><strong>{isGreen?'GREEN · Professionally acceptable':isRed?'RED · Professionally unacceptable':label}</strong><span className="select-dot"/></button>})}{error && <div className="student-error">{error}</div>}<button className="student-primary submit-response" disabled={!selected||busy} onClick={()=>void submitAnswer(selected)}>{busy?'Saving…':'Submit answer'} <ArrowRight size={16}/></button></div> : <div className="student-written"><label>Your response<textarea value={written} onChange={(event)=>{setWritten(event.target.value);localStorage.setItem(`hr-quiz-draft:${token}:${currentQuestion.id}`,event.target.value)}} rows={6} maxLength={3000} placeholder="Use the evidence and explain your reasoning…"/></label><div className="written-footer"><span>{written.length}/3000 characters</span><button className="student-primary" disabled={!written.trim()||busy} onClick={()=>void submitAnswer(written.trim())}>{busy?'Saving…':'Submit answer'} <ArrowRight size={16}/></button></div></div>}
      </article></section> : <div className="student-wait"><div className="wait-pulse"/><div className="student-kicker">READY</div><h2>Loading your next question</h2><p>Progress is saved. Refresh this page if it does not appear shortly.</p></div>}
    <footer className="student-session-foot"><span><ShieldCheck size={14}/> Refresh safe · answers save when submitted</span><button onClick={resumeFromStart}>This isn’t me</button></footer></section></main>
}
