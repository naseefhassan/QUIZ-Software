import { useEffect, useState } from 'react'
import { Check, Clock3, FolderSearch, LoaderCircle, Pencil, Plus, Save, Trash2, X, Zap, Activity } from 'lucide-react'
import { supabase } from '../../services/supabase'
import type { EvidenceItemRow, LevelRow, ParticipantEvidenceOpenRow, QuestionRow, SubmissionRow } from '../../services/adminData'
import ConfirmModal from '../../components/ConfirmModal'
import Level2CaseManager from './Level2CaseManager'

type Props = {
  eventId: string
  levels: LevelRow[]
  questions: QuestionRow[]
  evidenceItems: EvidenceItemRow[]
  submissions: SubmissionRow[]
  evidenceOpens: ParticipantEvidenceOpenRow[]
  refresh: () => Promise<void>
  notify: (message: string) => void
}

export default function DatabaseQuestionManager({ levels, questions, evidenceItems, submissions, evidenceOpens, refresh, notify }: Props) {
  const [activeTab, setActiveTab] = useState<number>(1)
  const [levelId, setLevelId] = useState('')
  const [kind, setKind] = useState('green_red')
  const [prompt, setPrompt] = useState('')
  const [optionText, setOptionText] = useState('')
  const [answer, setAnswer] = useState('Green')
  const [explanation, setExplanation] = useState('')
  const [questionTime, setQuestionTime] = useState('15')
  const [greenDescription, setGreenDescription] = useState('Professionally acceptable')
  const [redDescription, setRedDescription] = useState('Professionally unacceptable')
  const [editingGreenDescription, setEditingGreenDescription] = useState(false)
  const [editingRedDescription, setEditingRedDescription] = useState(false)
  const [editingSavedDescriptions, setEditingSavedDescriptions] = useState('')
  const [savedGreenDescription, setSavedGreenDescription] = useState('')
  const [savedRedDescription, setSavedRedDescription] = useState('')
  const [levelDrafts, setLevelDrafts] = useState<Record<string, { instructions: string; duration: string }>>({})
  const [editingQuestionTime, setEditingQuestionTime] = useState('')
  const [editedQuestionTime, setEditedQuestionTime] = useState('')
  const [loadingAction, setLoadingAction] = useState('')
  const [error, setError] = useState('')
  const [listError, setListError] = useState('')
  const [levelError, setLevelError] = useState('')
  const [editingQuestionId, setEditingQuestionId] = useState('')
  const [pendingDelete, setPendingDelete] = useState<{ question: QuestionRow; usedCount: number } | null>(null)

  async function requestDeleteQuestion(question: QuestionRow) {
    const localCount = submissions.filter((item) => item.question_id === question.id).length
    setPendingDelete({ question, usedCount: localCount })
    if (!supabase) return
    const { count } = await supabase
      .from('answer_submissions')
      .select('id', { count: 'exact', head: true })
      .eq('question_id', question.id)
    if (typeof count === 'number' && count > localCount) {
      setPendingDelete((current) =>
        current && current.question.id === question.id ? { ...current, usedCount: count } : current,
      )
    }
  }

  const level1 = levels.find((item) => item.level_number === 1)
  const level2 = levels.find((item) => item.level_number === 2)
  const level3 = levels.find((item) => item.level_number === 3)
  const nonCaseLevels = levels.filter((item) => item.level_number !== 2)

  function resetQuestionForm(targetTab = activeTab) {
    setEditingQuestionId('')
    setPrompt('')
    setExplanation('')
    setError('')
    setEditingGreenDescription(false)
    setEditingRedDescription(false)
    setGreenDescription('Professionally acceptable')
    setRedDescription('Professionally unacceptable')
    if (targetTab === 1) {
      setKind('green_red')
      setOptionText('')
      setAnswer('Green')
      setQuestionTime('15')
    } else if (targetTab === 3) {
      setKind('multiple_choice')
      setOptionText('')
      setAnswer('')
      setQuestionTime('120')
    }
  }

  function startEditQuestion(question: QuestionRow) {
    setEditingQuestionId(question.id)
    setLevelId(question.level_id)
    setKind(question.kind)
    setPrompt(question.prompt)
    setExplanation(question.explanation || '')
    setQuestionTime(String(question.time_limit_seconds || (activeTab === 1 ? 15 : 120)))
    setEditingGreenDescription(false)
    setEditingRedDescription(false)
    setError('')
    if (question.kind === 'green_red') {
      setGreenDescription(optionDescription(question, 'Green'))
      setRedDescription(optionDescription(question, 'Red'))
      setOptionText('')
      setAnswer(String(question.correct_answer || '').toLowerCase().startsWith('red') ? 'Red' : 'Green')
    } else {
      const labels = (Array.isArray(question.options) ? question.options : [])
        .map((item) => (typeof item === 'string' ? item : (item as { label?: string })?.label || ''))
        .map((item) => item.trim())
        .filter(Boolean)
      setOptionText(labels.join('\n'))
      const currentAnswer = question.correct_answer == null ? '' : String(question.correct_answer)
      setAnswer(labels.includes(currentAnswer) ? currentAnswer : labels[0] || '')
    }
  }

  useEffect(() => {
    setEditingQuestionId('')
    setPrompt('')
    setExplanation('')
    setError('')
    if (activeTab === 1 && level1) {
      setLevelId(level1.id)
      setKind('green_red')
      setOptionText('')
      setAnswer('Green')
      setQuestionTime('15')
    } else if (activeTab === 3 && level3) {
      setLevelId(level3.id)
      setKind('multiple_choice')
      setOptionText('')
      setAnswer('')
      setQuestionTime('120')
    } else if (levels.length && !levelId) {
      setLevelId(levels[0].id)
    }
  }, [activeTab, level1?.id, level3?.id])

  function secondsToMinutesInput(seconds: number | null) {
    if (seconds == null) return ''
    return String(Number((seconds / 60).toFixed(2)))
  }

  useEffect(
    () =>
      setLevelDrafts(
        Object.fromEntries(
          levels.map((level) => [
            level.id,
            {
              instructions: level.instructions || '',
              duration: secondsToMinutesInput(level.duration_seconds),
            },
          ]),
        ),
      ),
    [levels],
  )

  const choiceOptions =
    kind === 'green_red'
      ? ['Green', 'Red']
      : optionText
          .split('\n')
          .map((value) => value.trim())
          .filter(Boolean)

  function changeKind(value: string) {
    setKind(value)
    if (value === 'green_red') {
      setOptionText('')
      setAnswer('Green')
      setQuestionTime(levels.find((level) => level.id === levelId)?.level_number === 1 ? '15' : '30')
    } else {
      setOptionText('')
      setAnswer('')
      setQuestionTime(levels.find((level) => level.id === levelId)?.level_number === 1 ? '15' : '90')
    }
  }

  function changeOptions(value: string) {
    setOptionText(value)
    const next = value
      .split('\n')
      .map((option) => option.trim())
      .filter(Boolean)
    if (!next.includes(answer)) setAnswer(next[0] || '')
  }

  async function saveQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !levelId) return
    setError('')
    const options = choiceOptions.map((label) => ({ label }))
    if (options.length < 2) {
      setError('Add at least two answer options.')
      return
    }
    if (options.length > 6) {
      setError('Use no more than six answer options.')
      return
    }
    if (new Set(options.map((option) => option.label.toLowerCase())).size !== options.length) {
      setError('Each answer option must be unique.')
      return
    }
    if (!answer || !options.some((option) => option.label === answer)) {
      setError('Choose the correct answer from the options.')
      return
    }
    const timeSeconds = Number(questionTime)
    if (!Number.isInteger(timeSeconds) || timeSeconds < 1 || timeSeconds > 7200) {
      setError('Question time must be between 1 second and 2 hours.')
      return
    }
    const savedOptions =
      kind === 'green_red'
        ? [
            { label: 'Green', description: greenDescription.trim() },
            { label: 'Red', description: redDescription.trim() },
          ]
        : options
    setLoadingAction('create')
    try {
      if (editingQuestionId) {
        const { error: updateError } = await supabase
          .from('questions')
          .update({
            kind,
            prompt: prompt.trim(),
            options: savedOptions,
            time_limit_seconds: timeSeconds,
            correct_answer: answer,
            explanation: explanation.trim(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingQuestionId)
        if (updateError) throw updateError
        resetQuestionForm()
        await refresh()
        notify('Question updated')
      } else {
        const nextPosition =
          questions.filter((question) => question.level_id === levelId).reduce((max, question) => Math.max(max, question.position), 0) + 1
        const { error: insertError } = await supabase.from('questions').insert({
          level_id: levelId,
          position: nextPosition,
          kind,
          prompt: prompt.trim(),
          options: savedOptions,
          time_limit_seconds: timeSeconds,
          correct_answer: answer,
          explanation: explanation.trim(),
          is_tricky: false,
          points: 1,
          is_published: false,
        })
        if (insertError) throw insertError
        setPrompt('')
        setExplanation('')
        await refresh()
        notify('Question saved to the database as a draft')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the question.')
    } finally {
      setLoadingAction('')
    }
  }

  async function togglePublished(question: QuestionRow) {
    if (!supabase) return
    setLoadingAction(`publish:${question.id}`)
    setListError('')
    try {
      const { error: updateError } = await supabase.from('questions').update({ is_published: !question.is_published }).eq('id', question.id)
      if (updateError) throw updateError
      await refresh()
      notify(question.is_published ? 'Question unpublished' : 'Question published')
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : 'Could not update publishing status.')
    } finally {
      setLoadingAction('')
    }
  }

  async function removeQuestion(id: string) {
    if (!supabase) return
    setLoadingAction(`delete:${id}`)
    setListError('')
    try {
      const { error: deleteError } = await supabase.from('questions').delete().eq('id', id)
      if (deleteError) throw deleteError
      if (editingQuestionId === id) resetQuestionForm()
      setPendingDelete(null)
      await refresh()
      notify('Question deleted')
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : 'Could not delete the question.')
    } finally {
      setLoadingAction('')
    }
  }

  async function publishAllQuestions() {
    if (!supabase) return
    setListError('')
    const emptyLevels = levels.filter((level) => !questions.some((question) => question.level_id === level.id))
    if (emptyLevels.length) {
      setListError(
        `Add at least one question to every level before publishing all. Missing: ${emptyLevels
          .map((level) => `Level ${level.level_number}`)
          .join(', ')}.`,
      )
      return
    }
    if (level2 && !evidenceItems.some((item) => item.level_id === level2.id)) {
      setListError('Add at least one evidence file to Level 2 before publishing all levels.')
      return
    }
    const invalidQuestion = questions.find((question) => {
      const options = Array.isArray(question.options) ? (question.options as { label?: string }[]) : []
      const qAnswer = question.correct_answer == null ? '' : String(question.correct_answer)
      const matches = options.some(
        (option) =>
          option.label === qAnswer ||
          (question.kind === 'green_red' &&
            typeof option.label === 'string' &&
            option.label.toLowerCase().startsWith(qAnswer.toLowerCase())),
      )
      return options.length < 2 || !qAnswer || !matches
    })
    if (invalidQuestion) {
      setListError(
        `Level ${levels.find((level) => level.id === invalidQuestion.level_id)?.level_number}, Q${invalidQuestion.position} needs at least two options and a matching correct answer.`,
      )
      return
    }
    setLoadingAction('bulk')
    const ids = questions.map((question) => question.id)
    try {
      const { error: publishError } = await supabase.from('questions').update({ is_published: true }).in('id', ids)
      if (publishError) throw publishError
      await refresh()
      notify(`Published all ${ids.length} questions across all levels`)
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : 'Could not publish all questions.')
    } finally {
      setLoadingAction('')
    }
  }

  async function saveLevel(levelIdToSave: string) {
    if (!supabase) return
    const draft = levelDrafts[levelIdToSave]
    const rawMinutes = draft.duration.trim()
    const minutes = rawMinutes ? Number(rawMinutes) : null
    const duration = minutes === null ? null : Math.round(minutes * 60)
    if (duration !== null && (minutes === null || !Number.isFinite(minutes) || duration < 1 || duration > 14400)) {
      setLevelError('Level time must be up to 240 minutes (4 hours), or left blank.')
      return
    }
    setLoadingAction(`level:${levelIdToSave}`)
    setLevelError('')
    try {
      const { error: saveError } = await supabase
        .from('levels')
        .update({ instructions: draft.instructions.trim(), duration_seconds: duration })
        .eq('id', levelIdToSave)
      if (saveError) throw saveError
      await refresh()
      notify('Level description and time saved')
    } catch (cause) {
      setLevelError(cause instanceof Error ? cause.message : 'Could not save level settings.')
    } finally {
      setLoadingAction('')
    }
  }

  async function saveQuestionTime(questionId: string) {
    if (!supabase) return
    const seconds = Number(editedQuestionTime)
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 7200) {
      setListError('Question time must be between 1 second and 2 hours.')
      return
    }
    setLoadingAction(`time:${questionId}`)
    setListError('')
    try {
      const { error: updateError } = await supabase.from('questions').update({ time_limit_seconds: seconds }).eq('id', questionId)
      if (updateError) throw updateError
      setEditingQuestionTime('')
      await refresh()
      notify('Question time updated')
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : 'Could not update question time.')
    } finally {
      setLoadingAction('')
    }
  }

  function optionDescription(question: QuestionRow, label: 'Green' | 'Red') {
    const option = (Array.isArray(question.options) ? question.options : []).find(
      (item) => typeof item === 'object' && item !== null && (item as { label?: string }).label === label,
    ) as { description?: string } | undefined
    return option?.description || (label === 'Green' ? 'Professionally acceptable' : 'Professionally unacceptable')
  }

  function levelHasChanges(level: LevelRow) {
    const draft = levelDrafts[level.id]
    if (!draft) return false
    const savedDuration = secondsToMinutesInput(level.duration_seconds)
    return draft.instructions !== (level.instructions || '') || draft.duration !== savedDuration
  }

  async function saveSavedDescriptions(question: QuestionRow) {
    if (!supabase) return
    const options = [
      { label: 'Green', description: savedGreenDescription.trim() },
      { label: 'Red', description: savedRedDescription.trim() },
    ]
    setLoadingAction(`description:${question.id}`)
    setListError('')
    try {
      const { error: updateError } = await supabase.from('questions').update({ options }).eq('id', question.id)
      if (updateError) throw updateError
      setEditingSavedDescriptions('')
      await refresh()
      notify('Green / Red descriptions updated')
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : 'Could not update the option descriptions.')
    } finally {
      setLoadingAction('')
    }
  }

  const level2Evidence = level2 ? evidenceItems.filter((item) => item.level_id === level2.id) : []
  const level2Questions = level2 ? questions.filter((question) => question.level_id === level2.id) : []
  const visibleStandardLevels = nonCaseLevels.filter((level) => level.level_number === activeTab)

  return (
    <div className="library-stack">
      <section className="panel level-setup-panel">
        <div className="panel-head">
          <div>
            <div className="section-kicker">LEVEL OPENING MESSAGE & TIME</div>
            <h2>Level setup</h2>
          </div>
          <button className="btn primary" disabled={!!loadingAction} onClick={() => void publishAllQuestions()}>
            {loadingAction === 'bulk' ? <LoaderCircle size={14} className="loading-spinner" /> : <Check size={14} />}
            {loadingAction === 'bulk' ? 'Publishing…' : 'Publish all questions'}
          </button>
        </div>
        {levelError && <div className="form-error level-action-error">{levelError}</div>}
        {listError && (
          <div className="form-error list-action-error" role="alert">
            {listError}
          </div>
        )}
        <div className="level-setup-grid">
          {levels.map((level) => {
            const draft = levelDrafts[level.id] || { instructions: '', duration: '' }
            const levelSaving = loadingAction === `level:${level.id}`
            const dirty = levelHasChanges(level)
            return (
              <form
                className="level-setup-card"
                key={level.id}
                onSubmit={(event) => {
                  event.preventDefault()
                  if (dirty) void saveLevel(level.id)
                }}
              >
                <h3>
                  Level {level.level_number} · {level.title}
                </h3>
                <label>
                  Opening message
                  <textarea
                    rows={3}
                    maxLength={1500}
                    value={draft.instructions}
                    onChange={(event) =>
                      setLevelDrafts((current) => ({ ...current, [level.id]: { ...draft, instructions: event.target.value } }))
                    }
                    placeholder="Explain the challenge and what participants need to do"
                  />
                </label>
                <label>
                  Level time limit (minutes) <span className="field-hint">Total time for this level, in minutes. Leave blank for no limit.</span>
                  <input
                    type="number"
                    min="0.1"
                    max="240"
                    step="any"
                    value={draft.duration}
                    onChange={(event) =>
                      setLevelDrafts((current) => ({ ...current, [level.id]: { ...draft, duration: event.target.value } }))
                    }
                    placeholder="No limit"
                  />
                </label>
                <button className={`btn ${dirty ? 'primary' : 'secondary'} level-save-button`} disabled={!!loadingAction || (!dirty && !levelSaving)}>
                  {levelSaving ? <LoaderCircle size={14} className="loading-spinner" /> : dirty ? <Save size={14} /> : <Check size={14} />}
                  {levelSaving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
                </button>
              </form>
            )
          })}
        </div>
      </section>

      <nav className="library-level-tabs" aria-label="Select level editor">
        <button type="button" className={`library-tab ${activeTab === 1 ? 'active' : ''}`} onClick={() => setActiveTab(1)}>
          <Zap size={15} />
          <span>Level 1 · Instinct Test</span>
          <b>{level1 ? questions.filter((q) => q.level_id === level1.id).length : 0}</b>
        </button>
        <button type="button" className={`library-tab ${activeTab === 2 ? 'active' : ''}`} onClick={() => setActiveTab(2)}>
          <FolderSearch size={15} />
          <span>Level 2 · Case Investigation</span>
          <b>
            {level2Evidence.length} files · {level2Questions.length} ruling
          </b>
        </button>
        <button type="button" className={`library-tab ${activeTab === 3 ? 'active' : ''}`} onClick={() => setActiveTab(3)}>
          <Activity size={15} />
          <span>Level 3 · Emergency Room</span>
          <b>{level3 ? questions.filter((q) => q.level_id === level3.id).length : 0}</b>
        </button>
      </nav>

      {activeTab === 2 && level2 ? (
        <Level2CaseManager
          level={level2}
          evidenceItems={level2Evidence}
          questions={level2Questions}
          submissions={submissions}
          evidenceOpens={evidenceOpens}
          refresh={refresh}
          notify={notify}
        />
      ) : (
        <div className="db-question-layout">
          <section className="panel question-editor">
            <div className="panel-head">
              <div>
                <div className="section-kicker">QUESTION EDITOR · SAVES TO SUPABASE</div>
                <h2>{editingQuestionId ? `Edit Level ${activeTab} question` : `Add a Level ${activeTab} question`}</h2>
              </div>
              {editingQuestionId && (
                <button type="button" className="filter-btn" onClick={() => resetQuestionForm()}>
                  <X size={13} /> Cancel edit
                </button>
              )}
            </div>
            <form onSubmit={saveQuestion} className="question-form">
              <label className="full-field">
                Question type
                <select value={kind} onChange={(event) => changeKind(event.target.value)}>
                  <option value="green_red">Green / Red decision</option>
                  <option value="multiple_choice">Multiple choice</option>
                </select>
              </label>
              <label className="full-field">
                Situation or prompt
                <textarea
                  required
                  maxLength={4000}
                  rows={4}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder="Write the situation participants will see"
                />
              </label>
              {kind === 'green_red' ? (
                <div className="full-field">
                  <span className="field-label">
                    Options <span className="field-hint">Participants see these descriptions as their answer choices.</span>
                  </span>
                  <div className="fixed-options">
                    <div className="fixed-option green">
                      <i className="option-swatch" aria-hidden="true" />
                      {editingGreenDescription ? (
                        <input
                          aria-label="Professional option description"
                          value={greenDescription}
                          onChange={(event) => setGreenDescription(event.target.value)}
                        />
                      ) : (
                        <span>{greenDescription}</span>
                      )}
                      <button
                        type="button"
                        className="icon-btn description-edit"
                        aria-label="Edit professional option"
                        onClick={() => setEditingGreenDescription((value) => !value)}
                      >
                        {editingGreenDescription ? <Check size={14} /> : <Pencil size={14} />}
                      </button>
                    </div>
                    <div className="fixed-option red">
                      <i className="option-swatch" aria-hidden="true" />
                      {editingRedDescription ? (
                        <input
                          aria-label="Unprofessional option description"
                          value={redDescription}
                          onChange={(event) => setRedDescription(event.target.value)}
                        />
                      ) : (
                        <span>{redDescription}</span>
                      )}
                      <button
                        type="button"
                        className="icon-btn description-edit"
                        aria-label="Edit unprofessional option"
                        onClick={() => setEditingRedDescription((value) => !value)}
                      >
                        {editingRedDescription ? <Check size={14} /> : <Pencil size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <label className="full-field">
                  Options <span className="field-hint">Enter one answer per line; use 2–6 clear choices.</span>
                  <textarea
                    required
                    rows={4}
                    value={optionText}
                    onChange={(event) => changeOptions(event.target.value)}
                    placeholder={'Investigate the concern first\nTake immediate corrective action\nGather more evidence'}
                  />
                </label>
              )}
              <label className="full-field">
                Correct answer
                <select required value={answer} onChange={(event) => setAnswer(event.target.value)}>
                  <option value="" disabled>
                    Select the right option
                  </option>
                  {choiceOptions.map((option, index) => (
                    <option key={`${option}-${index}`} value={option}>
                      {kind === 'green_red' ? (option === 'Green' ? greenDescription : redDescription) : option}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Question time limit
                <input
                  type="number"
                  required
                  min="1"
                  max="7200"
                  value={questionTime}
                  onChange={(event) => setQuestionTime(event.target.value)}
                />
                <span className="field-hint">In seconds (1–7200).</span>
              </label>
              <label className="full-field">
                Explanation
                <textarea
                  rows={2}
                  value={explanation}
                  onChange={(event) => setExplanation(event.target.value)}
                  placeholder="Shown after the answer reveal"
                />
              </label>
              {error && <div className="form-error full-field">{error}</div>}
              <div className="full-field">
                <button className="btn primary" disabled={!!loadingAction || !levelId}>
                  {loadingAction === 'create' ? <LoaderCircle size={15} className="loading-spinner" /> : editingQuestionId ? <Save size={15} /> : <Plus size={15} />}
                  {loadingAction === 'create' ? 'Saving…' : editingQuestionId ? 'Update question' : 'Save question'}
                </button>
                {!editingQuestionId && <span className="field-hint save-hint">New questions are drafts until an admin publishes them.</span>}
              </div>
            </form>
          </section>

          <section className="panel question-list-panel">
            <div className="panel-head">
              <div>
                <div className="section-kicker">DATABASE CONTENT</div>
                <h2>
                  Saved Level {activeTab} questions{' '}
                  <span className="muted-count">
                    {questions.filter((q) => visibleStandardLevels.some((lvl) => lvl.id === q.level_id)).length}
                  </span>
                </h2>
              </div>
            </div>
            {visibleStandardLevels.map((level) => (
              <div className="saved-level" key={level.id}>
                <h3>
                  Level {level.level_number} <span>· {level.title}</span>
                </h3>
                {questions.filter((question) => question.level_id === level.id).length ? (
                  questions
                    .filter((question) => question.level_id === level.id)
                    .map((question) => (
                      <article className="saved-question" key={question.id}>
                        <div>
                          <span className="saved-question-meta">
                            Q{question.position} · {question.kind.replace('_', ' ')} · {question.is_published ? 'Published' : 'Draft'}
                          </span>
                          <strong>{question.prompt}</strong>
                          <small>
                            Answer key:{' '}
                            {question.correct_answer
                              ? question.kind === 'green_red'
                                ? optionDescription(question, String(question.correct_answer).toLowerCase().startsWith('red') ? 'Red' : 'Green')
                                : String(question.correct_answer)
                              : 'Choose an answer key'}
                          </small>
                          {question.explanation && <small>Explanation: {question.explanation}</small>}
                          {editingQuestionTime === question.id ? (
                            <div className="inline-time-edit">
                              <Clock3 size={13} />
                              <input
                                aria-label={`Question ${question.position} time limit in seconds`}
                                type="number"
                                min="1"
                                max="7200"
                                value={editedQuestionTime}
                                onChange={(event) => setEditedQuestionTime(event.target.value)}
                              />
                              <button
                                className="icon-btn"
                                disabled={!!loadingAction}
                                aria-label="Save question time"
                                onClick={() => void saveQuestionTime(question.id)}
                              >
                                {loadingAction === `time:${question.id}` ? <LoaderCircle size={14} className="loading-spinner" /> : <Check size={14} />}
                              </button>
                              <button
                                className="icon-btn"
                                disabled={!!loadingAction}
                                aria-label="Cancel editing time"
                                onClick={() => setEditingQuestionTime('')}
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <small className="question-time-value">
                              Time limit: {question.time_limit_seconds}s{' '}
                              <button
                                className="icon-btn"
                                disabled={!!loadingAction}
                                aria-label={`Edit time for question ${question.position}`}
                                onClick={() => {
                                  setEditingQuestionTime(question.id)
                                  setEditedQuestionTime(String(question.time_limit_seconds || 30))
                                }}
                              >
                                <Pencil size={12} />
                              </button>
                            </small>
                          )}
                          {question.kind === 'green_red' &&
                            (editingSavedDescriptions === question.id ? (
                              <div className="saved-description-edit">
                                <label>
                                  Professional option
                                  <input value={savedGreenDescription} onChange={(event) => setSavedGreenDescription(event.target.value)} />
                                </label>
                                <label>
                                  Unprofessional option
                                  <input value={savedRedDescription} onChange={(event) => setSavedRedDescription(event.target.value)} />
                                </label>
                                <button
                                  className="icon-btn"
                                  disabled={!!loadingAction}
                                  aria-label="Save option descriptions"
                                  onClick={() => void saveSavedDescriptions(question)}
                                >
                                  {loadingAction === `description:${question.id}` ? <LoaderCircle size={14} className="loading-spinner" /> : <Check size={14} />}
                                </button>
                                <button
                                  className="icon-btn"
                                  disabled={!!loadingAction}
                                  aria-label="Cancel description editing"
                                  onClick={() => setEditingSavedDescriptions('')}
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            ) : (
                              <small className="saved-descriptions">
                                <span className="option-chip green-option-chip">{optionDescription(question, 'Green')}</span>
                                <span className="option-chip red-option-chip">{optionDescription(question, 'Red')}</span>{' '}
                                <button
                                  className="icon-btn"
                                  disabled={!!loadingAction}
                                  aria-label="Edit option descriptions"
                                  onClick={() => {
                                    setSavedGreenDescription(optionDescription(question, 'Green'))
                                    setSavedRedDescription(optionDescription(question, 'Red'))
                                    setEditingSavedDescriptions(question.id)
                                  }}
                                >
                                  <Pencil size={12} />
                                </button>
                              </small>
                            ))}
                        </div>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={!!loadingAction}
                          aria-label={`Edit question ${question.position}`}
                          onClick={() => startEditQuestion(question)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button className="publish-question" disabled={!!loadingAction} onClick={() => void togglePublished(question)}>
                          {loadingAction === `publish:${question.id}` ? 'Updating…' : question.is_published ? 'Unpublish' : 'Publish'}
                        </button>
                        <button
                          className="icon-btn delete-question"
                          disabled={!!loadingAction}
                          aria-label="Delete question"
                          onClick={() => void requestDeleteQuestion(question)}
                        >
                          {loadingAction === `delete:${question.id}` ? <LoaderCircle size={15} className="loading-spinner" /> : <Trash2 size={15} />}
                        </button>
                      </article>
                    ))
                ) : (
                  <p className="empty-questions">No questions saved for this level yet. Add at least one before publishing.</p>
                )}
              </div>
            ))}
            <div className="page-footnote">
              <Check size={14} /> Answer keys are protected by admin login and database row-level security.
            </div>
          </section>
        </div>
      )}
      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={pendingDelete && pendingDelete.usedCount > 0 ? 'Delete question with saved answers?' : 'Delete this question?'}
        message="This will remove the question and its saved answer key permanently."
        warningText={
          pendingDelete && pendingDelete.usedCount > 0
            ? `Warning: ${pendingDelete.usedCount} ${
                pendingDelete.usedCount === 1 ? 'participant has' : 'participants have'
              } already answered this question. Deleting it will permanently erase their saved answers and recalculate their scores and rankings.`
            : undefined
        }
        itemPreview={pendingDelete ? `Q${pendingDelete.question.position}: ${pendingDelete.question.prompt}` : undefined}
        confirmLabel={pendingDelete && pendingDelete.usedCount > 0 ? 'Delete anyway' : 'Delete question'}
        busy={Boolean(pendingDelete && loadingAction === `delete:${pendingDelete.question.id}`)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void removeQuestion(pendingDelete.question.id)
        }}
      />
    </div>
  )
}
