import { useMemo, useState } from 'react'
import { AlertTriangle, Award, Check, FileSearch } from 'lucide-react'
import { maxEvidencePointsWithinBudget } from '../../services/adminData'
import { EvidenceIcon } from '../../services/evidenceIcons'
import type {
  Level2EvidenceItem,
  Level2EvidenceOpen,
  Level2Question,
  Level2Response,
} from './Level2ParticipantView'

export type FinalLevelSummary = {
  id: string
  number: number
  title: string
  action_points_budget?: number
  questions: Level2Question[]
  evidence: Level2EvidenceItem[]
}

type Props = {
  participantName: string
  finalLevels: FinalLevelSummary[]
  evidenceOpens: Level2EvidenceOpen[]
  responses: Level2Response[]
}

function formatChoiceLabel(question: Level2Question, raw: unknown): string {
  if (raw == null) return 'No answer submitted'
  const text = String(raw)
  if (question.kind === 'green_red' && Array.isArray(question.options)) {
    const isRed = text.toLowerCase().startsWith('red')
    const match = question.options.find(
      (opt) => typeof opt?.label === 'string' && opt.label.toLowerCase().startsWith(isRed ? 'red' : 'green'),
    )
    if (match?.description?.trim()) return match.description.trim()
    return isRed ? 'Professionally unacceptable' : 'Professionally acceptable'
  }
  return text
}

export default function FinalResultsView({ participantName, finalLevels, evidenceOpens, responses }: Props) {
  const [filterLevel, setFilterLevel] = useState<number | 'all'>('all')

  const responseMap = useMemo(() => {
    const map = new Map<string, Level2Response>()
    for (const item of responses) map.set(item.response_key, item)
    return map
  }, [responses])

  const levelSummaries = useMemo(() => {
    return finalLevels
      .slice()
      .sort((a, b) => a.number - b.number)
      .map((lvl) => {
        const questions = Array.isArray(lvl.questions) ? lvl.questions : []
        const evidence = Array.isArray(lvl.evidence) ? lvl.evidence : []
        const questionMax = questions.reduce((sum, q) => sum + Number(q.points || 0), 0)
        const questionEarned = questions.reduce((sum, q) => {
          const sub = responseMap.get(`question:${q.id}`)
          return sum + Number(sub?.score ?? 0)
        }, 0)

        let correct = 0
        let wrong = 0
        let unanswered = 0
        for (const q of questions) {
          const sub = responseMap.get(`question:${q.id}`)
          if (!sub || sub.response == null) {
            unanswered += 1
          } else if (
            q.correct_answer != null &&
            String(sub.response).toLowerCase() === String(q.correct_answer).toLowerCase()
          ) {
            correct += 1
          } else {
            wrong += 1
          }
        }

        const apBudget = lvl.action_points_budget ?? 8
        const evidenceIds = new Set(evidence.map((e) => e.id))
        const openedIds = new Set(
          evidenceOpens.filter((o) => evidenceIds.has(o.evidence_id)).map((o) => o.evidence_id),
        )
        const openedFiles = evidence.filter((e) => e.opened || openedIds.has(e.id))
        const apUsed = evidenceOpens
          .filter((o) => evidenceIds.has(o.evidence_id))
          .reduce((sum, o) => sum + Number(o.ap_spent || 0), 0)
        const evidenceEarned =
          lvl.number === 2 ? openedFiles.reduce((sum, e) => sum + Number(e.points ?? 0), 0) : 0
        const evidenceMax =
          lvl.number === 2
            ? maxEvidencePointsWithinBudget(
                evidence.map((e) => ({ ap_cost: e.ap_cost ?? 1, points: Number(e.points ?? 0) })),
                apBudget,
              )
            : 0

        const totalEarned = questionEarned + evidenceEarned
        const totalMax = questionMax + evidenceMax
        const percent =
          totalMax > 0 ? Math.max(0, Math.min(100, Math.round((totalEarned / totalMax) * 100))) : 0

        return {
          level: lvl,
          questions,
          evidence,
          openedFiles,
          apBudget,
          apUsed,
          evidenceEarned,
          evidenceMax,
          questionEarned,
          questionMax,
          totalEarned,
          totalMax,
          percent,
          correct,
          wrong,
          unanswered,
        }
      })
  }, [finalLevels, evidenceOpens, responseMap])

  const overallEarned = levelSummaries.reduce((sum, item) => sum + item.totalEarned, 0)
  const overallMax = levelSummaries.reduce((sum, item) => sum + item.totalMax, 0)
  const overallPercent =
    overallMax > 0 ? Math.max(0, Math.min(100, Math.round((overallEarned / overallMax) * 100))) : 0

  if (levelSummaries.length === 0) {
    return (
      <div className="student-wait">
        <div className="wait-check">
          <Check size={19} />
        </div>
        <div className="student-kicker">ALL DONE</div>
        <h2>Thanks for taking part, {participantName}.</h2>
        <p>Your responses are saved. The organizer will review the results.</p>
      </div>
    )
  }

  const visibleLevels =
    filterLevel === 'all' ? levelSummaries : levelSummaries.filter((item) => item.level.number === filterLevel)

  return (
    <div className="final-results-stack">
      <section className="student-reveal final-hero-card">
        <div className="reveal-banner">
          <div>
            <div className="student-kicker">PROGRAMME COMPLETE · ENTIRE RESULTS</div>
            <h2>
              Final Score: {overallEarned} / {overallMax} pts ({overallPercent}%)
            </h2>
          </div>
          <span>
            <Award size={16} /> Completed
          </span>
        </div>

        <div className="final-level-cards">
          {levelSummaries.map((item) => (
            <button
              type="button"
              key={item.level.id}
              className={`final-level-summary-card ${filterLevel === item.level.number ? 'active' : ''}`}
              onClick={() =>
                setFilterLevel((current) => (current === item.level.number ? 'all' : item.level.number))
              }
            >
              <div className="final-level-card-top">
                <span className="student-kicker">LEVEL {item.level.number}</span>
                <strong className="final-level-percent">{item.percent}%</strong>
              </div>
              <h3>{item.level.title}</h3>
              <div className="final-level-score-line">
                <span>
                  {item.totalEarned} / {item.totalMax} pts
                </span>
                {item.level.number === 2 ? (
                  <small>
                    Evidence {item.evidenceEarned > 0 ? `+${item.evidenceEarned}` : item.evidenceEarned}/{item.evidenceMax} · Ruling {item.questionEarned}/{item.questionMax}
                  </small>
                ) : (
                  <small>
                    {item.correct} right · {item.wrong} wrong · {item.unanswered} skipped
                  </small>
                )}
              </div>
            </button>
          ))}
        </div>
      </section>

      <nav className="final-filter-bar" aria-label="Filter results by level">
        <button
          type="button"
          className={`final-filter-pill ${filterLevel === 'all' ? 'active' : ''}`}
          onClick={() => setFilterLevel('all')}
        >
          All 3 levels
        </button>
        {levelSummaries.map((item) => (
          <button
            type="button"
            key={item.level.id}
            className={`final-filter-pill ${filterLevel === item.level.number ? 'active' : ''}`}
            onClick={() => setFilterLevel(item.level.number)}
          >
            Level {item.level.number} ({item.percent}%)
          </button>
        ))}
      </nav>

      {visibleLevels.map((item) => (
        <section className="student-reveal final-level-section" key={item.level.id}>
          <div className="reveal-banner">
            <div>
              <div className="student-kicker">LEVEL {item.level.number} RESULT</div>
              <h2>{item.level.title}</h2>
            </div>
            <span className="final-section-score">
              {item.totalEarned} / {item.totalMax} pts · {item.percent}%
            </span>
          </div>

          <div className="level-one-score-counts">
            <div className="score-correct">
              <strong>{item.correct}</strong>
              <span>Correct</span>
            </div>
            <div className="score-wrong">
              <strong>{item.wrong}</strong>
              <span>Wrong</span>
            </div>
            <div className="score-unanswered">
              <strong>{item.unanswered}</strong>
              <span>Not answered</span>
            </div>
          </div>

          {item.level.number === 2 && (
            <div className="l2-review-section">
              <div className="student-kicker">
                <FileSearch size={12} /> CASE FILES INSPECTED ({item.openedFiles.length} FILES · {item.apUsed} / {item.apBudget} AP · EVIDENCE {item.evidenceEarned > 0 ? `+${item.evidenceEarned}` : item.evidenceEarned} / {item.evidenceMax} PTS)
              </div>
              {item.openedFiles.length === 0 ? (
                <p className="l2-empty-note">No evidence files were opened in Level 2.</p>
              ) : (
                <div className="l2-opened-list">
                  {item.openedFiles.map((file) => {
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
          )}

          {item.questions.length === 0 ? (
            <div className="l2-review-section">
              <p className="l2-empty-note">No published questions in this level.</p>
            </div>
          ) : (
            item.questions.map((question) => {
              const submitted = responseMap.get(`question:${question.id}`)
              const hasAnswer = submitted != null && submitted.response != null
              const selectedDisplay = hasAnswer ? formatChoiceLabel(question, submitted.response) : null
              const correctDisplay =
                question.correct_answer == null ? 'Answer key not set' : formatChoiceLabel(question, question.correct_answer)
              const isCorrect =
                hasAnswer &&
                question.correct_answer != null &&
                String(submitted.response).toLowerCase() === String(question.correct_answer).toLowerCase()
              return (
                <article className="reveal-question" key={question.id}>
                  <div className="student-kicker">
                    {item.level.number === 2 ? `RULING ${question.position}` : `QUESTION ${question.position}`} ·{' '}
                    {Number(submitted?.score ?? 0)} / {question.points} PTS
                  </div>
                  <p>{question.prompt}</p>
                  <div className="answer-comparison">
                    <div className="correct-answer">
                      <strong>Correct answer</strong>
                      <span>{correctDisplay}</span>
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
          )}
        </section>
      ))}
    </div>
  )
}
