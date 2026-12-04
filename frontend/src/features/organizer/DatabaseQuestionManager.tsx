import { useEffect, useState } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import { supabase } from '../../services/supabase'
import type { LevelRow, QuestionRow } from '../../services/adminData'

type Props = { eventId: string; levels: LevelRow[]; questions: QuestionRow[]; refresh: () => Promise<void>; notify: (message: string) => void }

export default function DatabaseQuestionManager({ eventId, levels, questions, refresh, notify }: Props) {
  const [levelId, setLevelId] = useState('')
  const [kind, setKind] = useState('green_red')
  const [prompt, setPrompt] = useState('')
  const [optionText, setOptionText] = useState('Green – professionally acceptable\nRed – professionally unacceptable')
  const [answer, setAnswer] = useState('Green')
  const [explanation, setExplanation] = useState('')
  const [tricky, setTricky] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { if (levels.length && !levelId) setLevelId(levels[0].id) }, [levels, levelId])

  async function addQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !levelId) return
    setSaving(true); setError('')
    const nextPosition = questions.filter((question) => question.level_id === levelId).reduce((max, question) => Math.max(max, question.position), 0) + 1
    const options = optionText.split('\n').map((value) => value.trim()).filter(Boolean).map((label) => ({ label }))
    const { error: insertError } = await supabase.from('questions').insert({
      level_id: levelId, position: nextPosition, kind, prompt: prompt.trim(), options,
      correct_answer: answer.trim() ? answer.trim() : null, explanation: explanation.trim(), is_tricky: tricky,
      points: 1, is_published: false,
    })
    setSaving(false)
    if (insertError) { setError(insertError.message); return }
    setPrompt(''); setExplanation(''); setTricky(false)
    await refresh(); notify('Question saved to the database as a draft')
  }

  async function togglePublished(question: QuestionRow) {
    if (!supabase) return
    const { error: updateError } = await supabase.from('questions').update({ is_published: !question.is_published }).eq('id', question.id)
    if (updateError) { setError(updateError.message); return }
    await refresh(); notify(question.is_published ? 'Question unpublished' : 'Question published')
  }  async function removeQuestion(id: string) {
    if (!supabase || !window.confirm('Delete this question and its saved answer key?')) return
    const { error: deleteError } = await supabase.from('questions').delete().eq('id', id)
    if (deleteError) { setError(deleteError.message); return }
    await refresh(); notify('Question deleted')
  }

  return <div className="db-question-layout">
    <section className="panel question-editor">
      <div className="section-kicker">QUESTION EDITOR · SAVES TO SUPABASE</div><h2>Add a question</h2>
      <form onSubmit={addQuestion} className="question-form">
        <label>Level<select value={levelId} onChange={(event) => setLevelId(event.target.value)}>{levels.map((level) => <option key={level.id} value={level.id}>Level {level.level_number} · {level.title}</option>)}</select></label>
        <label>Question type<select value={kind} onChange={(event) => setKind(event.target.value)}><option value="green_red">Green / Red decision</option><option value="multiple_choice">Multiple choice</option><option value="short_text">Short written response</option><option value="action_plan">Action plan</option></select></label>
        <label className="full-field">Situation or prompt<textarea required maxLength={4000} rows={4} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Write the situation participants will see" /></label>
        <label className="full-field">Options <span className="field-hint">One option per line. Leave blank for written-response questions.</span><textarea rows={3} value={optionText} onChange={(event) => setOptionText(event.target.value)} placeholder={'Green\nRed'} /></label>
        <label className="full-field">Correct answer / expected response<input value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Leave blank when organizers score it manually" /></label>
        <label className="full-field">Explanation<textarea rows={2} value={explanation} onChange={(event) => setExplanation(event.target.value)} placeholder="Shown after the answer reveal" /></label>
        <label className="check-field"><input type="checkbox" checked={tricky} onChange={(event) => setTricky(event.target.checked)} /> Context-dependent / tricky question</label>
        {error && <div className="form-error full-field">{error}</div>}
        <div className="full-field"><button className="btn primary" disabled={saving || !levelId}><Plus size={15} /> {saving ? 'Saving…' : 'Save question'}</button><span className="field-hint save-hint">New questions are drafts until an admin publishes them.</span></div>
      </form>
    </section>
    <section className="panel question-list-panel"><div className="panel-head"><div><div className="section-kicker">DATABASE CONTENT</div><h2>Saved questions <span className="muted-count">{questions.length}</span></h2></div></div>
      {levels.map((level) => <div className="saved-level" key={level.id}><h3>Level {level.level_number} <span>· {level.title}</span></h3>{questions.filter((question) => question.level_id === level.id).length ? questions.filter((question) => question.level_id === level.id).map((question) => <article className="saved-question" key={question.id}><div><span className="saved-question-meta">Q{question.position} · {question.kind.replace('_',' ')} · {question.is_published ? 'Published' : 'Draft'}{question.is_tricky ? ' · Tricky' : ''}</span><strong>{question.prompt}</strong><small>Answer key: {question.correct_answer ? String(question.correct_answer) : 'Organizer scored'}</small></div><button className="publish-question" onClick={() => togglePublished(question)}>{question.is_published ? 'Unpublish' : 'Publish'}</button><button className="icon-btn delete-question" aria-label="Delete question" onClick={() => removeQuestion(question.id)}><Trash2 size={15} /></button></article>) : <p className="empty-questions">No questions saved for this level yet.</p>}</div>)}
      <div className="page-footnote"><Check size={14} /> Answer keys are protected by admin login and database row-level security.</div>
    </section>
  </div>
}

