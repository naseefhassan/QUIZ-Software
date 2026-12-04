import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Clock3, FileText, LoaderCircle, RotateCcw, ShieldCheck, Users } from 'lucide-react'
import { supabase, supabaseConfigured } from '../../services/supabase'

type QuizQuestion = { id: string; position: number; kind: string; prompt: string; options: { label: string; description?: string }[]; correct_answer: unknown; explanation: string | null; is_tricky: boolean; time_limit_seconds: number }
type ParticipantState = {
  event: { title: string; join_code: string }
  participant: { id: string; name: string; team: string; current_level: number; program_status: 'not_started' | 'level_intro' | 'in_progress' | 'level_complete' | 'completed'; current_question_position: number }
  level: { id: string; number: number; title: string; instructions: string; duration_seconds: number | null; current_question_id: string | null; current_question_started_at: string | null; started_at: string | null; answers_revealed_at: string | null } | null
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
  const remaining = level?.current_question_started_at && currentQuestion?.time_limit_seconds
    ? Math.max(0, Math.ceil((new Date(level.current_question_started_at).getTime() + currentQuestion.time_limit_seconds * 1000 - tick) / 1000))
    : null
  const levelRemaining = level?.started_at && level.duration_seconds
    ? Math.max(0, Math.ceil((new Date(level.started_at).getTime() + level.duration_seconds * 1000 - tick) / 1000))
    : null
  const options = Array.isArray(currentQuestion?.options) ? currentQuestion.options : []
  const revealed = programStatus === 'level_complete' && level?.number === 1

  useEffect(() => {
    setSelected(currentQuestion && token ? localStorage.getItem(`hr-quiz-selection:${token}:${currentQuestion.id}`) || '' : '')
  }, [currentQuestion?.id, token])

  useEffect(() => {
    if (!level?.current_question_started_at || programStatus !== 'in_progress') return
    const timer = window.setInterval(() => setTick(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [level?.current_question_started_at, programStatus])

  async function join(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!supabase) return
    setBusy(true); setError('')
    try {
      const { data, error: joinError } = await supabase.rpc('join_event', { p_join_code: joinCode.trim().toUpperCase(), p_display_name: name.trim(), p_team_name: team.trim() })
      if (joinError) throw joinError
      const result = data as unknown as Joined
      localStorage.setItem(answerKey(joinCode), result.session_token)
      setToken(result.session_token)
      await loadState(result.session_token)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not join the event.') }
    finally { setBusy(false) }
  }

  async function startProgramme() {
    if (!supabase || !token) return
    setBusy(true); setError('')
    try {
      const { data, error: startError } = await supabase.rpc('start_participant_program', { p_session_token: token })
      if (startError) throw startError
      setState(data as unknown as ParticipantState)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not start the programme.') }
    finally { setBusy(false) }
  }

  async function advanceProgramme() {
    if (!supabase || !token || busy) return
    setBusy(true); setError('')
    try {
      const { data, error: advanceError } = await supabase.rpc('advance_participant_program', { p_session_token: token })
      if (advanceError) throw advanceError
      setState(data as unknown as ParticipantState)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not continue the programme.') }
    finally { setBusy(false) }
  }

  useEffect(() => {
    if (programStatus !== 'in_progress' || remaining !== 0 || priorResponse || busy) return
    const timer = window.setTimeout(() => { void advanceProgramme() }, 2200)
    return () => window.clearTimeout(timer)
  }, [programStatus, remaining, priorResponse, busy, currentQuestion?.id])

  useEffect(() => {
    if (programStatus !== 'in_progress' || !priorResponse || busy) return
    const timer = window.setTimeout(() => { void advanceProgramme() }, 350)
    return () => window.clearTimeout(timer)
  }, [programStatus, level?.number, priorResponse, busy, currentQuestion?.id])

  useEffect(() => {
    if (programStatus !== 'in_progress' || levelRemaining !== 0 || busy) return
    const timer = window.setTimeout(() => { void advanceProgramme() }, 1200)
    return () => window.clearTimeout(timer)
  }, [programStatus, levelRemaining, busy, currentQuestion?.id])

  async function submitAnswer(value: unknown) {
    if (!supabase || !token || !currentQuestion || remaining === 0 || levelRemaining === 0) return
    setBusy(true); setError('')
    const responseValue = currentQuestion.kind === 'green_red' && typeof value === 'string' ? (value.toLowerCase().startsWith('red') ? 'Red' : 'Green') : value
    try {
      const { error: submitError } = await supabase.rpc('submit_quiz_answer', { p_session_token: token, p_question_id: currentQuestion.id, p_response: responseValue as never })
      if (submitError) throw submitError
      localStorage.removeItem(`hr-quiz-selection:${token}:${currentQuestion.id}`)
      setSelected('')
      const { data, error: advanceError } = await supabase.rpc('advance_participant_program', { p_session_token: token })
      if (advanceError) throw advanceError
      setState(data as unknown as ParticipantState)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save your answer.') }
    finally { setBusy(false) }
  }

  function resumeFromStart() {
    localStorage.removeItem(answerKey(joinCode)); setToken(''); setState(null); setError('')
  }

  if (!supabaseConfigured) return <main className="student-shell"><section className="student-card"><div className="student-brand">p</div><h1>Event setup in progress</h1><p>The organizer needs to connect the event database before students can join.</p></section></main>
  if (!token) return <main className="student-shell"><section className="student-card join-card"><div className="student-brand">p</div><div className="student-kicker">HR FEST · STUDENT CHALLENGE</div><h1>Join the challenge</h1><p>Enter your event code and details to join. Your progress will be saved so you can resume if the page refreshes.</p><form onSubmit={join} className="student-form"><label>Event code<input required autoCapitalize="characters" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder="e.g. HRFEST26" maxLength={16}/></label><label>Your name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Name you want the organizer to see" maxLength={80}/></label><label>Team name <span>Optional</span><input value={team} onChange={(event) => setTeam(event.target.value)} placeholder="Leave blank if playing individually" maxLength={80}/></label>{error && <div className="student-error">{error}</div>}<button className="student-primary" disabled={busy}>{busy ? 'Joining…' : 'Join event'} {busy ? <LoaderCircle size={16} className="loading-spinner"/> : <ArrowRight size={16}/>}</button></form><div className="student-privacy"><ShieldCheck size={14}/> Your answers are saved securely for the event organizer.</div></section><div className="student-footer">People First <span>·</span> HR Fest</div></main>

  if (!state || !level || !programStatus) return <main className="student-shell"><section className="student-card"><div className="student-brand">p</div><div className="student-kicker">RECONNECTING TO YOUR EVENT</div><h1><LoaderCircle size={20} className="loading-spinner"/> Loading your place…</h1>{error && <div className="student-error">{error}</div>}<button className="student-secondary" disabled={busy} onClick={() => { setBusy(true); void loadState(token).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not reconnect.')).finally(() => setBusy(false)) }}>{busy ? <LoaderCircle size={15} className="loading-spinner"/> : <RotateCcw size={15}/>} {busy ? 'Reconnecting…' : 'Try again'}</button></section></main>

  const questionNumber = currentQuestion?.position ?? 0
  const totalQuestions = state.questions.length
  const levelOneIds = new Set(state.questions.map((question) => `question:${question.id}`))
  const levelOneResponses = state.responses.filter((response) => levelOneIds.has(response.response_key))
  const correctCount = state.questions.filter((question) => {
    const response = levelOneResponses.find((item) => item.response_key === `question:${question.id}`)
    return response?.response != null && question.correct_answer != null && String(response.response).toLowerCase() === String(question.correct_answer).toLowerCase()
  }).length
  const wrongCount = levelOneResponses.filter((response) => response.score === 0).length
  const unansweredCount = Math.max(0, state.questions.length - levelOneResponses.length)
  const renderLevelOneAnswers = () => state.questions.map((question) => {
    const submitted = state.responses.find((response) => response.response_key === `question:${question.id}`)
    const selectedAnswer = submitted?.response == null ? null : String(submitted.response)
    const correctAnswer = question.correct_answer == null ? null : String(question.correct_answer)
    const isCorrect = selectedAnswer !== null && correctAnswer !== null && selectedAnswer.toLowerCase() === correctAnswer.toLowerCase()
    return <article className="reveal-question" key={question.id}>
      <div className="student-kicker">SITUATION {question.position}</div><p>{question.prompt}</p>
      <div className="answer-comparison"><div className="correct-answer"><strong>Correct answer</strong><span>{correctAnswer ?? 'Answer key not set'}</span></div><div className={`participant-answer ${selectedAnswer === null ? 'unanswered' : isCorrect ? 'answer-right' : 'answer-wrong'}`}><strong>Your answer</strong><span>{selectedAnswer ?? 'No answer submitted'}</span>{selectedAnswer !== null && <b>{isCorrect ? '✓ Correct' : '× Incorrect'}</b>}</div></div>
      {question.explanation && <div className="question-explanation">{question.explanation}</div>}
    </article>
  })
  return <main className="student-shell quiz-shell"><header className="student-top"><div className="student-brand small-brand">p</div><div className="student-event-title"><strong>{state.event.title}</strong><span>{state.participant.team || 'Individual participant'}</span></div><div className="student-sync"><i/> Progress saved</div></header><section className="student-content"><div className="student-welcome"><div><div className="student-kicker">WELCOME, {state.participant.name.toUpperCase()}</div><h1>{programStatus === 'completed' ? 'Programme complete' : level.title}</h1><p>{programStatus === 'not_started' ? 'Start once when you are ready. Each question timer begins as you start or move to the next question.' : programStatus === 'completed' ? 'Your responses have been saved for the organizer.' : 'Review the level brief, then answer each question before its timer expires.'}</p></div><div className="student-level-badge">LEVEL {level.number} / 3</div></div>
    {programStatus === 'in_progress' && levelRemaining !== null && <div className={`level-time-remaining ${levelRemaining <= 30 ? 'timer-low' : ''}`}><Clock3 size={14}/><span>Level time remaining</span><strong>{Math.floor(levelRemaining / 60)}:{String(levelRemaining % 60).padStart(2, '0')}</strong></div>}
    {state.evidence.length > 0 && programStatus === 'in_progress' && <details className="student-evidence"><summary><FileText size={15}/> Employee file evidence <span>{state.evidence.length} items</span></summary><div>{state.evidence.map((item) => <article key={item.id}><strong>{item.title}</strong><p>{item.body}</p></article>)}</div></details>}
    {programStatus === 'not_started' || programStatus === 'level_intro' ? <section className="level-intro-screen"><div className="level-intro-icon"><FileText size={26}/></div><div className="student-kicker">LEVEL {level.number} OF 3 · READ BEFORE STARTING</div><h2>{level.title}</h2><p className="level-intro-copy">{level.instructions || 'Read the challenge instructions carefully. Your timer starts only after you begin this level.'}</p><div className="level-intro-notice"><Clock3 size={17}/><span>Your question and level timers start when you click the button below.</span></div>{error && <div className="student-error">{error}</div>}<button className="student-primary start-programme" disabled={busy} onClick={() => void startProgramme()}>{busy ? 'Starting level…' : level.number === 1 ? 'Start programme' : `Begin Level ${level.number}`} {busy ? <LoaderCircle size={16} className="loading-spinner"/> : <ArrowRight size={16}/>}</button></section>
      : programStatus === 'completed' ? <div className="student-wait"><div className="wait-check"><Check size={19}/></div><div className="student-kicker">ALL DONE</div><h2>Thanks for taking part.</h2><p>Your responses are saved. The organizer will review the results.</p></div>
      : programStatus === 'level_complete' ? revealed ? <section className="student-reveal"><div className="reveal-banner"><div><div className="student-kicker">LEVEL 1 SCORE</div><h2>Answers and explanations</h2></div><span><Check size={16}/> Complete</span></div><div className="level-one-score-counts"><div className="score-correct"><strong>{correctCount}</strong><span>Correct</span></div><div className="score-wrong"><strong>{wrongCount}</strong><span>Wrong</span></div><div className="score-unanswered"><strong>{unansweredCount}</strong><span>Not answered</span></div></div>{renderLevelOneAnswers()}<div className="continue-programme">{error && <div className="student-error">{error}</div>}<button className="student-primary" disabled={busy} onClick={() => void advanceProgramme()}>{busy ? 'Continuing…' : 'Continue to Level 2'} {busy ? <LoaderCircle size={16} className="loading-spinner"/> : <ArrowRight size={16}/>}</button></div></section> : <div className="student-wait"><div className="wait-check"><Check size={19}/></div><div className="student-kicker">LEVEL {level.number} COMPLETE</div><h2>Continue the programme</h2><p>Your answers are saved. Move on when you’re ready.</p>{error && <div className="student-error">{error}</div>}<button className="student-primary start-programme" disabled={busy} onClick={() => void advanceProgramme()}>{busy ? 'Continuing…' : 'Continue'} {busy ? <LoaderCircle size={16} className="loading-spinner"/> : <ArrowRight size={16}/>}</button></div>
      : currentQuestion ? <section className="live-question"><div className="question-progress"><div><span>QUESTION {questionNumber} <small>OF {totalQuestions}</small></span><span className="participant-live"><i/> IN PROGRESS</span></div><div className="student-progress-track"><i style={{width:`${Math.min(100,questionNumber/Math.max(totalQuestions,1)*100)}%`}}/></div></div><article className="question-card"><div className="question-meta"><span>LEVEL {level.number} · {currentQuestion.kind.replace('_',' ').toUpperCase()}</span>{remaining !== null && <div className={`student-timer ${remaining <= 5 ? 'timer-low' : ''}`}><Clock3 size={15}/><strong>{remaining > 0 ? `${remaining}s` : 'Time up'}</strong></div>}</div><h2>{currentQuestion.prompt}</h2>
        {priorResponse ? <div className="answer-saved"><div className="answer-saved-icon"><LoaderCircle size={18} className="loading-spinner"/></div><h3>Answer saved</h3><p>Moving to the next question…</p>{error && <div className="student-error">{error}</div>}</div>
        : remaining === 0 ? <div className="answer-saved timeout-card"><div className="student-kicker">TIME IS UP</div><h3>Moving to the next question…</h3><p>{error || 'Your answer was not received. We’ll continue automatically.'}</p>{error && <button className="student-secondary" onClick={() => void advanceProgramme()}>Try again</button>}</div>
        : levelRemaining === 0 ? <div className="answer-saved timeout-card"><div className="student-kicker">LEVEL TIME IS UP</div><h3>Moving to the next level…</h3><p>Your remaining questions were not answered. We’ll continue automatically.</p></div>
        : options.length > 0 ? <div className="student-options">{options.map((option,index) => {const label=typeof option?.label==='string'?option.label:String(option);const isGreen=label.toLowerCase().startsWith('green');const isRed=label.toLowerCase().startsWith('red');const optionTitle=isGreen?'Professional':isRed?'Unprofessional':label;const legacyDescription=label.replace(/^(green|red)\s*[-–·:]\s*/i,'');const rawDescription=option?.description || legacyDescription;const defaultDescription=isGreen?'Professionally acceptable':isRed?'Professionally unacceptable':'';const description=rawDescription && rawDescription.toLowerCase()!==defaultDescription.toLowerCase()?rawDescription:'';return <button key={index} className={`student-option ${isGreen?'green-option':isRed?'red-option':'choice-option'} ${selected===label?'selected':''}`} onClick={()=>{setSelected(label);localStorage.setItem(`hr-quiz-selection:${token}:${currentQuestion.id}`,label)}}><span className="choice-mark">{isGreen?'P':isRed?'U':String.fromCharCode(65+index)}</span><strong>{optionTitle}{description && <small className="option-description">{description}</small>}</strong><span className="select-dot"/></button>})}{error && <div className="student-error">{error}</div>}<button className="student-primary submit-response" disabled={!selected||busy||levelRemaining===0} onClick={()=>void submitAnswer(selected)}>{busy?'Saving…':'Submit answer'} {busy ? <LoaderCircle size={16} className="loading-spinner"/> : <ArrowRight size={16}/>}</button></div> : <div className="student-error">This question does not have answer options yet. Please contact the organizer.</div>}
      </article></section> : <div className="student-wait"><div className="wait-pulse"/><div className="student-kicker">READY</div><h2>Loading your next question</h2><p>Progress is saved. Refresh this page if it does not appear shortly.</p></div>}
    <footer className="student-session-foot"><span><ShieldCheck size={14}/> Refresh safe · answers save when submitted</span><button onClick={resumeFromStart}>This isn’t me</button></footer></section></main>
}
