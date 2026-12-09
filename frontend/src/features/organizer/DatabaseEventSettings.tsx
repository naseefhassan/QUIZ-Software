import { useEffect, useState } from 'react'
import { Check, Globe, LoaderCircle, Save } from 'lucide-react'
import { supabase } from '../../services/supabase'
import ConfirmModal from '../../components/ConfirmModal'

type EventInfo = { id: string; title: string; join_code: string; status: string; participant_limit: number }
type Props = { event: EventInfo; refresh: () => Promise<void>; notify: (message: string) => void }

export default function DatabaseEventSettings({ event, refresh, notify }: Props) {
  const [title, setTitle] = useState(event.title)
  const [joinCode, setJoinCode] = useState(event.join_code)
  const [limit, setLimit] = useState(String(event.participant_limit))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [action, setAction] = useState<'save' | 'publish' | 'unpublish' | ''>('')
  const [confirmUnpublish, setConfirmUnpublish] = useState(false)

  useEffect(() => {
    setTitle(event.title)
    setJoinCode(event.join_code)
    setLimit(String(event.participant_limit))
  }, [event])

  const dirty =
    title !== event.title ||
    joinCode !== event.join_code ||
    limit !== String(event.participant_limit)

  async function save(publish?: boolean) {
    if (!supabase) return
    const nextTitle = title.trim()
    const nextCode = joinCode.trim().toUpperCase()
    const nextLimit = Number(limit)
    if (nextTitle.length < 2 || nextTitle.length > 120) {
      setError('Event name must be between 2 and 120 characters.')
      return
    }
    if (nextCode.length < 4 || nextCode.length > 16) {
      setError('Participant join code must be between 4 and 16 characters.')
      return
    }
    if (!Number.isInteger(nextLimit) || nextLimit < 1 || nextLimit > 10000) {
      setError('Participant limit must be between 1 and 10,000.')
      return
    }
    setBusy(true)
    setError('')
    setAction(publish === undefined ? 'save' : publish ? 'publish' : 'unpublish')
    try {
      if (publish) {
        const { data: eventLevels, error: levelError } = await supabase
          .from('levels')
          .select('id,level_number')
          .eq('event_id', event.id)
        if (levelError) throw levelError
        const levelIds = (eventLevels ?? []).map((level) => level.id)
        const { data: publishedQuestions, error: questionError } = levelIds.length
          ? await supabase.from('questions').select('level_id').in('level_id', levelIds).eq('is_published', true)
          : { data: [], error: null }
        if (questionError) throw questionError
        const readyLevels = new Set((publishedQuestions ?? []).map((question) => question.level_id))
        const missing = (eventLevels ?? []).filter((level) => !readyLevels.has(level.id))
        if (missing.length) {
          throw new Error(
            `Publish at least one question in each level before opening the event. Missing: ${missing
              .map((level) => `Level ${level.level_number}`)
              .join(', ')}.`,
          )
        }
      }
      const update: Record<string, unknown> = {
        title: nextTitle,
        join_code: nextCode,
        participant_limit: nextLimit,
      }
      if (publish !== undefined) update.status = publish ? 'published' : 'draft'
      const { error: updateError } = await supabase.from('events').update(update).eq('id', event.id)
      if (updateError) throw updateError
      await refresh()
      notify(
        publish === undefined
          ? 'Event settings saved'
          : publish
            ? 'Event published; participants can now join'
            : 'Event unpublished',
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save event settings.')
    } finally {
      setBusy(false)
      setAction('')
    }
  }

  return (
    <section className="panel settings-panel">
      <div className="panel-head">
        <div>
          <div className="section-kicker">SUPABASE EVENT SETTINGS</div>
          <h2>Event details</h2>
        </div>
        <span className={`state-badge ${event.status === 'published' ? 'live' : 'ready'}`}>
          <i /> {event.status}
        </span>
      </div>
      <div className="settings-form">
        <label>
          Event name
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </label>
        <label>
          Participant join code
          <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} maxLength={16} />
        </label>
        <label>
          Participant limit
          <input type="number" value={limit} onChange={(e) => setLimit(e.target.value)} min="1" max="10000" />
        </label>
        <div className="settings-note">
          <Globe size={16} />
          <span>Share the join code or link with students after publishing. This event record is saved in Supabase.</span>
        </div>
      </div>
      {error && <div className="form-error">{error}</div>}
      <div className="settings-actions">
        <span>
          <Check size={14} /> Only signed-in event admins can edit this event.
        </span>
        <div className="row-actions">
          <button
            className={`btn ${dirty && event.status === 'published' ? 'primary' : 'secondary'}`}
            disabled={busy || (!dirty && action !== 'save')}
            onClick={() => void save()}
          >
            {action === 'save' ? (
              <LoaderCircle size={14} className="loading-spinner" />
            ) : dirty ? (
              <Save size={14} />
            ) : (
              <Check size={14} />
            )}{' '}
            {action === 'save' ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
          </button>
          <button
            className={`btn ${dirty && event.status === 'published' ? 'secondary' : 'primary'}`}
            disabled={busy}
            onClick={() => {
              if (event.status === 'published') setConfirmUnpublish(true)
              else void save(true)
            }}
          >
            {action === 'publish' || action === 'unpublish' ? (
              <LoaderCircle size={14} className="loading-spinner" />
            ) : null}
            {action === 'publish'
              ? 'Publishing…'
              : action === 'unpublish'
                ? 'Unpublishing…'
                : event.status === 'published'
                  ? 'Unpublish event'
                  : 'Publish event'}
          </button>
        </div>
      </div>
      <ConfirmModal
        open={confirmUnpublish}
        tone="warning"
        title="Unpublish this event?"
        message="New participants will not be able to join using the event link or code while it is unpublished."
        itemPreview={`${title.trim() || event.title} · Code ${joinCode.trim().toUpperCase() || event.join_code}`}
        confirmLabel="Unpublish event"
        busy={action === 'unpublish'}
        onCancel={() => setConfirmUnpublish(false)}
        onConfirm={async () => {
          await save(false)
          setConfirmUnpublish(false)
        }}
      />
    </section>
  )
}
