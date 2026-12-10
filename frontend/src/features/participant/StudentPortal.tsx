import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Check, Clock3, FileText, LoaderCircle, RotateCcw, ShieldCheck } from 'lucide-react'
import { formatQuestionChoiceLabel } from '../../services/adminData'
import { supabase, supabaseConfigured } from '../../services/supabase'
import Level2ParticipantView, {
  type Level2EvidenceItem,
  type Level2EvidenceOpen,
  type Level2Question,
  type Level2Response,
} from './Level2ParticipantView'
import FinalResultsView, { type FinalLevelSummary } from './FinalResultsView'
import TieBreakerParticipantView, { type TieBreakerParticipantState } from './TieBreakerParticipantView'

type QuizQuestion = Level2Question & { is_tricky: boolean; time_limit_seconds: number }
type ParticipantState = {
  event: { title: string; join_code: string }
  participant: {
    id: string
    name: string
    team: string
    current_level: number
    program_status: 'not_started' | 'level_intro' | 'in_progress' | 'level_complete' | 'completed'
    current_question_position: number
  }
  level: {
    id: string
    number: number
    title: string
    instructions: string
    case_prompt?: string
    action_points_budget?: number
    duration_seconds: number | null
    current_question_id: string | null
    current_question_started_at: string | null
    started_at: string | null
    answers_revealed_at: string | null
  } | null
  questions: QuizQuestion[]
  evidence: Level2EvidenceItem[]
  evidence_opens?: Level2EvidenceOpen[]
  responses: Level2Response[]
  written_responses: { response_key: string; response: unknown; score: number | null; submitted_at: string }[]
  final_levels?: FinalLevelSummary[]
  tie_breaker?: TieBreakerParticipantState | null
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
  const [openingId, setOpeningId] = useState('')
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('')
  const [tick, setTick] = useState(Date.now())
  const [copyBlocked, setCopyBlocked] = useState(false)
  const timeoutSubmittedForRef = useRef('')
  const copyTimerRef = useRef<number | null>(null)

  function isEditableTarget(target: EventTarget | null) {
    return target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  }

  function showCopyBlocked() {
    setCopyBlocked(true)
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => setCopyBlocked(false), 2000)
  }

  useEffect(() => {
    if (!token || !state) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return
      if ((event.ctrlKey || event.metaKey) && ['c', 'x', 'a', 'u'].includes(event.key.toLowerCase())) {
        event.preventDefault()
        if (event.key.toLowerCase() === 'c') showCopyBlocked()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    }
  }, [token, Boolean(state)])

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
        if (active) {
          setState(data as unknown as ParticipantState)
          setError('')
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not reconnect to the event.')
      }
    }
    void refresh()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 5000)
    const onFocus = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [token])

  const level = state?.level
  const programStatus = state?.participant.program_status
  const currentQuestion = useMemo(
    () => (level?.current_question_id ? state?.questions.find((question) => question.id === level.current_question_id) ?? null : null),
    [level?.current_question_id, state?.questions],
  )
  const priorResponse =
    currentQuestion && state ? state.responses.find((response) => response.response_key === `question:${currentQuestion.id}`) : undefined
  const remaining =
    level?.current_question_started_at && currentQuestion?.time_limit_seconds
      ? Math.max(0, Math.ceil((new Date(level.current_question_started_at).getTime() + currentQuestion.time_limit_seconds * 1000 - tick) / 1000))
      : null
  const levelRemaining =
    level?.started_at && level.duration_seconds
      ? Math.max(0, Math.ceil((new Date(level.started_at).getTime() + level.duration_seconds * 1000 - tick) / 1000))
      : null
  const options = Array.isArray(currentQuestion?.options) ? currentQuestion.options : []
  const revealed = programStatus === 'level_complete' && level?.number === 1

  useEffect(() => {
    setSelected(currentQuestion && token ? localStorage.getItem(`hr-quiz-selection:${token}:${currentQuestion.id}`) || '' : '')
  }, [currentQuestion?.id, token])

  useEffect(() => {
    if ((!level?.current_question_started_at && !level?.started_at) || programStatus !== 'in_progress') return
    const timer = window.setInterval(() => setTick(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [level?.current_question_started_at, level?.started_at, programStatus])

  async function join(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError('')
    try {
      const { data, error: joinError } = await supabase.rpc('join_event', {
        p_join_code: joinCode.trim().toUpperCase(),
        p_display_name: name.trim(),
        p_team_name: team.trim(),
      })
      if (joinError) throw joinError
      const result = data as unknown as Joined
      localStorage.setItem(answerKey(joinCode), result.session_token)
      setToken(result.session_token)
      await loadState(result.session_token)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not join the event.')
    } finally {
      setBusy(false)
    }
  }

  async function startProgramme() {
    if (!supabase || !token) return
    setBusy(true)
    setError('')
    try {
      const { data, error: startError } = await supabase.rpc('start_participant_program', { p_session_token: token })
      if (startError) throw startError
      setState(data as unknown as ParticipantState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start the programme.')
    } finally {
      setBusy(false)
    }
  }

  async function advanceProgramme() {
    if (!supabase || !token || busy) return
    setBusy(true)
    setError('')
    try {
      const { data, error: advanceError } = await supabase.rpc('advance_participant_program', { p_session_token: token })
      if (advanceError) throw advanceError
      setState(data as unknown as ParticipantState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not continue the programme.')
    } finally {
      setBusy(false)
    }
  }

  async function submitTieBreaker(answers: Record<string, string>, allowPartial = false) {
    if (!supabase || !token) return
    setBusy(true)
    setError('')
    const payload = Object.entries(answers)
      .filter(([, response]) => Boolean(response))
      .map(([question_id, response]) => ({ question_id, response }))
    try {
      const { data, error: submitError } = await supabase.rpc('submit_tie_breaker', {
        p_session_token: token,
        p_answers: payload as never,
        p_allow_partial: allowPartial,
      })
      if (submitError) throw submitError
      localStorage.removeItem(`hr-quiz-tb:${token}`)
      setState(data as unknown as ParticipantState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not submit tie-breaker answers.')
    } finally {
      setBusy(false)
    }
  }

  async function openLevel2Evidence(evidenceId: string) {
    if (!supabase || !token) return
    setOpeningId(evidenceId)
    setError('')
    try {
      const { data, error: openError } = await supabase.rpc('open_level2_evidence', {
        p_session_token: token,
        p_evidence_id: evidenceId,
      })
      if (openError) throw openError
      setState(data as unknown as ParticipantState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open this case file.')
    } finally {
      setOpeningId('')
    }
  }

  async function submitLevel2Ruling(answers: Record<string, string>, allowPartial = false) {
    if (!supabase || !token) return
    setBusy(true)
    setError('')
    const payload = Object.entries(answers)
      .filter(([, response]) => Boolean(response))
      .map(([question_id, response]) => ({ question_id, response }))
    try {
      const { data, error: submitError } = await supabase.rpc('submit_level2_ruling', {
        p_session_token: token,
        p_answers: payload as never,
        p_allow_partial: allowPartial,
      })
      if (submitError) throw submitError
      localStorage.removeItem(`hr-quiz-l2-ruling:${token}`)
      localStorage.removeItem(`hr-quiz-l2-stage:${token}`)
      setState(data as unknown as ParticipantState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not submit your ruling.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (level?.number === 2 || programStatus !== 'in_progress' || remaining !== 0 || priorResponse || busy || !currentQuestion) return
    if (selected && timeoutSubmittedForRef.current !== currentQuestion.id) {
      timeoutSubmittedForRef.current = currentQuestion.id
      const timer = window.setTimeout(() => {
        void submitAnswer(selected, true)
      }, 900)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(() => {
      void advanceProgramme()
    }, 2200)
    return () => window.clearTimeout(timer)
  }, [programStatus, remaining, priorResponse, busy, currentQuestion?.id, level?.number, selected])

  useEffect(() => {
    if (level?.number === 2 || programStatus !== 'in_progress' || !priorResponse || busy) return
    const timer = window.setTimeout(() => {
      void advanceProgramme()
    }, 350)
    return () => window.clearTimeout(timer)
  }, [programStatus, level?.number, priorResponse, busy, currentQuestion?.id])

  useEffect(() => {
    if (level?.number === 2 || programStatus !== 'in_progress' || levelRemaining !== 0 || busy) return
    if (currentQuestion && selected && !priorResponse && timeoutSubmittedForRef.current !== currentQuestion.id) {
      timeoutSubmittedForRef.current = currentQuestion.id
      const timer = window.setTimeout(() => {
        void submitAnswer(selected, true)
      }, 900)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(() => {
      void advanceProgramme()
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [programStatus, levelRemaining, busy, currentQuestion?.id, level?.number, selected, priorResponse])

  async function submitAnswer(value: unknown, allowOnTimeout = false) {
    if (!supabase || !token || !currentQuestion) return
    if (!allowOnTimeout && (remaining === 0 || levelRemaining === 0)) return
    setBusy(true)
    setError('')
    const responseValue =
      currentQuestion.kind === 'green_red' && typeof value === 'string'
        ? value.toLowerCase().startsWith('red')
          ? 'Red'
          : 'Green'
        : value
    try {
      const { error: submitError } = await supabase.rpc('submit_quiz_answer', {
        p_session_token: token,
        p_question_id: currentQuestion.id,
        p_response: responseValue as never,
      })
      if (submitError) {
        if (!allowOnTimeout) throw submitError
      }
      localStorage.removeItem(`hr-quiz-selection:${token}:${currentQuestion.id}`)
      setSelected('')
      const { data, error: advanceError } = await supabase.rpc('advance_participant_program', { p_session_token: token })
      if (advanceError) throw advanceError
      setState(data as unknown as ParticipantState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your answer.')
    } finally {
      setBusy(false)
    }
  }

  if (!supabaseConfigured) {
    return (
      <main className="student-shell">
        <section className="student-card">
          <div className="student-brand">p</div>
          <h1>Event setup in progress</h1>
          <p>The organizer needs to connect the event database before students can join.</p>
        </section>
      </main>
    )
  }

  if (!token) {
    return (
      <main className="student-shell">
        <section className="student-card join-card">
          <div className="student-brand">p</div>
          <div className="student-kicker">HR FEST · STUDENT CHALLENGE</div>
          <h1>Join the challenge</h1>
          <p>Enter your event code and details to join. Your progress will be saved so you can resume if the page refreshes.</p>
          <form onSubmit={join} className="student-form">
            <label>
              Event code
              <input
                required
                autoCapitalize="characters"
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                placeholder="e.g. HRFEST26"
                maxLength={16}
              />
            </label>
            <label>
              Your name
              <input
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Name you want the organizer to see"
                maxLength={80}
              />
            </label>
            <label>
              Team name <span>Optional</span>
              <input
                value={team}
                onChange={(event) => setTeam(event.target.value)}
                placeholder="Leave blank if playing individually"
                maxLength={80}
              />
            </label>
            {error && <div className="student-error">{error}</div>}
            <button className="student-primary" disabled={busy}>
              {busy ? 'Joining…' : 'Join event'}{' '}
              {busy ? <LoaderCircle size={16} className="loading-spinner" /> : <ArrowRight size={16} />}
            </button>
          </form>
          <div className="student-privacy">
            <ShieldCheck size={14} /> Your answers are saved securely for the event organizer.
          </div>
        </section>
        <div className="student-footer">
          People First <span>·</span> HR Fest
        </div>
      </main>
    )
  }

  if (!state || !level || !programStatus) {
    return (
      <main className="student-shell">
        <section className="student-card">
          <div className="student-brand">p</div>
          <div className="student-kicker">RECONNECTING TO YOUR EVENT</div>
          <h1>
            <LoaderCircle size={20} className="loading-spinner" /> Loading your place…
          </h1>
          {error && <div className="student-error">{error}</div>}
          <button
            className="student-secondary"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void loadState(token)
                .catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not reconnect.'))
                .finally(() => setBusy(false))
            }}
          >
            {busy ? <LoaderCircle size={15} className="loading-spinner" /> : <RotateCcw size={15} />}{' '}
            {busy ? 'Reconnecting…' : 'Try again'}
          </button>
        </section>
      </main>
    )
  }

  const questionNumber = currentQuestion?.position ?? 0
  const totalQuestions = state.questions.length
  const levelOneIds = new Set(state.questions.map((question) => `question:${question.id}`))
  const levelOneResponses = state.responses.filter((response) => levelOneIds.has(response.response_key))
  const correctCount = state.questions.filter((question) => {
    const response = levelOneResponses.find((item) => item.response_key === `question:${question.id}`)
    return (
      response?.response != null &&
      question.correct_answer != null &&
      String(response.response).toLowerCase() === String(question.correct_answer).toLowerCase()
    )
  }).length
  const wrongCount = levelOneResponses.filter((response) => response.score === 0).length
  const unansweredCount = Math.max(0, state.questions.length - levelOneResponses.length)

  const renderLevelOneAnswers = () =>
    state.questions.map((question) => {
      const submitted = state.responses.find((response) => response.response_key === `question:${question.id}`)
      const hasAnswer = submitted != null && submitted.response != null
      const selectedDisplay = hasAnswer ? formatQuestionChoiceLabel(question, submitted.response) : null
      const correctDisplay =
        question.correct_answer == null ? null : formatQuestionChoiceLabel(question, question.correct_answer)
      const isCorrect =
        hasAnswer &&
        question.correct_answer != null &&
        String(submitted.response).toLowerCase() === String(question.correct_answer).toLowerCase()
      return (
        <article className="reveal-question" key={question.id}>
          <div className="student-kicker">SITUATION {question.position}</div>
          <p>{question.prompt}</p>
          <div className="answer-comparison">
            <div className="correct-answer">
              <strong>Correct answer</strong>
              <span>{correctDisplay ?? 'Answer key not set'}</span>
            </div>
            <div
              className={`participant-answer ${
                !hasAnswer ? 'unanswered' : isCorrect ? 'answer-right' : 'answer-wrong'
              }`}
            >
              <strong>Your answer</strong>
              <span>{selectedDisplay ?? 'No answer submitted'}</span>
              {hasAnswer && <b>{isCorrect ? '✓ Correct' : '× Incorrect'}</b>}
            </div>
          </div>
          {question.explanation && <div className="question-explanation">{question.explanation}</div>}
        </article>
      )
    })

  const isLevel2Active = level.number === 2 && (programStatus === 'in_progress' || programStatus === 'level_complete')

  return (
    <main
      className="student-shell quiz-shell no-copy-quiz"
      onCopy={(event) => {
        if (!isEditableTarget(event.target)) {
          event.preventDefault()
          showCopyBlocked()
        }
      }}
      onCut={(event) => {
        if (!isEditableTarget(event.target)) event.preventDefault()
      }}
      onContextMenu={(event) => {
        if (!isEditableTarget(event.target)) {
          event.preventDefault()
          showCopyBlocked()
        }
      }}
      onDragStart={(event) => event.preventDefault()}
    >
      {copyBlocked && (
        <div className="copy-blocked-pill" role="status">
          Copying questions and answers is disabled during the quiz.
        </div>
      )}
      <header className="student-top">
        <div className="student-brand small-brand">p</div>
        <div className="student-event-title">
          <strong>{state.event.title}</strong>
          <span>{state.participant.team || 'Individual participant'}</span>
        </div>
        <div className="student-sync">
          <i /> Progress saved
        </div>
      </header>

      <section className="student-content">
        <div className="student-welcome">
          <div>
            <div className="student-kicker">WELCOME, {state.participant.name.toUpperCase()}</div>
            <h1>{programStatus === 'completed' ? 'Programme complete' : level.title}</h1>
            <p>
              {programStatus === 'not_started'
                ? 'Start once when you are ready. Each question timer begins as you start or move to the next question.'
                : programStatus === 'completed'
                  ? 'Your responses have been saved for the organizer.'
                  : level.number === 2
                    ? 'Inspect case files within your Action Points budget, then submit your ruling.'
                    : 'Review the level brief, then answer each question before its timer expires.'}
            </p>
          </div>
          <div className="student-header-badges">
            <div className="student-level-badge">LEVEL {level.number} / 3</div>
            {programStatus === 'in_progress' && levelRemaining !== null && (
              <div className="level-timer-chip" aria-label="Level time remaining">
                <Clock3 size={14} />
                <span>
                  {Math.floor(levelRemaining / 60)}:{String(levelRemaining % 60).padStart(2, '0')}
                </span>
              </div>
            )}
          </div>
        </div>

        {programStatus === 'not_started' || programStatus === 'level_intro' ? (
          <section className="level-intro-screen">
            <div className="level-intro-icon">
              <FileText size={26} />
            </div>
            <div className="student-kicker">LEVEL {level.number} OF 3</div>
            <h2>{level.title}</h2>
            <div className="level-intro-highlight">
              <div className="level-intro-label">
                <AlertTriangle size={14} />
                <span>READ THIS BEFORE YOU BEGIN</span>
              </div>
              <p className="level-intro-copy">
                {level.instructions || 'Read the challenge instructions carefully. Your timer starts only after you begin this level.'}
              </p>
            </div>
            <div className="level-intro-notice">
              <Clock3 size={17} />
              <span>Your question and level timers start when you click the button below.</span>
            </div>
            {error && <div className="student-error">{error}</div>}
            <button className="student-primary start-programme" disabled={busy} onClick={() => void startProgramme()}>
              {busy ? 'Starting level…' : level.number === 1 ? 'Start programme' : `Begin Level ${level.number}`}{' '}
              {busy ? <LoaderCircle size={16} className="loading-spinner" /> : <ArrowRight size={16} />}
            </button>
          </section>
        ) : programStatus === 'completed' ? (
          state.tie_breaker?.status === 'live' && !state.tie_breaker.submitted_at ? (
            <TieBreakerParticipantView
              token={token}
              tieBreaker={state.tie_breaker}
              busy={busy}
              error={error}
              onSubmit={submitTieBreaker}
            />
          ) : (
            <div className="final-results-stack">
              {state.tie_breaker?.submitted_at && (
                <TieBreakerParticipantView
                  token={token}
                  tieBreaker={state.tie_breaker}
                  busy={busy}
                  error={error}
                  onSubmit={submitTieBreaker}
                />
              )}
              <FinalResultsView
                participantName={state.participant.name}
                finalLevels={state.final_levels ?? []}
                evidenceOpens={state.evidence_opens ?? []}
                responses={state.responses}
              />
            </div>
          )
        ) : isLevel2Active ? (
          <Level2ParticipantView
            token={token}
            programStatus={programStatus}
            level={level}
            evidence={state.evidence}
            evidenceOpens={state.evidence_opens ?? []}
            questions={state.questions}
            responses={state.responses}
            levelRemaining={levelRemaining}
            busy={busy}
            openingId={openingId}
            error={error}
            onOpenEvidence={openLevel2Evidence}
            onSubmitRuling={submitLevel2Ruling}
            onContinue={advanceProgramme}
          />
        ) : programStatus === 'level_complete' ? (
          revealed ? (
            <section className="student-reveal">
              <div className="reveal-banner">
                <div>
                  <div className="student-kicker">LEVEL 1 SCORE</div>
                  <h2>Answers and explanations</h2>
                </div>
                <span>
                  <Check size={16} /> Complete
                </span>
              </div>
              <div className="level-one-score-counts">
                <div className="score-correct">
                  <strong>{correctCount}</strong>
                  <span>Correct</span>
                </div>
                <div className="score-wrong">
                  <strong>{wrongCount}</strong>
                  <span>Wrong</span>
                </div>
                <div className="score-unanswered">
                  <strong>{unansweredCount}</strong>
                  <span>Not answered</span>
                </div>
              </div>
              {renderLevelOneAnswers()}
              <div className="continue-programme">
                {error && <div className="student-error">{error}</div>}
                <button className="student-primary" disabled={busy} onClick={() => void advanceProgramme()}>
                  {busy ? 'Continuing…' : 'Continue to Level 2'}{' '}
                  {busy ? <LoaderCircle size={16} className="loading-spinner" /> : <ArrowRight size={16} />}
                </button>
              </div>
            </section>
          ) : (
            <div className="student-wait">
              <div className="wait-check">
                <Check size={19} />
              </div>
              <div className="student-kicker">LEVEL {level.number} COMPLETE</div>
              <h2>Continue the programme</h2>
              <p>Your answers are saved. Move on when you’re ready.</p>
              {error && <div className="student-error">{error}</div>}
              <button className="student-primary start-programme" disabled={busy} onClick={() => void advanceProgramme()}>
                {busy ? 'Continuing…' : 'Continue'}{' '}
                {busy ? <LoaderCircle size={16} className="loading-spinner" /> : <ArrowRight size={16} />}
              </button>
            </div>
          )
        ) : currentQuestion ? (
          <section className="live-question">
            <div className="question-progress">
              <div>
                <span>
                  QUESTION {questionNumber} <small>OF {totalQuestions}</small>
                </span>
                <span className="participant-live">
                  <i /> IN PROGRESS
                </span>
              </div>
              <div className="student-progress-track">
                <i style={{ width: `${Math.min(100, (questionNumber / Math.max(totalQuestions, 1)) * 100)}%` }} />
              </div>
            </div>
            <article className="question-card">
              <div className="question-meta">
                <span>
                  LEVEL {level.number} · {currentQuestion.kind.replace('_', ' ').toUpperCase()}
                </span>
                {remaining !== null && (
                  <div className={`student-timer ${remaining <= 5 ? 'timer-low' : ''}`}>
                    <Clock3 size={15} />
                    <strong>{remaining > 0 ? `${remaining}s` : 'Time up'}</strong>
                  </div>
                )}
              </div>
              <h2>{currentQuestion.prompt}</h2>
              {priorResponse ? (
                <div className="answer-saved">
                  <div className="answer-saved-icon">
                    <LoaderCircle size={18} className="loading-spinner" />
                  </div>
                  <h3>Answer saved</h3>
                  <p>Moving to the next question…</p>
                  {error && <div className="student-error">{error}</div>}
                </div>
              ) : remaining === 0 ? (
                <div className="answer-saved timeout-card">
                  <div className="student-kicker">TIME IS UP</div>
                  <h3>{selected ? 'Saving your selected answer…' : 'Moving to the next question…'}</h3>
                  <p>{error || (selected ? 'Time ran out, so we are submitting the option you selected.' : 'Your answer was not received. We’ll continue automatically.')}</p>
                  {error && (
                    <button className="student-secondary" onClick={() => void advanceProgramme()}>
                      Try again
                    </button>
                  )}
                </div>
              ) : levelRemaining === 0 ? (
                <div className="answer-saved timeout-card">
                  <div className="student-kicker">LEVEL TIME IS UP</div>
                  <h3>{selected ? 'Saving your selected answer…' : 'Moving to the next level…'}</h3>
                  <p>{selected ? 'Time ran out, so we are saving your selected option before continuing.' : 'Your remaining questions were not answered. We’ll continue automatically.'}</p>
                </div>
              ) : options.length > 0 ? (
                <div className="student-options">
                  {options.map((option, index) => {
                    const label = typeof option?.label === 'string' ? option.label : String(option)
                    const isGreen = label.toLowerCase().startsWith('green')
                    const isRed = label.toLowerCase().startsWith('red')
                    const legacyDescription = label.replace(/^(green|red)\s*[-–·:]\s*/i, '')
                    const defaultDescription = isGreen ? 'Professionally acceptable' : isRed ? 'Professionally unacceptable' : ''
                    const optionText =
                      isGreen || isRed
                        ? option?.description?.trim() || (legacyDescription !== label ? legacyDescription : defaultDescription)
                        : label
                    return (
                      <button
                        key={index}
                        className={`student-option ${isGreen ? 'green-option' : isRed ? 'red-option' : 'choice-option'} ${
                          selected === label ? 'selected' : ''
                        }`}
                        onClick={() => {
                          setSelected(label)
                          localStorage.setItem(`hr-quiz-selection:${token}:${currentQuestion.id}`, label)
                        }}
                      >
                        {!isGreen && !isRed && <span className="choice-mark">{String.fromCharCode(65 + index)}</span>}
                        <strong>{optionText}</strong>
                        <span className="select-dot" />
                      </button>
                    )
                  })}
                  {error && <div className="student-error">{error}</div>}
                  <button
                    className="student-primary submit-response"
                    disabled={!selected || busy || levelRemaining === 0}
                    onClick={() => void submitAnswer(selected)}
                  >
                    {busy ? 'Saving…' : 'Submit answer'}{' '}
                    {busy ? <LoaderCircle size={16} className="loading-spinner" /> : <ArrowRight size={16} />}
                  </button>
                </div>
              ) : (
                <div className="student-error">This question does not have answer options yet. Please contact the organizer.</div>
              )}
            </article>
          </section>
        ) : (
          <div className="student-wait">
            <div className="wait-pulse" />
            <div className="student-kicker">READY</div>
            <h2>Loading your next question</h2>
            <p>Progress is saved. Refresh this page if it does not appear shortly.</p>
          </div>
        )}

        <footer className="student-session-foot">
          <span>
            <ShieldCheck size={14} /> Refresh safe · answers save when submitted
          </span>
        </footer>
      </section>
    </main>
  )
}
