import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, Coins, FilePlus2, FolderSearch, LoaderCircle, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { supabase } from '../../services/supabase'
import ConfirmModal from '../../components/ConfirmModal'
import {
  maxEvidencePointsWithinBudget,
  type EvidenceItemRow,
  type LevelRow,
  type ParticipantEvidenceOpenRow,
  type QuestionRow,
  type SubmissionRow,
} from '../../services/adminData'
import { EVIDENCE_ICONS, EvidenceIcon } from '../../services/evidenceIcons'

type Props = {
  level: LevelRow
  evidenceItems: EvidenceItemRow[]
  questions: QuestionRow[]
  submissions: SubmissionRow[]
  evidenceOpens: ParticipantEvidenceOpenRow[]
  refresh: () => Promise<void>
  notify: (message: string) => void
}

export default function Level2CaseManager({ level, evidenceItems, questions, submissions, evidenceOpens, refresh, notify }: Props) {
  const [casePrompt, setCasePrompt] = useState(level.case_prompt || '')
  const [apBudget, setApBudget] = useState(String(level.action_points_budget || 8))
  const [caseError, setCaseError] = useState('')

  // Evidence form state (used for both add and edit)
  const [editingEvidenceId, setEditingEvidenceId] = useState('')
  const [evTitle, setEvTitle] = useState('')
  const [evIcon, setEvIcon] = useState('file')
  const [evCost, setEvCost] = useState('1')
  const [evPoints, setEvPoints] = useState('10')
  const [evBody, setEvBody] = useState('')
  const [evBiased, setEvBiased] = useState(false)
  const [evBiasNote, setEvBiasNote] = useState('')
  const [evError, setEvError] = useState('')

  // Ruling question form state (used for both add and edit)
  const [editingQuestionId, setEditingQuestionId] = useState('')
  const [rulingPrompt, setRulingPrompt] = useState('')
  const [rulingOptions, setRulingOptions] = useState('')
  const [rulingAnswer, setRulingAnswer] = useState('')
  const [rulingPoints, setRulingPoints] = useState('25')
  const [rulingExplanation, setRulingExplanation] = useState('')
  const [rulingError, setRulingError] = useState('')

  const [busyAction, setBusyAction] = useState('')
  const [confirmState, setConfirmState] = useState<
    | { kind: 'evidence'; item: EvidenceItemRow; usedCount: number }
    | { kind: 'question'; item: QuestionRow; usedCount: number }
    | null
  >(null)

  async function requestDeleteEvidence(item: EvidenceItemRow) {
    const localCount = evidenceOpens.filter((open) => open.evidence_id === item.id).length
    setConfirmState({ kind: 'evidence', item, usedCount: localCount })
    if (!supabase) return
    const { count } = await supabase
      .from('participant_evidence_opens')
      .select('id', { count: 'exact', head: true })
      .eq('evidence_id', item.id)
    if (typeof count === 'number' && count > localCount) {
      setConfirmState((current) =>
        current && current.kind === 'evidence' && current.item.id === item.id
          ? { ...current, usedCount: count }
          : current,
      )
    }
  }

  async function requestDeleteQuestion(question: QuestionRow) {
    const localCount = submissions.filter((sub) => sub.question_id === question.id).length
    setConfirmState({ kind: 'question', item: question, usedCount: localCount })
    if (!supabase) return
    const { count } = await supabase
      .from('answer_submissions')
      .select('id', { count: 'exact', head: true })
      .eq('question_id', question.id)
    if (typeof count === 'number' && count > localCount) {
      setConfirmState((current) =>
        current && current.kind === 'question' && current.item.id === question.id
          ? { ...current, usedCount: count }
          : current,
      )
    }
  }

  useEffect(() => {
    setCasePrompt(level.case_prompt || '')
    setApBudget(String(level.action_points_budget || 8))
  }, [level.id, level.case_prompt, level.action_points_budget])

  const parsedBudget = Math.max(1, Math.min(100, Math.floor(Number(apBudget) || 8)))
  const totalEvidenceCost = useMemo(
    () => evidenceItems.reduce((sum, item) => sum + Number(item.ap_cost || 1), 0),
    [evidenceItems],
  )
  const maxEvidenceScore = useMemo(
    () => maxEvidencePointsWithinBudget(evidenceItems, parsedBudget),
    [evidenceItems, parsedBudget],
  )
  const totalRulingPoints = useMemo(
    () => questions.reduce((sum, q) => sum + Number(q.points || 0), 0),
    [questions],
  )

  const caseDirty = casePrompt !== (level.case_prompt || '') || Number(apBudget) !== (level.action_points_budget || 8)

  const parsedOptions = useMemo(
    () => rulingOptions.split('\n').map((item) => item.trim()).filter(Boolean),
    [rulingOptions],
  )

  function resetEvidenceForm() {
    setEditingEvidenceId('')
    setEvTitle('')
    setEvIcon('file')
    setEvCost('1')
    setEvPoints('10')
    setEvBody('')
    setEvBiased(false)
    setEvBiasNote('')
    setEvError('')
  }

  function startEditEvidence(item: EvidenceItemRow) {
    setEditingEvidenceId(item.id)
    setEvTitle(item.title)
    setEvIcon(item.icon || 'file')
    setEvCost(String(item.ap_cost ?? 1))
    setEvPoints(String(item.points ?? 0))
    setEvBody(item.body || '')
    setEvBiased(Boolean(item.is_biased))
    setEvBiasNote(item.bias_note || '')
    setEvError('')
  }

  async function saveCaseSetup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const budget = Number(apBudget)
    if (!Number.isInteger(budget) || budget < 1 || budget > 100) {
      setCaseError('Action Points budget must be a whole number between 1 and 100.')
      return
    }
    setBusyAction('case')
    setCaseError('')
    try {
      const { error } = await supabase
        .from('levels')
        .update({ case_prompt: casePrompt.trim(), action_points_budget: budget })
        .eq('id', level.id)
      if (error) throw error
      await refresh()
      notify('Level 2 case scenario and Action Points saved')
    } catch (cause) {
      setCaseError(cause instanceof Error ? cause.message : 'Could not save Level 2 case settings.')
    } finally {
      setBusyAction('')
    }
  }

  async function saveEvidence(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setEvError('')
    const title = evTitle.trim()
    const body = evBody.trim()
    const cost = Number(evCost)
    const pts = Number(evPoints)
    if (title.length < 2) {
      setEvError('Enter a clear file name (at least 2 characters).')
      return
    }
    if (!body) {
      setEvError('Enter the file contents/details participants will read when they open it.')
      return
    }
    if (!Number.isInteger(cost) || cost < 1 || cost > 20) {
      setEvError('Action Point cost must be between 1 and 20 AP.')
      return
    }
    if (!Number.isFinite(pts) || pts < -100 || pts > 500) {
      setEvError('Evidence points must be a valid number between -100 and 500.')
      return
    }
    setBusyAction('evidence')
    try {
      if (editingEvidenceId) {
        const { error } = await supabase
          .from('evidence_items')
          .update({
            title,
            body,
            icon: evIcon,
            ap_cost: cost,
            points: pts,
            is_biased: evBiased,
            bias_note: evBiased ? evBiasNote.trim() : '',
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingEvidenceId)
        if (error) throw error
        resetEvidenceForm()
        await refresh()
        notify('Evidence file updated')
      } else {
        const nextPosition = evidenceItems.reduce((max, item) => Math.max(max, item.position), 0) + 1
        const { error } = await supabase.from('evidence_items').insert({
          level_id: level.id,
          position: nextPosition,
          title,
          body,
          icon: evIcon,
          ap_cost: cost,
          points: pts,
          is_biased: evBiased,
          bias_note: evBiased ? evBiasNote.trim() : '',
          is_secret: false,
        })
        if (error) throw error
        resetEvidenceForm()
        await refresh()
        notify('Evidence file added to Level 2')
      }
    } catch (cause) {
      setEvError(cause instanceof Error ? cause.message : 'Could not save evidence file.')
    } finally {
      setBusyAction('')
    }
  }

  async function deleteEvidence(id: string) {
    if (!supabase) return
    setBusyAction(`del-ev:${id}`)
    setEvError('')
    try {
      const { error } = await supabase.from('evidence_items').delete().eq('id', id)
      if (error) throw error
      if (editingEvidenceId === id) resetEvidenceForm()
      setConfirmState(null)
      await refresh()
      notify('Evidence file deleted')
    } catch (cause) {
      setEvError(cause instanceof Error ? cause.message : 'Could not delete evidence file.')
    } finally {
      setBusyAction('')
    }
  }

  function resetRulingForm() {
    setEditingQuestionId('')
    setRulingPrompt('')
    setRulingOptions('')
    setRulingAnswer('')
    setRulingPoints('25')
    setRulingExplanation('')
    setRulingError('')
  }

  function startEditRuling(question: QuestionRow) {
    const labels = (Array.isArray(question.options) ? question.options : [])
      .map((item) => (typeof item === 'string' ? item : (item as { label?: string })?.label || ''))
      .map((item) => item.trim())
      .filter(Boolean)
    const currentAnswer = question.correct_answer == null ? '' : String(question.correct_answer)
    setEditingQuestionId(question.id)
    setRulingPrompt(question.prompt)
    setRulingOptions(labels.join('\n'))
    setRulingAnswer(labels.includes(currentAnswer) ? currentAnswer : labels[0] || '')
    setRulingPoints(String(question.points ?? 25))
    setRulingExplanation(question.explanation || '')
    setRulingError('')
  }

  function changeRulingOptions(value: string) {
    setRulingOptions(value)
    const next = value.split('\n').map((item) => item.trim()).filter(Boolean)
    if (!next.includes(rulingAnswer)) setRulingAnswer(next[0] || '')
  }

  async function saveRulingQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setRulingError('')
    const promptText = rulingPrompt.trim()
    if (!promptText) {
      setRulingError('Enter the ruling question prompt.')
      return
    }
    if (parsedOptions.length < 2) {
      setRulingError('Add at least two ruling options (one per line).')
      return
    }
    if (parsedOptions.length > 6) {
      setRulingError('Use no more than six options per ruling question.')
      return
    }
    if (new Set(parsedOptions.map((item) => item.toLowerCase())).size !== parsedOptions.length) {
      setRulingError('Each ruling option must be unique.')
      return
    }
    if (!rulingAnswer || !parsedOptions.includes(rulingAnswer)) {
      setRulingError('Select the correct ruling answer.')
      return
    }
    const pts = Number(rulingPoints)
    if (!Number.isFinite(pts) || pts < 0 || pts > 500) {
      setRulingError('Points must be between 0 and 500.')
      return
    }
    setBusyAction('ruling')
    try {
      if (editingQuestionId) {
        const { error } = await supabase
          .from('questions')
          .update({
            prompt: promptText,
            options: parsedOptions.map((label) => ({ label })),
            correct_answer: rulingAnswer,
            explanation: rulingExplanation.trim(),
            points: pts,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingQuestionId)
        if (error) throw error
        resetRulingForm()
        await refresh()
        notify('Level 2 ruling question updated')
      } else {
        const nextPosition = questions.reduce((max, item) => Math.max(max, item.position), 0) + 1
        const { error } = await supabase.from('questions').insert({
          level_id: level.id,
          position: nextPosition,
          kind: 'multiple_choice',
          prompt: promptText,
          options: parsedOptions.map((label) => ({ label })),
          correct_answer: rulingAnswer,
          explanation: rulingExplanation.trim(),
          is_tricky: false,
          points: pts,
          time_limit_seconds: level.duration_seconds || 720,
          is_published: false,
        })
        if (error) throw error
        resetRulingForm()
        await refresh()
        notify('Level 2 ruling question saved as draft')
      }
    } catch (cause) {
      setRulingError(cause instanceof Error ? cause.message : 'Could not save ruling question.')
    } finally {
      setBusyAction('')
    }
  }

  async function toggleQuestionPublished(question: QuestionRow) {
    if (!supabase) return
    setBusyAction(`pub:${question.id}`)
    setRulingError('')
    try {
      const { error } = await supabase.from('questions').update({ is_published: !question.is_published }).eq('id', question.id)
      if (error) throw error
      await refresh()
      notify(question.is_published ? 'Ruling question unpublished' : 'Ruling question published')
    } catch (cause) {
      setRulingError(cause instanceof Error ? cause.message : 'Could not update publishing status.')
    } finally {
      setBusyAction('')
    }
  }

  async function deleteQuestion(id: string) {
    if (!supabase) return
    setBusyAction(`del-q:${id}`)
    setRulingError('')
    try {
      const { error } = await supabase.from('questions').delete().eq('id', id)
      if (error) throw error
      if (editingQuestionId === id) resetRulingForm()
      setConfirmState(null)
      await refresh()
      notify('Ruling question deleted')
    } catch (cause) {
      setRulingError(cause instanceof Error ? cause.message : 'Could not delete ruling question.')
    } finally {
      setBusyAction('')
    }
  }

  return (
    <div className="l2-admin-layout">
      <section className="panel l2-case-panel">
        <div className="panel-head">
          <div>
            <div className="section-kicker">STEP 1 · CASE SCENARIO & ACTION POINTS</div>
            <h2>Investigation brief</h2>
          </div>
          <div className="l2-budget-pill">
            <Coins size={14} />
            <span>{parsedBudget} AP budget · {totalEvidenceCost} AP total files · Best evidence: +{maxEvidenceScore} pts</span>
          </div>
        </div>
        <form onSubmit={saveCaseSetup} className="question-form">
          <label className="full-field">
            Corporate case scenario
            <span className="field-hint">Shown above the clickable evidence files during Level 2 investigation.</span>
            <textarea
              rows={3}
              maxLength={2500}
              value={casePrompt}
              onChange={(event) => setCasePrompt(event.target.value)}
              placeholder="e.g. You are investigating a complaint against Alex in the Sales team. You cannot check every file, and some sources are biased. Spend your Action Points wisely to uncover what really happened."
            />
          </label>
          <label>
            Action Points (AP) budget
            <span className="field-hint">Total points a participant can spend opening files (e.g. 8).</span>
            <input
              type="number"
              min="1"
              max="100"
              required
              value={apBudget}
              onChange={(event) => setApBudget(event.target.value)}
            />
          </label>
          <div className="l2-case-summary-box">
            <strong>Scoring preview</strong>
            <span>
              Max achievable Level 2 score: <b>{maxEvidenceScore + totalRulingPoints} pts</b> ({maxEvidenceScore} evidence + {totalRulingPoints} ruling)
            </span>
          </div>
          {caseError && <div className="form-error full-field">{caseError}</div>}
          <div className="full-field">
            <button className={`btn ${caseDirty ? 'primary' : 'secondary'}`} disabled={!!busyAction || !caseDirty}>
              {busyAction === 'case' ? <LoaderCircle size={14} className="loading-spinner" /> : caseDirty ? <Save size={14} /> : <Check size={14} />}
              {busyAction === 'case' ? 'Saving…' : caseDirty ? 'Save case & AP budget' : 'Saved'}
            </button>
          </div>
        </form>
      </section>

      <div className="db-question-layout">
        <section className="panel question-editor">
          <div className="panel-head">
            <div>
              <div className="section-kicker">STEP 2 · CLUES & TRAP FILES</div>
              <h2>{editingEvidenceId ? 'Edit evidence file' : 'Add evidence file'}</h2>
            </div>
            {editingEvidenceId && (
              <button type="button" className="filter-btn" onClick={resetEvidenceForm}>
                <X size={13} /> Cancel edit
              </button>
            )}
          </div>
          <form onSubmit={saveEvidence} className="question-form">
            <label>
              File title
              <input
                required
                maxLength={80}
                value={evTitle}
                onChange={(event) => setEvTitle(event.target.value)}
                placeholder="e.g. Complaint file"
              />
            </label>
            <label>
              File icon
              <select value={evIcon} onChange={(event) => setEvIcon(event.target.value)}>
                {EVIDENCE_ICONS.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Action Point cost
              <span className="field-hint">How many AP it costs to open (1–20).</span>
              <input
                type="number"
                required
                min="1"
                max="20"
                value={evCost}
                onChange={(event) => setEvCost(event.target.value)}
              />
            </label>
            <label>
              Evidence points (+/-)
              <span className="field-hint">Positive for key facts (+10), negative for trap/biased files (-4).</span>
              <input
                type="number"
                required
                min="-100"
                max="500"
                step="1"
                value={evPoints}
                onChange={(event) => setEvPoints(event.target.value)}
              />
            </label>
            <label className="full-field">
              Evidence details (revealed when opened)
              <textarea
                required
                rows={4}
                maxLength={3000}
                value={evBody}
                onChange={(event) => setEvBody(event.target.value)}
                placeholder="Write the exact facts, dates, email quote, or hearsay shown when the participant spends AP to inspect this file."
              />
            </label>
            <label className="check-field full-field">
              <input
                type="checkbox"
                checked={evBiased}
                onChange={(event) => {
                  const checked = event.target.checked
                  setEvBiased(checked)
                  if (checked && Number(evPoints) > 0) setEvPoints('-4')
                }}
              />
              <span>Mark as biased / misleading source (revealed only after ruling)</span>
            </label>
            {evBiased && (
              <label className="full-field">
                Post-ruling bias explanation
                <input
                  maxLength={240}
                  value={evBiasNote}
                  onChange={(event) => setEvBiasNote(event.target.value)}
                  placeholder="e.g. Unverified hearsay; irrelevant to the actual policy violation."
                />
              </label>
            )}
            {evError && <div className="form-error full-field">{evError}</div>}
            <div className="full-field">
              <button className="btn primary" disabled={!!busyAction}>
                {busyAction === 'evidence' ? <LoaderCircle size={15} className="loading-spinner" /> : editingEvidenceId ? <Save size={15} /> : <FilePlus2 size={15} />}
                {busyAction === 'evidence' ? 'Saving…' : editingEvidenceId ? 'Update evidence file' : 'Add evidence file'}
              </button>
            </div>
          </form>
        </section>

        <section className="panel question-list-panel">
          <div className="panel-head">
            <div>
              <div className="section-kicker">LEVEL 2 CASE BOARD</div>
              <h2>Evidence files <span className="muted-count">{evidenceItems.length}</span></h2>
            </div>
          </div>
          {evidenceItems.length === 0 ? (
            <p className="empty-questions">No evidence files yet. Add files like Attendance report, Complaint file, Emails, and Resume.</p>
          ) : (
            <div className="l2-admin-evidence-list">
              {evidenceItems.map((item) => (
                <article className={`l2-admin-evidence-item ${item.is_biased ? 'is-biased' : ''}`} key={item.id}>
                  <div className="l2-admin-evidence-icon">
                    <EvidenceIcon icon={item.icon} size={17} />
                  </div>
                  <div className="l2-admin-evidence-copy">
                    <div className="l2-admin-evidence-top">
                      <strong>{item.title}</strong>
                      <span className="l2-ap-chip">{item.ap_cost} AP</span>
                      <span className={`l2-pts-chip ${item.points < 0 ? 'neg' : item.points > 0 ? 'pos' : ''}`}>
                        {item.points > 0 ? `+${item.points}` : item.points} pts
                      </span>
                      {item.is_biased && (
                        <span className="l2-bias-chip">
                          <AlertTriangle size={11} /> Biased source
                        </span>
                      )}
                    </div>
                    <p>{item.body}</p>
                    {item.is_biased && item.bias_note && <small>Post-ruling note: {item.bias_note}</small>}
                  </div>
                  <div className="l2-admin-evidence-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Edit ${item.title}`}
                      disabled={!!busyAction}
                      onClick={() => startEditEvidence(item)}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn delete-question"
                      aria-label={`Delete ${item.title}`}
                      disabled={!!busyAction}
                      onClick={() => void requestDeleteEvidence(item)}
                    >
                      {busyAction === `del-ev:${item.id}` ? <LoaderCircle size={14} className="loading-spinner" /> : <Trash2 size={14} />}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="db-question-layout">
        <section className="panel question-editor">
          <div className="panel-head">
            <div>
              <div className="section-kicker">STEP 3 · FINAL RULING QUESTIONS</div>
              <h2>{editingQuestionId ? 'Edit ruling question' : 'Add ruling question'}</h2>
            </div>
            {editingQuestionId && (
              <button type="button" className="filter-btn" onClick={resetRulingForm}>
                <X size={13} /> Cancel edit
              </button>
            )}
          </div>
          <form onSubmit={saveRulingQuestion} className="question-form">
            <label className="full-field">
              Ruling question
              <textarea
                required
                rows={3}
                maxLength={2000}
                value={rulingPrompt}
                onChange={(event) => setRulingPrompt(event.target.value)}
                placeholder="e.g. Who is responsible for the main issue, or what HR action do you recommend?"
              />
            </label>
            <label className="full-field">
              Options
              <span className="field-hint">Enter one answer per line (2–6 choices). All ruling questions appear together on the participant ruling screen.</span>
              <textarea
                required
                rows={4}
                value={rulingOptions}
                onChange={(event) => changeRulingOptions(event.target.value)}
                placeholder={'Issue a formal warning to Alex\nInvestigate the manager for retaliation\nClose the case without action\nEscalate to external audit'}
              />
            </label>
            <label>
              Correct answer
              <select required value={rulingAnswer} onChange={(event) => setRulingAnswer(event.target.value)}>
                <option value="" disabled>Select the right option</option>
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
                max="500"
                step="1"
                value={rulingPoints}
                onChange={(event) => setRulingPoints(event.target.value)}
              />
            </label>
            <label className="full-field">
              Post-ruling explanation
              <textarea
                rows={2}
                value={rulingExplanation}
                onChange={(event) => setRulingExplanation(event.target.value)}
                placeholder="Shown to the participant right after they submit their ruling"
              />
            </label>
            {rulingError && <div className="form-error full-field">{rulingError}</div>}
            <div className="full-field">
              <button className="btn primary" disabled={!!busyAction}>
                {busyAction === 'ruling' ? <LoaderCircle size={15} className="loading-spinner" /> : editingQuestionId ? <Save size={15} /> : <Plus size={15} />}
                {busyAction === 'ruling' ? 'Saving…' : editingQuestionId ? 'Update ruling question' : 'Add ruling question'}
              </button>
              {!editingQuestionId && <span className="field-hint save-hint">New questions start as drafts until published.</span>}
            </div>
          </form>
        </section>

        <section className="panel question-list-panel">
          <div className="panel-head">
            <div>
              <div className="section-kicker">YOUR RULING SCREEN</div>
              <h2>Level 2 ruling questions <span className="muted-count">{questions.length}</span></h2>
            </div>
            <span className="l2-ruling-pts-total">
              <FolderSearch size={13} /> {totalRulingPoints} pts total
            </span>
          </div>
          {questions.length === 0 ? (
            <p className="empty-questions">No ruling questions yet. Add at least one question participants answer after investigating the files.</p>
          ) : (
            questions.map((question) => (
              <article className="saved-question" key={question.id}>
                <div>
                  <span className="saved-question-meta">
                    Q{question.position} · {question.points} pts · {question.is_published ? 'Published' : 'Draft'}
                  </span>
                  <strong>{question.prompt}</strong>
                  <small>Correct answer: {question.correct_answer ? String(question.correct_answer) : 'Not set'}</small>
                  {question.explanation && <small>Explanation: {question.explanation}</small>}
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={!!busyAction}
                  aria-label={`Edit ruling question ${question.position}`}
                  onClick={() => startEditRuling(question)}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="publish-question"
                  disabled={!!busyAction}
                  onClick={() => void toggleQuestionPublished(question)}
                >
                  {busyAction === `pub:${question.id}` ? 'Updating…' : question.is_published ? 'Unpublish' : 'Publish'}
                </button>
                <button
                  type="button"
                  className="icon-btn delete-question"
                  disabled={!!busyAction}
                  aria-label="Delete ruling question"
                  onClick={() => void requestDeleteQuestion(question)}
                >
                  {busyAction === `del-q:${question.id}` ? <LoaderCircle size={15} className="loading-spinner" /> : <Trash2 size={15} />}
                </button>
              </article>
            ))
          )}
        </section>
      </div>
      <ConfirmModal
        open={Boolean(confirmState)}
        title={
          confirmState?.kind === 'evidence'
            ? confirmState.usedCount > 0
              ? 'Delete evidence file already opened?'
              : 'Delete this evidence file?'
            : confirmState && confirmState.usedCount > 0
              ? 'Delete ruling question with saved answers?'
              : 'Delete this ruling question?'
        }
        message={
          confirmState?.kind === 'evidence'
            ? 'This evidence file and its clues will be permanently removed from Level 2.'
            : 'This ruling question and its answer key will be permanently removed from Level 2.'
        }
        warningText={
          confirmState && confirmState.usedCount > 0
            ? confirmState.kind === 'evidence'
              ? `Warning: ${confirmState.usedCount} ${
                  confirmState.usedCount === 1 ? 'participant has' : 'participants have'
                } already opened this file. Deleting it will remove their inspection record and change their Level 2 score.`
              : `Warning: ${confirmState.usedCount} ${
                  confirmState.usedCount === 1 ? 'participant has' : 'participants have'
                } already answered this ruling question. Deleting it will permanently erase their saved answers and recalculate their scores and rankings.`
            : undefined
        }
        itemPreview={
          confirmState?.kind === 'evidence'
            ? confirmState.item.title
            : confirmState?.kind === 'question'
              ? confirmState.item.prompt
              : undefined
        }
        confirmLabel={
          confirmState && confirmState.usedCount > 0
            ? 'Delete anyway'
            : confirmState?.kind === 'evidence'
              ? 'Delete file'
              : 'Delete question'
        }
        busy={
          Boolean(confirmState) &&
          (busyAction === `del-ev:${confirmState?.item.id}` || busyAction === `del-q:${confirmState?.item.id}`)
        }
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (!confirmState) return
          if (confirmState.kind === 'evidence') void deleteEvidence(confirmState.item.id)
          else void deleteQuestion(confirmState.item.id)
        }}
      />
    </div>
  )
}
