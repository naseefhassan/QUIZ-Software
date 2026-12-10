import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Clock3, Flame, LoaderCircle } from 'lucide-react'

export type TieBreakerParticipantState = {
  status: 'draft' | 'live' | 'closed'
  duration_seconds: number
  started_at: string | null
  submitted_at: string | null
  questions: {
    id: string
    position: number
    prompt: string
    options: { label: string }[]
    points: number
    correct_answer: unknown
  }[]
  submissions: {
    question_id: string
    response: unknown
    score: number
    submitted_at: string
  }[]
}

type Props = {
  token: string
  tieBreaker: TieBreakerParticipantState
  busy: boolean
  error: string
  onSubmit: (answers: Record<string, string>, allowPartial?: boolean) => Promise<void>
}

function formatTenths(startedAt: string | null, submittedAt: string | null) {
  if (!startedAt || !submittedAt) return '—'
  const secs = Math.max(0, (new Date(submittedAt).getTime() - new Date(startedAt).getTime()) / 1000)
  if (secs < 60) return `${secs.toFixed(1)}s`
  const mins = Math.floor(secs / 60)
  const rem = (secs % 60).toFixed(1).padStart(4, '0')
  return `${mins}m ${rem}s`
}

export default function TieBreakerParticipantView({ token, tieBreaker, busy, error, onSubmit }: Props) {
  const storageKey = `hr-quiz-tb:${token}`
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      return raw ? (JSON.parse(raw) as Record<string, string>) : {}
    } catch {
      return {}
    }
  })
  const [tick, setTick] = useState(Date.now())
  const timeoutSubmittedRef = useRef(false)
  const latestDraftRef = useRef(draftAnswers)
  const latestSubmitRef = useRef(onSubmit)

  latestDraftRef.current = draftAnswers
  latestSubmitRef.current = onSubmit

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(draftAnswers))
  }, [draftAnswers, storageKey])

  useEffect(() => {
    if (tieBreaker.submitted_at || tieBreaker.status !== 'live' || !tieBreaker.started_at) return
    const timer = window.setInterval(() => setTick(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [tieBreaker.submitted_at, tieBreaker.status, tieBreaker.started_at])

  const remaining = useMemo(() => {
    if (!tieBreaker.started_at || !tieBreaker.duration_seconds) return null
    return Math.max(
      0,
      Math.ceil((new Date(tieBreaker.started_at).getTime() + tieBreaker.duration_seconds * 1000 - tick) / 1000),
    )
  }, [tieBreaker.started_at, tieBreaker.duration_seconds, tick])

  useEffect(() => {
    if (tieBreaker.submitted_at || tieBreaker.status !== 'live') {
      timeoutSubmittedRef.current = false
      return
    }
    if (remaining !== 0 || timeoutSubmittedRef.current) return
    const timer = window.setTimeout(() => {
      if (timeoutSubmittedRef.current) return
      timeoutSubmittedRef.current = true
      void latestSubmitRef.current(latestDraftRef.current, true)
    }, 800)
    return () => window.clearTimeout(timer)
  }, [tieBreaker.submitted_at, tieBreaker.status, remaining])

  if (tieBreaker.submitted_at) {
    const totalMax = tieBreaker.questions.reduce((sum, q) => sum + Number(q.points || 0), 0)
    const totalEarned = tieBreaker.submissions.reduce((sum, s) => sum + Number(s.score || 0), 0)
    const durationText = formatTenths(tieBreaker.started_at, tieBreaker.submitted_at)

    return (
      <section className="student-reveal tb-result-card">
        <div className="reveal-banner">
          <div>
            <div className="student-kicker">TIE-BREAKER ROUND · SUBMITTED</div>
            <h2>
              Tie-Breaker: {totalEarned} / {totalMax} pts · Time {durationText}
            </h2>
          </div>
          <span>
            <Check size={16} /> Submitted
          </span>
        </div>
        {tieBreaker.questions.map((question) => {
          const sub = tieBreaker.submissions.find((item) => item.question_id === question.id)
          const selectedAnswer = sub?.response == null ? null : String(sub.response)
          const correctAnswer = question.correct_answer == null ? null : String(question.correct_answer)
          const isCorrect =
            selectedAnswer !== null &&
            correctAnswer !== null &&
            selectedAnswer.toLowerCase() === correctAnswer.toLowerCase()
          return (
            <article className="reveal-question" key={question.id}>
              <div className="student-kicker">
                TIE-BREAKER Q{question.position} · {Number(sub?.score ?? 0)} / {question.points} PTS
              </div>
              <p>{question.prompt}</p>
              <div className="answer-comparison">
                <div className="correct-answer">
                  <strong>Correct answer</strong>
                  <span>{correctAnswer ?? 'Answer key not set'}</span>
                </div>
                <div
                  className={`participant-answer ${
                    selectedAnswer === null ? 'unanswered' : isCorrect ? 'answer-right' : 'answer-wrong'
                  }`}
                >
                  <strong>Your answer</strong>
                  <span>{selectedAnswer ?? 'No answer submitted'}</span>
                  {selectedAnswer !== null && <b>{isCorrect ? '✓ Correct' : '× Incorrect'}</b>}
                </div>
              </div>
            </article>
          )
        })}
      </section>
    )
  }

  if (remaining === 0) {
    return (
      <div className="answer-saved timeout-card">
        <div className="student-kicker">TIE-BREAKER TIME IS UP</div>
        <h3>Submitting your answers…</h3>
        <p>Your selected tie-breaker answers are being saved automatically.</p>
      </div>
    )
  }

  const allAnswered =
    tieBreaker.questions.length > 0 && tieBreaker.questions.every((q) => Boolean(draftAnswers[q.id]?.trim()))

  return (
    <section className="l2-shell">
      {remaining !== null && (
        <div className={`level-time-remaining tb-timer-bar ${remaining <= 15 ? 'timer-low' : ''}`}>
          <Clock3 size={15} />
          <span>Shared timer for all tie-breaker questions — submit as fast as you can</span>
          <strong>
            {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
          </strong>
        </div>
      )}

      <article className="live-question question-card l2-ruling-card">
        <div className="question-meta">
          <span>
            <Flame size={14} /> TIE-BREAKER ROUND
          </span>
          <span>{tieBreaker.questions.length} rapid questions</span>
        </div>

        {tieBreaker.questions.length === 0 ? (
          <div className="student-error">No tie-breaker questions have been published yet.</div>
        ) : (
          <div className="l2-ruling-list">
            {tieBreaker.questions.map((question, qIndex) => {
              const options = Array.isArray(question.options) ? question.options : []
              const selectedVal = draftAnswers[question.id] || ''
              return (
                <div className="l2-ruling-question" key={question.id}>
                  <div className="student-kicker">
                    QUESTION {qIndex + 1} OF {tieBreaker.questions.length} · {question.points} PTS
                  </div>
                  <h3>{question.prompt}</h3>
                  <div className="student-options">
                    {options.map((option, oIndex) => {
                      const label = typeof option?.label === 'string' ? option.label : String(option)
                      const isSelected = selectedVal === label
                      return (
                        <button
                          type="button"
                          key={`${question.id}-${oIndex}`}
                          className={`student-option choice-option ${isSelected ? 'selected' : ''}`}
                          onClick={() =>
                            setDraftAnswers((current) => ({
                              ...current,
                              [question.id]: label,
                            }))
                          }
                        >
                          <span className="choice-mark">{String.fromCharCode(65 + oIndex)}</span>
                          <strong>{label}</strong>
                          <span className="select-dot" />
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {error && <div className="student-error">{error}</div>}
        <div className="l2-ruling-actions">
          <button
            type="button"
            className="student-primary submit-response"
            disabled={!allAnswered || busy}
            onClick={() => void onSubmit(draftAnswers, false)}
          >
            {busy ? 'Submitting…' : 'Submit tie-breaker'}
            {busy ? <LoaderCircle size={16} className="loading-spinner" /> : <ArrowRight size={16} />}
          </button>
        </div>
      </article>
    </section>
  )
}
