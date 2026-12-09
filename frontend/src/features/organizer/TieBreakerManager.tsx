import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  Clock3,
  Eye,
  Flame,
  Globe,
  LoaderCircle,
  Pencil,
  Plus,
  RotateCw,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { supabase } from '../../services/supabase'
import ConfirmModal from '../../components/ConfirmModal'
import OptionsListEditor, { syncAnswerWithOptions } from '../../components/OptionsListEditor'
import type {
  EventRow,
  ParticipantRow,
  TieBreakerQuestionRow,
  TieBreakerSubmissionRow,
} from '../../services/adminData'

type Props = {
  event: EventRow
  questions: TieBreakerQuestionRow[]
  participants: ParticipantRow[]
  submissions: TieBreakerSubmissionRow[]
  tiedParticipantIds: Set<string>
  refresh: () => Promise<void>
  notify: (message: string) => void
}

function formatTenthsDuration(startedAt?: string | null, submittedAt?: string | null) {
  if (!startedAt || !submittedAt) return '—'
  const ms = Math.max(0, new Date(submittedAt).getTime() - new Date(startedAt).getTime())
  const secs = ms / 1000
  if (secs < 60) return `${secs.toFixed(1)}s`
  const mins = Math.floor(secs / 60)
  const rem = (secs % 60).toFixed(1).padStart(4, '0')
  return `${mins}m ${rem}s`
}

export default function TieBreakerManager({
  event,
  questions,
  participants,
  submissions,
  tiedParticipantIds,
  refresh,
  notify,
}: Props) {
  const savedStatus = event.tie_breaker_status ?? 'draft'
  const savedDuration = event.tie_breaker_duration_seconds ?? 90
  const savedTarget = event.tie_breaker_target ?? 'all_completed'
  const savedIds = event.tie_breaker_participant_ids ?? []

  const [durationSeconds, setDurationSeconds] = useState(String(savedDuration))
  const [targetMode, setTargetMode] = useState<'all_completed' | 'selected'>(savedTarget)
  const [selectedIds, setSelectedIds] = useState<string[]>(savedIds)
  const [controlError, setControlError] = useState('')

  // Question form state (add + edit)
  const [editingId, setEditingId] = useState('')
  const [prompt, setPrompt] = useState('')
  const [optionList, setOptionList] = useState<string[]>(['', ''])
  const [answer, setAnswer] = useState('')
  const [points, setPoints] = useState('1')
  const [formError, setFormError] = useState('')
  const [listError, setListError] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [expandedParticipantId, setExpandedParticipantId] = useState('')
  const [confirmClose, setConfirmClose] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<{ question: TieBreakerQuestionRow; usedCount: number } | null>(null)

  useEffect(() => {
    setDurationSeconds(String(event.tie_breaker_duration_seconds ?? 90))
    setTargetMode(event.tie_breaker_target ?? 'all_completed')
    setSelectedIds(event.tie_breaker_participant_ids ?? [])
  }, [event.tie_breaker_duration_seconds, event.tie_breaker_target, event.tie_breaker_participant_ids])

  const parsedOptions = useMemo(
    () => optionList.map((item) => item.trim()).filter(Boolean),
    [optionList],
  )

  const completedParticipants = useMemo(
    () => participants.filter((participant) => participant.program_status === 'completed'),
    [participants],
  )

  const settingsDirty =
    Number(durationSeconds) !== savedDuration ||
    targetMode !== savedTarget ||
    JSON.stringify([...selectedIds].sort()) !== JSON.stringify([...savedIds].sort())

  function resetQuestionForm() {
    setEditingId('')
    setPrompt('')
    setOptionList(['', ''])
    setAnswer('')
    setPoints('1')
    setFormError('')
  }

  function startEdit(question: TieBreakerQuestionRow) {
    const labels = (Array.isArray(question.options) ? question.options : [])
      .map((item) => (typeof item === 'string' ? item : (item as { label?: string })?.label || ''))
      .map((item) => item.trim())
      .filter(Boolean)
    const currentAnswer = question.correct_answer == null ? '' : String(question.correct_answer)
    setEditingId(question.id)
    setPrompt(question.prompt)
    setOptionList(labels.length >= 2 ? labels : ['', ''])
    setAnswer(labels.includes(currentAnswer) ? currentAnswer : labels[0] || '')
    setPoints(String(question.points ?? 1))
    setFormError('')
  }

  function changeOptions(nextOptions: string[]) {
    syncAnswerWithOptions(optionList, nextOptions, answer, setAnswer)
    setOptionList(nextOptions)
  }

  async function saveControl(nextStatus?: 'draft' | 'live' | 'closed') {
    if (!supabase) return
    const duration = Number(durationSeconds)
    if (!Number.isInteger(duration) || duration < 10 || duration > 3600) {
      setControlError('Tie-breaker total timer must be between 10 and 3600 seconds.')
      return
    }
    if (targetMode === 'selected' && selectedIds.length === 0) {
      setControlError('Select at least one participant, or switch target to All completed participants.')
      return
    }
    if (nextStatus === 'live' && !questions.some((q) => q.is_published)) {
      setControlError('Add and publish at least one tie-breaker question before publishing the tie-breaker.')
      return
    }
    setBusyAction(nextStatus ? `status:${nextStatus}` : 'settings')
    setControlError('')
    try {
      const update: Record<string, unknown> = {
        tie_breaker_duration_seconds: duration,
        tie_breaker_target: targetMode,
        tie_breaker_participant_ids: targetMode === 'selected' ? selectedIds : [],
      }
      if (nextStatus) {
        update.tie_breaker_status = nextStatus
        if (nextStatus === 'live') update.tie_breaker_started_at = new Date().toISOString()
      }
      const { error } = await supabase.from('events').update(update).eq('id', event.id)
      if (error) throw error
      await refresh()
      notify(
        nextStatus === 'live'
          ? 'Tie-breaker published! Eligible participants can refresh to begin.'
          : nextStatus === 'closed'
            ? 'Tie-breaker closed'
            : 'Tie-breaker settings saved',
      )
    } catch (cause) {
      setControlError(cause instanceof Error ? cause.message : 'Could not update tie-breaker settings.')
    } finally {
      setBusyAction('')
    }
  }

  async function saveQuestion(formEvent: React.FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (!supabase) return
    setFormError('')
    const trimmedPrompt = prompt.trim()
    if (!trimmedPrompt) {
      setFormError('Enter the tie-breaker question.')
      return
    }
    if (parsedOptions.length < 2) {
      setFormError('Add at least two options (one per line).')
      return
    }
    if (parsedOptions.length > 6) {
      setFormError('Use no more than six options.')
      return
    }
    if (new Set(parsedOptions.map((item) => item.toLowerCase())).size !== parsedOptions.length) {
      setFormError('Each option must be unique.')
      return
    }
    if (!answer || !parsedOptions.includes(answer)) {
      setFormError('Select the correct answer.')
      return
    }
    const pts = Number(points)
    if (!Number.isFinite(pts) || pts < 0 || pts > 100) {
      setFormError('Points must be between 0 and 100.')
      return
    }
    setBusyAction('save-q')
    try {
      if (editingId) {
        const { error } = await supabase
          .from('tie_breaker_questions')
          .update({
            prompt: trimmedPrompt,
            options: parsedOptions.map((label) => ({ label })),
            correct_answer: answer,
            points: pts,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingId)
        if (error) throw error
        resetQuestionForm()
        await refresh()
        notify('Tie-breaker question updated')
      } else {
        const nextPosition = questions.reduce((max, item) => Math.max(max, item.position), 0) + 1
        const { error } = await supabase.from('tie_breaker_questions').insert({
          event_id: event.id,
          position: nextPosition,
          prompt: trimmedPrompt,
          options: parsedOptions.map((label) => ({ label })),
          correct_answer: answer,
          points: pts,
          is_published: true,
        })
        if (error) throw error
        resetQuestionForm()
        await refresh()
        notify('Tie-breaker question added')
      }
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Could not save tie-breaker question.')
    } finally {
      setBusyAction('')
    }
  }

  async function togglePublished(question: TieBreakerQuestionRow) {
    if (!supabase) return
    setBusyAction(`pub:${question.id}`)
    setListError('')
    try {
      const { error } = await supabase
        .from('tie_breaker_questions')
        .update({ is_published: !question.is_published })
        .eq('id', question.id)
      if (error) throw error
      await refresh()
      notify(question.is_published ? 'Tie-breaker question unpublished' : 'Tie-breaker question published')
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : 'Could not update publishing status.')
    } finally {
      setBusyAction('')
    }
  }

  async function requestDelete(question: TieBreakerQuestionRow) {
    const localCount = submissions.filter((item) => item.question_id === question.id).length
    setPendingDelete({ question, usedCount: localCount })
    if (!supabase) return
    const { count } = await supabase
      .from('tie_breaker_submissions')
      .select('id', { count: 'exact', head: true })
      .eq('question_id', question.id)
    if (typeof count === 'number' && count > localCount) {
      setPendingDelete((current) =>
        current && current.question.id === question.id ? { ...current, usedCount: count } : current,
      )
    }
  }

  async function deleteQuestion(id: string) {
    if (!supabase) return
    setBusyAction(`del:${id}`)
    setListError('')
    try {
      const { error } = await supabase.from('tie_breaker_questions').delete().eq('id', id)
      if (error) throw error
      if (editingId === id) resetQuestionForm()
      setPendingDelete(null)
      await refresh()
      notify('Tie-breaker question deleted')
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : 'Could not delete tie-breaker question.')
    } finally {
      setBusyAction('')
    }
  }

  const publishedQuestions = useMemo(
    () => questions.filter((q) => q.is_published).sort((a, b) => a.position - b.position),
    [questions],
  )
  const maxTiePoints = useMemo(
    () => publishedQuestions.reduce((sum, q) => sum + Number(q.points || 0), 0),
    [publishedQuestions],
  )

  const leaderboardRows = useMemo(() => {
    const relevant = participants.filter((p) => {
      const hasSub = submissions.some((s) => s.participant_id === p.id)
      const isTarget =
        savedStatus !== 'draft' &&
        p.program_status === 'completed' &&
        (savedTarget === 'all_completed' || savedIds.includes(p.id))
      return hasSub || Boolean(p.tie_breaker_submitted_at) || isTarget
    })
    return relevant
      .map((participant) => {
        const subs = submissions.filter((s) => s.participant_id === participant.id)
        const earned = subs.reduce((sum, s) => sum + Number(s.score || 0), 0)
        const ms =
          participant.tie_breaker_started_at && participant.tie_breaker_submitted_at
            ? Math.max(
                0,
                new Date(participant.tie_breaker_submitted_at).getTime() -
                  new Date(participant.tie_breaker_started_at).getTime(),
              )
            : null
        return {
          participant,
          subs,
          earned,
          ms,
          submitted: Boolean(participant.tie_breaker_submitted_at),
        }
      })
      .sort((a, b) => {
        if (a.submitted !== b.submitted) return a.submitted ? -1 : 1
        if (a.submitted && b.submitted) {
          return (
            b.earned - a.earned ||
            (a.ms ?? Number.MAX_SAFE_INTEGER) - (b.ms ?? Number.MAX_SAFE_INTEGER) ||
            a.participant.display_name.localeCompare(b.participant.display_name)
          )
        }
        return a.participant.display_name.localeCompare(b.participant.display_name)
      })
  }, [participants, submissions, savedStatus, savedTarget, savedIds])

  return (
    <div className="library-stack">
      <section className="panel l2-case-panel">
        <div className="panel-head">
          <div>
            <div className="section-kicker">SUDDEN-DEATH CONTROL · ONE SHARED TIMER</div>
            <h2>Tie-breaker setup & publish</h2>
          </div>
          <span className={`state-badge ${savedStatus === 'live' ? 'live' : savedStatus === 'closed' ? 'completed' : 'ready'}`}>
            <i /> {savedStatus === 'live' ? 'Published (Live)' : savedStatus}
          </span>
        </div>

        <div className="question-form">
          <label>
            Total timer for all questions (seconds)
            <span className="field-hint">Single countdown covering all published tie-breaker questions (10–3600s).</span>
            <input
              type="number"
              min="10"
              max="3600"
              value={durationSeconds}
              onChange={(e) => setDurationSeconds(e.target.value)}
            />
          </label>

          <label>
            Who sees the tie-breaker
            <span className="field-hint">Choose whether all completed participants or only selected tied participants see it.</span>
            <select value={targetMode} onChange={(e) => setTargetMode(e.target.value as 'all_completed' | 'selected')}>
              <option value="all_completed">All completed participants</option>
              <option value="selected">Selected participants only</option>
            </select>
          </label>

          {targetMode === 'selected' && (
            <div className="full-field tb-participant-picker">
              <div className="tb-picker-head">
                <span className="field-label">
                  <Users size={13} /> Select participants ({selectedIds.length} selected)
                </span>
                {tiedParticipantIds.size > 0 && (
                  <button
                    type="button"
                    className="filter-btn"
                    onClick={() => setSelectedIds(Array.from(tiedParticipantIds))}
                  >
                    Select tied ({tiedParticipantIds.size})
                  </button>
                )}
              </div>
              {completedParticipants.length === 0 ? (
                <p className="empty-questions">No completed participants yet.</p>
              ) : (
                <div className="tb-participant-chips">
                  {completedParticipants.map((p) => {
                    const checked = selectedIds.includes(p.id)
                    const isTied = tiedParticipantIds.has(p.id)
                    return (
                      <label className={`tb-participant-chip ${checked ? 'checked' : ''}`} key={p.id}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                            )
                          }
                        />
                        <span>{p.display_name}</span>
                        {isTied && <b className="tie-tag">Tied</b>}
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <div className="settings-note full-field">
            <Globe size={16} />
            <span>
              When you click <strong>Publish tie-breaker</strong>, eligible completed participants can refresh their screen to answer all{' '}
              <strong>{publishedQuestions.length}</strong> published tie-breaker questions under a single{' '}
              <strong>{durationSeconds || 90}s</strong> timer.
            </span>
          </div>

          {controlError && <div className="form-error full-field">{controlError}</div>}

          <div className="full-field tb-control-actions">
            <button
              type="button"
              className="btn secondary"
              disabled={!!busyAction || !settingsDirty}
              onClick={() => void saveControl()}
            >
              {busyAction === 'settings' ? (
                <LoaderCircle size={14} className="loading-spinner" />
              ) : settingsDirty ? (
                <Save size={14} />
              ) : (
                <Check size={14} />
              )}
              {busyAction === 'settings' ? 'Saving…' : settingsDirty ? 'Save settings' : 'Saved'}
            </button>

            {savedStatus !== 'live' ? (
              <button
                type="button"
                className="btn primary"
                disabled={!!busyAction}
                onClick={() => void saveControl('live')}
              >
                {busyAction === 'status:live' ? (
                  <LoaderCircle size={14} className="loading-spinner" />
                ) : (
                  <Flame size={14} />
                )}
                {busyAction === 'status:live' ? 'Publishing…' : 'Publish tie-breaker'}
              </button>
            ) : (
              <button
                type="button"
                className="btn danger"
                disabled={!!busyAction}
                onClick={() => setConfirmClose(true)}
              >
                {busyAction === 'status:closed' ? <LoaderCircle size={14} className="loading-spinner" /> : <X size={14} />}
                Close tie-breaker
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="db-question-layout">
        <section className="panel question-editor">
          <div className="panel-head">
            <div>
              <div className="section-kicker">RAPID QUESTIONS (RECOMMENDED 3–5)</div>
              <h2>{editingId ? 'Edit tie-breaker question' : 'Add tie-breaker question'}</h2>
            </div>
            {editingId && (
              <button type="button" className="filter-btn" onClick={resetQuestionForm}>
                <X size={13} /> Cancel edit
              </button>
            )}
          </div>
          <form onSubmit={saveQuestion} className="question-form">
            <label className="full-field">
              Question prompt
              <textarea
                required
                rows={3}
                maxLength={2000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Write a concise rapid tie-breaker question"
              />
            </label>
            <OptionsListEditor
              options={optionList}
              onChange={changeOptions}
            />
            <label>
              Correct answer
              <select required value={answer} onChange={(e) => setAnswer(e.target.value)}>
                <option value="" disabled>
                  Select the right option
                </option>
                {parsedOptions.map((option, index) => (
                  <option key={`${option}-${index}`} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Points
              <input
                type="number"
                required
                min="0"
                max="100"
                step="1"
                value={points}
                onChange={(e) => setPoints(e.target.value)}
              />
            </label>
            {formError && <div className="form-error full-field">{formError}</div>}
            <div className="full-field">
              <button className="btn primary" disabled={!!busyAction}>
                {busyAction === 'save-q' ? (
                  <LoaderCircle size={15} className="loading-spinner" />
                ) : editingId ? (
                  <Save size={15} />
                ) : (
                  <Plus size={15} />
                )}
                {busyAction === 'save-q' ? 'Saving…' : editingId ? 'Update question' : 'Add question'}
              </button>
            </div>
          </form>
        </section>

        <section className="panel question-list-panel">
          <div className="panel-head">
            <div>
              <div className="section-kicker">TIE-BREAKER BANK</div>
              <h2>
                Saved questions <span className="muted-count">{questions.length}</span>
              </h2>
            </div>
            <span className="l2-ruling-pts-total">
              <Clock3 size={13} /> {publishedQuestions.length} active · {maxTiePoints} pts
            </span>
          </div>
          {listError && <div className="form-error list-action-error">{listError}</div>}
          {questions.length === 0 ? (
            <p className="empty-questions">No tie-breaker questions yet. Add 3–5 quick questions to be ready if a tie occurs.</p>
          ) : (
            questions.map((question) => (
              <article className="saved-question" key={question.id}>
                <div>
                  <span className="saved-question-meta">
                    Q{question.position} · {question.points} pts · {question.is_published ? 'Published' : 'Draft'}
                  </span>
                  <strong>{question.prompt}</strong>
                  <small>Correct answer: {question.correct_answer ? String(question.correct_answer) : 'Not set'}</small>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={!!busyAction}
                  aria-label={`Edit tie-breaker question ${question.position}`}
                  onClick={() => startEdit(question)}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="publish-question"
                  disabled={!!busyAction}
                  onClick={() => void togglePublished(question)}
                >
                  {busyAction === `pub:${question.id}` ? 'Updating…' : question.is_published ? 'Unpublish' : 'Publish'}
                </button>
                <button
                  type="button"
                  className="icon-btn delete-question"
                  disabled={!!busyAction}
                  aria-label="Delete tie-breaker question"
                  onClick={() => void requestDelete(question)}
                >
                  {busyAction === `del:${question.id}` ? <LoaderCircle size={15} className="loading-spinner" /> : <Trash2 size={15} />}
                </button>
              </article>
            ))
          )}
        </section>
      </div>

      <section className="panel page-panel">
        <div className="panel-head">
          <div>
            <div className="section-kicker">DECIDE THE WINNER</div>
            <h2>Tie-breaker results <span className="muted-count">{leaderboardRows.filter((r) => r.submitted).length} submitted</span></h2>
          </div>
          <button type="button" className="filter-btn" disabled={!!busyAction} onClick={() => void refresh()}>
            <RotateCw size={14} /> Refresh results
          </button>
        </div>
        <p className="results-explainer">
          Ranked by tie-breaker score first, then fastest submission time (down to 0.1s).
        </p>
        {leaderboardRows.length === 0 ? (
          <div className="participants-empty">
            <Flame size={22} />
            <strong>No tie-breaker submissions yet</strong>
            <span>Publish the tie-breaker when needed and ask tied participants to refresh their screen.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="wide-table">
              <thead>
                <tr>
                  <th>RANK</th>
                  <th>PARTICIPANT / TEAM</th>
                  <th>SCORE</th>
                  <th>TIME TAKEN</th>
                  <th>STATUS</th>
                  <th>ANSWERS</th>
                </tr>
              </thead>
              <tbody>
                {leaderboardRows.map((row, index) => {
                  const isExpanded = expandedParticipantId === row.participant.id
                  const initials = row.participant.display_name
                    .split(/\s+/)
                    .map((p) => p[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()
                  return [
                    <tr key={`tb-row-${row.participant.id}`}>
                      <td>
                        {row.submitted ? (
                          <span className={`rank-badge rank-${index + 1}`}>{String(index + 1).padStart(2, '0')}</span>
                        ) : (
                          <span className="rank-pending">—</span>
                        )}
                      </td>
                      <td>
                        <div className="student-cell">
                          <div className={`avatar ${['blue', 'green', 'violet', 'orange'][index % 4]}`}>{initials}</div>
                          <span>
                            <strong>{row.participant.display_name}</strong>
                            <small>{row.participant.team_name || 'Individual'}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <strong className="points-cell">
                          {row.submitted ? (
                            <>
                              {row.earned} <small>/ {maxTiePoints}</small>
                            </>
                          ) : (
                            '—'
                          )}
                        </strong>
                      </td>
                      <td className="time-cell">
                        {row.submitted
                          ? formatTenthsDuration(row.participant.tie_breaker_started_at, row.participant.tie_breaker_submitted_at)
                          : row.participant.tie_breaker_started_at
                            ? 'Answering…'
                            : 'Waiting refresh'}
                      </td>
                      <td>
                        <span className={`review-state ${row.submitted ? 'reviewed' : ''}`}>
                          {row.submitted ? 'Submitted' : row.participant.tie_breaker_started_at ? 'In progress' : 'Pending'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="answer-review-toggle"
                          onClick={() => setExpandedParticipantId(isExpanded ? '' : row.participant.id)}
                        >
                          <Eye size={14} />
                          {isExpanded ? 'Hide answers' : 'View answers'}
                        </button>
                      </td>
                    </tr>,
                    isExpanded ? (
                      <tr key={`tb-ans-${row.participant.id}`} className="answer-review-row">
                        <td colSpan={6}>
                          <div className="answer-review-panel">
                            {publishedQuestions.map((q) => {
                              const sub = row.subs.find((s) => s.question_id === q.id)
                              const result = !sub ? 'Not answered' : sub.score > 0 ? 'Correct' : 'Wrong'
                              return (
                                <article className="answer-review-question" key={q.id}>
                                  <div>
                                    <span className="answer-review-number">Tie-breaker Q{q.position}</span>
                                    <strong>{q.prompt}</strong>
                                  </div>
                                  <div className="answer-review-values">
                                    <p>
                                      <b>Participant answer</b>
                                      <span>{sub ? String(sub.response) : 'Not answered'}</span>
                                    </p>
                                    <p>
                                      <b>Correct answer</b>
                                      <span>{String(q.correct_answer)}</span>
                                    </p>
                                    <span className={`answer-review-result ${result.toLowerCase().replace(' ', '-')}`}>
                                      {result}
                                    </span>
                                  </div>
                                </article>
                              )
                            })}
                          </div>
                        </td>
                      </tr>
                    ) : null,
                  ]
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmModal
        open={confirmClose}
        tone="warning"
        title="Close tie-breaker round?"
        message="Participants who have not submitted yet will no longer be able to start or submit tie-breaker answers."
        confirmLabel="Close tie-breaker"
        busy={busyAction === 'status:closed'}
        onCancel={() => setConfirmClose(false)}
        onConfirm={async () => {
          await saveControl('closed')
          setConfirmClose(false)
        }}
      />

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={pendingDelete && pendingDelete.usedCount > 0 ? 'Delete tie-breaker question with answers?' : 'Delete this tie-breaker question?'}
        message="This will permanently remove the tie-breaker question and its answer key."
        warningText={
          pendingDelete && pendingDelete.usedCount > 0
            ? `Warning: ${pendingDelete.usedCount} ${
                pendingDelete.usedCount === 1 ? 'participant has' : 'participants have'
              } already answered this tie-breaker question.`
            : undefined
        }
        itemPreview={pendingDelete ? `Q${pendingDelete.question.position}: ${pendingDelete.question.prompt}` : undefined}
        confirmLabel={pendingDelete && pendingDelete.usedCount > 0 ? 'Delete anyway' : 'Delete question'}
        busy={Boolean(pendingDelete && busyAction === `del:${pendingDelete.question.id}`)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void deleteQuestion(pendingDelete.question.id)
        }}
      />
    </div>
  )
}
