import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Coins,
  FileSearch,
  FolderOpen,
  Info,
  LoaderCircle,
  Scale,
} from 'lucide-react'
import { maxEvidencePointsWithinBudget } from '../../services/adminData'
import { EvidenceIcon } from '../../services/evidenceIcons'

export type Level2EvidenceItem = {
  id: string
  position: number
  title: string
  icon?: string
  ap_cost: number
  opened?: boolean
  body: string | null
  points: number | null
  is_biased: boolean | null
  bias_note: string | null
}

export type Level2Question = {
  id: string
  position: number
  kind: string
  prompt: string
  options: { label: string; description?: string }[]
  correct_answer: unknown
  explanation: string | null
  points: number
}

export type Level2EvidenceOpen = {
  evidence_id: string
  ap_spent: number
  score: number | null
  opened_at: string
}

export type Level2Response = {
  response_key: string
  response: unknown
  score: number | null
  submitted_at: string
}

type Props = {
  token: string
  programStatus: string
  level: {
    id: string
    number: number
    title: string
    instructions: string
    case_prompt?: string
    action_points_budget?: number
  }
  evidence: Level2EvidenceItem[]
  evidenceOpens: Level2EvidenceOpen[]
  questions: Level2Question[]
  responses: Level2Response[]
  levelRemaining: number | null
  busy: boolean
  openingId: string
  error: string
  onOpenEvidence: (evidenceId: string) => Promise<void>
  onSubmitRuling: (answers: Record<string, string>, allowPartial?: boolean) => Promise<void>
  onContinue: () => Promise<void>
}

export default function Level2ParticipantView({
  token,
  programStatus,
  level,
  evidence,
  evidenceOpens,
  questions,
  responses,
  levelRemaining,
  busy,
  openingId,
  error,
  onOpenEvidence,
  onSubmitRuling,
  onContinue,
}: Props) {
  const storageStageKey = `hr-quiz-l2-stage:${token}`
  const storageDraftKey = `hr-quiz-l2-ruling:${token}`

  const [stage, setStage] = useState<'investigating' | 'ruling'>(() =>
    localStorage.getItem(storageStageKey) === 'ruling' ? 'ruling' : 'investigating',
  )
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(storageDraftKey)
      return raw ? (JSON.parse(raw) as Record<string, string>) : {}
    } catch {
      return {}
    }
  })
  const timeoutSubmittedRef = useRef(false)
  const latestDraftRef = useRef(draftAnswers)
  const latestSubmitRef = useRef(onSubmitRuling)

  latestDraftRef.current = draftAnswers
  latestSubmitRef.current = onSubmitRuling

  useEffect(() => {
    localStorage.setItem(storageStageKey, stage)
  }, [stage, storageStageKey])

  useEffect(() => {
    localStorage.setItem(storageDraftKey, JSON.stringify(draftAnswers))
  }, [draftAnswers, storageDraftKey])

  const apBudget = level.action_points_budget ?? 8
  const levelEvidenceIds = useMemo(() => new Set(evidence.map((item) => item.id)), [evidence])
  const openedForLevel = useMemo(
    () => evidenceOpens.filter((item) => levelEvidenceIds.has(item.evidence_id)),
    [evidenceOpens, levelEvidenceIds],
  )
  const apSpent = useMemo(
    () => openedForLevel.reduce((sum, item) => sum + Number(item.ap_spent || 0), 0),
    [openedForLevel],
  )
  const apLeft = Math.max(0, apBudget - apSpent)

  const openedFiles = useMemo(() => {
    const byId = new Map(evidence.map((item) => [item.id, item]))
    return openedForLevel
      .map((open) => byId.get(open.evidence_id))
      .filter((item): item is Level2EvidenceItem => Boolean(item))
  }, [evidence, openedForLevel])

  useEffect(() => {
    if (programStatus !== 'in_progress') {
      timeoutSubmittedRef.current = false
      return
    }
    if (levelRemaining !== 0 || timeoutSubmittedRef.current) return
    const timer = window.setTimeout(() => {
      if (timeoutSubmittedRef.current) return
      timeoutSubmittedRef.current = true
      void latestSubmitRef.current(latestDraftRef.current, true)
    }, 800)
    return () => window.clearTimeout(timer)
  }, [programStatus, levelRemaining])

  // Post-submission Level 2 Result breakdown
  if (programStatus === 'level_complete') {
    const evidenceEarned = openedFiles.reduce((sum, item) => sum + Number(item.points ?? 0), 0)
    const maxEvidence = maxEvidencePointsWithinBudget(
      evidence.map((item) => ({ ap_cost: item.ap_cost ?? 1, points: Number(item.points ?? 0) })),
      apBudget,
    )
    const rulingMax = questions.reduce((sum, q) => sum + Number(q.points || 0), 0)
    const rulingEarned = questions.reduce((sum, q) => {
      const sub = responses.find((r) => r.response_key === `question:${q.id}`)
      return sum + Number(sub?.score ?? 0)
    }, 0)
    const totalEarned = evidenceEarned + rulingEarned
    const totalMax = maxEvidence + rulingMax
    const scorePercent = totalMax > 0 ? Math.max(0, Math.min(100, Math.round((totalEarned / totalMax) * 100))) : 0

    return (
      <section className="student-reveal l2-result-panel">
        <div className="reveal-banner">
          <div>
            <div className="student-kicker">LEVEL 2 RESULT · CASE INVESTIGATION</div>
            <h2>
              Level 2 Score: {totalEarned} / {totalMax} pts ({scorePercent}%)
            </h2>
          </div>
          <span>
            <Check size={16} /> Complete
          </span>
        </div>

        <div className="level-one-score-counts l2-result-breakdown">
          <div className={evidenceEarned >= 0 ? 'score-correct' : 'score-wrong'}>
            <strong>
              {evidenceEarned > 0 ? `+${evidenceEarned}` : evidenceEarned} / {maxEvidence}
            </strong>
            <span>Evidence score</span>
          </div>
          <div className="score-correct">
            <strong>
              {rulingEarned} / {rulingMax}
            </strong>
            <span>Ruling score</span>
          </div>
          <div className="score-unanswered">
            <strong>
              {apSpent} / {apBudget} AP
            </strong>
            <span>Action Points used</span>
          </div>
        </div>

        <div className="l2-review-section">
          <div className="student-kicker">EVIDENCE YOU INSPECTED ({openedFiles.length} FILES)</div>
          {openedFiles.length === 0 ? (
            <p className="l2-empty-note">You did not open any evidence files before submitting.</p>
          ) : (
            <div className="l2-opened-list">
              {openedFiles.map((file) => {
                const pts = Number(file.points ?? 0)
                return (
                  <article className={`l2-opened-card ${file.is_biased ? 'is-biased' : ''}`} key={file.id}>
                    <div className="l2-opened-head">
                      <span className="l2-opened-title">
                        <EvidenceIcon icon={file.icon} size={15} />
                        <strong>{file.title}</strong>
                      </span>
                      <span className={`l2-pts-chip ${pts < 0 ? 'neg' : pts > 0 ? 'pos' : ''}`}>
                        {pts > 0 ? `+${pts}` : pts} pts
                      </span>
                    </div>
                    <p>{file.body}</p>
                    {file.is_biased && (
                      <div className="l2-bias-reveal">
                        <AlertTriangle size={14} />
                        <span>
                          <b>Biased source ({pts} pts):</b> {file.bias_note || 'Misleading or unverified source.'}
                        </span>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>

        <div className="l2-review-section">
          <div className="student-kicker">YOUR RULING ANSWERS</div>
          {questions.map((question) => {
            const submitted = responses.find((r) => r.response_key === `question:${question.id}`)
            const selectedAnswer = submitted?.response == null ? null : String(submitted.response)
            const correctAnswer = question.correct_answer == null ? null : String(question.correct_answer)
            const isCorrect =
              selectedAnswer !== null &&
              correctAnswer !== null &&
              selectedAnswer.toLowerCase() === correctAnswer.toLowerCase()
            return (
              <article className="reveal-question" key={question.id}>
                <div className="student-kicker">
                  RULING {question.position} · {Number(submitted?.score ?? 0)} / {question.points} PTS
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
                {question.explanation && <div className="question-explanation">{question.explanation}</div>}
              </article>
            )
          })}
        </div>

        <div className="continue-programme">
          {error && <div className="student-error">{error}</div>}
          <button className="student-primary" disabled={busy} onClick={() => void onContinue()}>
            {busy ? 'Continuing…' : 'Continue to Level 3'}
            {busy ? <LoaderCircle size={16} className="loading-spinner" /> : <ArrowRight size={16} />}
          </button>
        </div>
      </section>
    )
  }

  if (levelRemaining === 0) {
    return (
      <div className="answer-saved timeout-card">
        <div className="student-kicker">LEVEL TIME IS UP</div>
        <h3>Saving your investigation and ruling…</h3>
        <p>{error || 'Your opened files and selected answers are being saved automatically.'}</p>
        {error && (
          <button
            type="button"
            className="student-secondary"
            disabled={busy}
            onClick={() => void onSubmitRuling(draftAnswers, true)}
          >
            {busy ? 'Saving…' : 'Try again'}
          </button>
        )}
      </div>
    )
  }

  const allRulingAnswered =
    questions.length > 0 && questions.every((question) => Boolean(draftAnswers[question.id]?.trim()))

  if (stage === 'ruling') {
    return (
      <section className="l2-shell">
        <div className="l2-stage-bar">
          <button type="button" className="student-secondary l2-back-btn" disabled={busy} onClick={() => setStage('investigating')}>
            <ArrowLeft size={14} /> Back to case files
          </button>
          <div className="l2-ap-meter">
            <Coins size={14} />
            <span>
              Action Points left: <strong>{apLeft} of {apBudget}</strong>
            </span>
          </div>
        </div>

        {openedFiles.length > 0 && (
          <details className="student-evidence">
            <summary>
              <FolderOpen size={15} />
              <strong>Your opened case files</strong>
              <span>{openedFiles.length} inspected</span>
              <ChevronDown size={16} className="evidence-chevron" aria-hidden="true" />
            </summary>
            <div>
              {openedFiles.map((item) => (
                <article key={item.id}>
                  <strong>{item.title}</strong>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          </details>
        )}

        <article className="live-question question-card l2-ruling-card">
          <div className="question-meta">
            <span>
              <Scale size={13} /> YOUR RULING
            </span>
            <span>{questions.length} questions</span>
          </div>
          {questions.length === 0 ? (
            <div className="student-error">No ruling questions have been published for Level 2 yet.</div>
          ) : (
            <div className="l2-ruling-list">
              {questions.map((question, qIndex) => {
                const options = Array.isArray(question.options) ? question.options : []
                const selectedVal = draftAnswers[question.id] || ''
                return (
                  <div className="l2-ruling-question" key={question.id}>
                    <div className="student-kicker">
                      QUESTION {qIndex + 1} OF {questions.length} · {question.points} PTS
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
              disabled={!allRulingAnswered || busy}
              onClick={() => void onSubmitRuling(draftAnswers, false)}
            >
              {busy ? 'Submitting ruling…' : 'Submit ruling'}
              {busy ? <LoaderCircle size={16} className="loading-spinner" /> : <ArrowRight size={16} />}
            </button>
          </div>
        </article>
      </section>
    )
  }

  return (
    <section className="l2-shell">
      <div className="live-question l2-case-board">
        <div className="l2-board-header">
          <div className="l2-case-question-wrap">
            <div className="l2-case-question-badge">
              <span className="l2-q-pill">Q</span>
              <span className="student-kicker">CASE QUESTION · ACTION POINTS LEFT: {apLeft} OF {apBudget}</span>
            </div>
            <p className="l2-case-prompt">
              {level.case_prompt?.trim() ||
                level.instructions ||
                'Inspect the available case files wisely using your Action Points, then submit your ruling.'}
            </p>
          </div>
          <div className="l2-ap-meter">
            <Coins size={15} />
            <span>
              <strong>{apLeft}</strong> / {apBudget} AP left
            </span>
          </div>
        </div>

        <div className="l2-ap-guide">
          <Info size={15} />
          <div>
            <strong>How Action Points (AP) work:</strong> You have <b>{apBudget} AP</b> in total to inspect files below. Each file costs <b>1–3 AP</b> to unlock — you cannot open every file, and some sources may be biased or unhelpful. Your opened clues save automatically. When you are ready to answer, click <b>Go to ruling</b> (you can return to spend any leftover AP before submitting).
          </div>
        </div>

        <div className="l2-evidence-grid">
          {evidence.map((item) => {
            const isOpened = Boolean(item.opened)
            const cantAfford = !isOpened && apLeft < item.ap_cost
            const isOpening = openingId === item.id
            return (
              <button
                type="button"
                key={item.id}
                className={`l2-evidence-tile ${isOpened ? 'opened' : ''} ${cantAfford ? 'locked' : ''}`}
                disabled={isOpened || cantAfford || busy || Boolean(openingId)}
                onClick={() => void onOpenEvidence(item.id)}
              >
                <div className="l2-tile-icon">
                  {isOpening ? <LoaderCircle size={20} className="loading-spinner" /> : <EvidenceIcon icon={item.icon} size={20} />}
                </div>
                <strong>{item.title}</strong>
                <span>{isOpened ? 'Opened' : `${item.ap_cost} AP`}</span>
              </button>
            )
          })}
        </div>

        {error && <div className="student-error l2-board-error">{error}</div>}

        <div className="l2-opened-section">
          <div className="l2-opened-section-head">
            <span>
              <FileSearch size={14} /> Inspected files ({openedFiles.length})
            </span>
            <button
              type="button"
              className="student-primary"
              disabled={(evidence.length > 0 && openedFiles.length === 0) || busy}
              onClick={() => setStage('ruling')}
            >
              Go to ruling <ArrowRight size={15} />
            </button>
          </div>
          {openedFiles.length === 0 ? (
            <p className="l2-empty-note">Select a case file above to spend Action Points and inspect its details.</p>
          ) : (
            <div className="l2-opened-list">
              {openedFiles.map((file) => (
                <article className="l2-opened-card" key={file.id}>
                  <div className="l2-opened-head">
                    <span className="l2-opened-title">
                      <EvidenceIcon icon={file.icon} size={15} />
                      <strong>{file.title}</strong>
                    </span>
                    <span className="l2-ap-chip">{file.ap_cost} AP</span>
                  </div>
                  <p>{file.body}</p>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
