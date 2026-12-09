import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, BookOpen, Check,
  CircleHelp, Clock3, Eye, FileText, Flag, Flame, LayoutDashboard, Link2, LockKeyhole,
  LoaderCircle, LogOut, Menu, MoreHorizontal, Radio, RotateCw, Search, Settings2, ShieldCheck, Sparkles, Users,
  X, Zap,
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import DatabaseQuestionManager from './features/organizer/DatabaseQuestionManager'
const StudentPortal = lazy(() => import('./features/participant/StudentPortal'))
import DatabaseEventSettings from './features/organizer/DatabaseEventSettings'
import TieBreakerManager from './features/organizer/TieBreakerManager'
import AdminLogin from './features/organizer/AdminLogin'
import { loadAdminEvent, maxEvidencePointsWithinBudget, type EventRow, type EvidenceItemRow, type LevelRow, type ParticipantEvidenceOpenRow, type ParticipantRow, type QuestionRow, type SubmissionRow, type TieBreakerQuestionRow, type TieBreakerSubmissionRow } from './services/adminData'
import { supabase, supabaseConfigured } from './services/supabase'

type Round = { id: number; title: string; subtitle: string; kind: string; duration: string; progress: string; state: 'Live' | 'Ready' | 'Locked' | 'Completed' }
const initialRounds: Round[] = [
  { id: 1, title: 'The HR instinct test', subtitle: '10 quick workplace decisions', kind: 'Rapid decisions', duration: '5 min', progress: 'Question 1 of 10', state: 'Ready' },
  { id: 2, title: 'The missing employee file', subtitle: 'Investigate Alex’s case file', kind: 'Case investigation', duration: '12 min', progress: '6 documents', state: 'Ready' },
  { id: 3, title: 'The HR emergency room', subtitle: 'The Monday morning crisis', kind: 'Team response', duration: '15 min', progress: 'Update at 05:00', state: 'Locked' },
]

export default function App() {
  const [rounds, setRounds] = useState(initialRounds)
  const [toast, setToast] = useState('')
  const [search, setSearch] = useState('')
  const [nav, setNav] = useState('Overview')
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(!supabaseConfigured)
  const [eventId, setEventId] = useState('')
  const [dbEvent, setDbEvent] = useState<EventRow | null>(null)
  const [dbLevels, setDbLevels] = useState<LevelRow[]>([])
  const [dbQuestions, setDbQuestions] = useState<QuestionRow[]>([])
  const [dbEvidenceItems, setDbEvidenceItems] = useState<EvidenceItemRow[]>([])
  const [dbParticipants, setDbParticipants] = useState<ParticipantRow[]>([])
  const [dbSubmissions, setDbSubmissions] = useState<SubmissionRow[]>([])
  const [dbEvidenceOpens, setDbEvidenceOpens] = useState<ParticipantEvidenceOpenRow[]>([])
  const [dbTieQuestions, setDbTieQuestions] = useState<TieBreakerQuestionRow[]>([])
  const [dbTieSubmissions, setDbTieSubmissions] = useState<TieBreakerSubmissionRow[]>([])
  const [dbLoading, setDbLoading] = useState(false)
  const [dbError, setDbError] = useState('')
  const [participantStatusFilter, setParticipantStatusFilter] = useState('all')
  const [adminRefreshing, setAdminRefreshing] = useState(false)
  const [expandedResultId, setExpandedResultId] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!profileMenuOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileMenuOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [profileMenuOpen])
  useEffect(() => {
    if (!supabase) { setAuthReady(true); return }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => { setSession(nextSession); setAuthReady(true) })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !session?.user.id) { setEventId(''); setDbEvent(null); setDbLevels([]); setDbQuestions([]); setDbEvidenceItems([]); setDbParticipants([]); setDbSubmissions([]); setDbEvidenceOpens([]); setDbTieQuestions([]); setDbTieSubmissions([]); return }
    let active = true
    setDbLoading(true); setDbError('')
    loadAdminEvent(session.user.id).then((data) => {
      if (!active) return
      setEventId(data.eventId); setDbEvent(data.event as EventRow); setDbLevels(data.levels); setDbQuestions(data.questions); setDbEvidenceItems(data.evidenceItems)
      setDbParticipants(data.participants); setDbSubmissions(data.submissions); setDbEvidenceOpens(data.evidenceOpens); setDbTieQuestions(data.tieBreakerQuestions); setDbTieSubmissions(data.tieBreakerSubmissions)
      setRounds((current) => current.map((round) => {
        const level = data.levels.find((item) => item.level_number === round.id)
        const currentQuestion = data.questions.find((item) => item.id === level?.current_question_id)
        const count = data.questions.filter((item) => item.level_id === level?.id && item.is_published).length
        const state: Round['state'] = data.questions.some((item) => item.level_id === level?.id && item.is_published) ? 'Ready' : 'Locked'
        return { ...round, state, progress: currentQuestion ? `Question ${currentQuestion.position} of ${count}` : round.progress }
      }))
    }).catch((error: Error) => { if (active) setDbError(error.message) }).finally(() => { if (active) setDbLoading(false) })
    return () => { active = false }
  }, [session?.user.id])

  function notify(message: string) {
    setToast(message)
    window.setTimeout(() => setToast(''), 2600)
  }
  async function signIn(email: string, password: string) {
    if (!supabase) return 'Database connection is not configured.'
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error?.message ?? null
  }
  async function signOut() { if (supabase) await supabase.auth.signOut() }
  async function refreshAdminData() {
    if (!session?.user.id) return
    setAdminRefreshing(true)
    try {
      const data = await loadAdminEvent(session.user.id)
      setEventId(data.eventId); setDbEvent(data.event as EventRow); setDbLevels(data.levels); setDbQuestions(data.questions); setDbEvidenceItems(data.evidenceItems); setDbParticipants(data.participants); setDbSubmissions(data.submissions); setDbEvidenceOpens(data.evidenceOpens); setDbTieQuestions(data.tieBreakerQuestions); setDbTieSubmissions(data.tieBreakerSubmissions)
      setRounds((current) => current.map((round) => {
        const level = data.levels.find((item) => item.level_number === round.id)
        const currentQuestion = data.questions.find((item) => item.id === level?.current_question_id)
        const count = data.questions.filter((item) => item.level_id === level?.id && item.is_published).length
        const state: Round['state'] = data.questions.some((item) => item.level_id === level?.id && item.is_published) ? 'Ready' : 'Locked'
        return { ...round, state, progress: currentQuestion ? `Question ${currentQuestion.position} of ${count}` : round.progress }
      }))
    } finally { setAdminRefreshing(false) }
  }
  const level2 = dbLevels.find((level) => level.level_number === 2)
  const level2Evidence = level2 ? dbEvidenceItems.filter((item) => item.level_id === level2.id) : []
  const level2EvidencePossible = level2 ? maxEvidencePointsWithinBudget(level2Evidence, level2.action_points_budget || 8) : 0
  const participantRows = useMemo(() => {
    const possiblePoints = dbQuestions.filter((question) => question.is_published).reduce((total, question) => total + Number(question.points || 0), 0) + level2EvidencePossible
    return dbParticipants.map((participant) => {
      const answers = dbSubmissions.filter((submission) => submission.participant_id === participant.id)
      const opens = dbEvidenceOpens.filter((open) => open.participant_id === participant.id)
      const earnedPoints = answers.reduce((total, answer) => total + Number(answer.score || 0), 0) + opens.reduce((total, open) => total + Number(open.score || 0), 0)
      const score = (answers.length || opens.length) && possiblePoints ? Math.max(0, Math.min(100, Math.round((earnedPoints / possiblePoints) * 100))) : null
      const status = participant.program_status === 'completed' ? 'Completed' : participant.program_status === 'in_progress' ? 'In progress' : participant.program_status === 'level_complete' ? 'Level complete' : participant.program_status === 'level_intro' ? 'Level brief' : 'Not started'
      const level = participant.current_level > 0 ? `Level ${participant.current_level}` : '—'
      return { ...participant, status, level, score, answered: answers.length }
    }).filter((participant) => {
      const matchesText = `${participant.display_name} ${participant.team_name}`.toLowerCase().includes(search.trim().toLowerCase())
      const matchesStatus = participantStatusFilter === 'all' || participant.program_status === participantStatusFilter
      return matchesText && matchesStatus
    })
  }, [dbParticipants, dbSubmissions, dbEvidenceOpens, dbQuestions, level2EvidencePossible, search, participantStatusFilter])
  const resultRows = useMemo(() => {
    const publishedQuestions = dbQuestions.filter((question) => question.is_published)
    const totalPossible = publishedQuestions.reduce((sum, question) => sum + Number(question.points || 0), 0) + level2EvidencePossible
    const rows = dbParticipants.map((participant) => {
      const answers = dbSubmissions.filter((submission) => submission.participant_id === participant.id)
      const opens = dbEvidenceOpens.filter((open) => open.participant_id === participant.id)
      const answerByQuestion = new Map(answers.map((answer) => [answer.question_id, answer]))
      const evidenceEarned = opens.reduce((sum, open) => sum + Number(open.score || 0), 0)
      const rawEarned = publishedQuestions.reduce((sum, question) => sum + Number(answerByQuestion.get(question.id)?.score || 0), 0) + evidenceEarned
      const earnedPoints = Number(rawEarned.toFixed(2))
      const hasAnyActivity = answers.length > 0 || opens.length > 0
      const total = totalPossible > 0 && hasAnyActivity ? Math.max(0, Math.min(100, Math.round(earnedPoints / totalPossible * 100))) : null
      const levelDetails = dbLevels.slice().sort((a, b) => a.level_number - b.level_number).map((level) => {
        const levelQuestions = publishedQuestions.filter((question) => question.level_id === level.id)
        const extraPossible = level.level_number === 2 ? level2EvidencePossible : 0
        const extraEarned = level.level_number === 2 ? evidenceEarned : 0
        const possible = levelQuestions.reduce((sum, question) => sum + Number(question.points || 0), 0) + extraPossible
        const answered = levelQuestions.map((question) => answerByQuestion.get(question.id)).filter(Boolean)
        const hasActivity = answered.length > 0 || (level.level_number === 2 && opens.length > 0)
        const points = Number((answered.reduce((sum, answer) => sum + Number(answer?.score || 0), 0) + extraEarned).toFixed(2))
        const percent = possible && hasActivity ? Math.max(0, Math.min(100, Math.round(points / possible * 100))) : null
        return { percent, earned: hasActivity ? points : null, possible }
      })
      const activityTimes = [
        ...answers.map((answer) => new Date(answer.submitted_at).getTime()),
        ...opens.map((open) => new Date(open.opened_at).getTime()),
      ].filter((value) => Number.isFinite(value))
      const lastActivityMs = activityTimes.length
        ? Math.max(...activityTimes)
        : participant.program_status === 'completed'
          ? new Date(participant.last_seen_at).getTime()
          : null
      const startedMs = participant.started_at ? new Date(participant.started_at).getTime() : null
      const durationSeconds = startedMs !== null && lastActivityMs !== null && Number.isFinite(startedMs) && Number.isFinite(lastActivityMs)
        ? Math.max(0, Math.round((lastActivityMs - startedMs) / 1000))
        : null
      const tbSubs = dbTieSubmissions.filter((item) => item.participant_id === participant.id)
      const tbSubmitted = Boolean(participant.tie_breaker_submitted_at)
      const tbEarned = tbSubmitted ? tbSubs.reduce((sum, item) => sum + Number(item.score || 0), 0) : null
      const tbMs = tbSubmitted && participant.tie_breaker_started_at && participant.tie_breaker_submitted_at
        ? Math.max(0, new Date(participant.tie_breaker_submitted_at).getTime() - new Date(participant.tie_breaker_started_at).getTime())
        : null
      return {
        ...participant,
        answers,
        opens,
        hasAnyActivity,
        earnedPoints,
        possiblePoints: Number(totalPossible.toFixed(2)),
        total,
        levelScores: levelDetails.map((item) => item.percent),
        levelDetails,
        durationSeconds,
        tbSubmitted,
        tbEarned,
        tbMs,
        completed: participant.program_status === 'completed',
      }
    })
    const sorted = rows.sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? -1 : 1
      if (a.completed && b.completed) {
        return (
          b.earnedPoints - a.earnedPoints ||
          (b.levelDetails[2]?.earned ?? -Infinity) - (a.levelDetails[2]?.earned ?? -Infinity) ||
          (b.levelDetails[1]?.earned ?? -Infinity) - (a.levelDetails[1]?.earned ?? -Infinity) ||
          (a.durationSeconds ?? Number.MAX_SAFE_INTEGER) - (b.durationSeconds ?? Number.MAX_SAFE_INTEGER) ||
          (b.tbEarned ?? -1) - (a.tbEarned ?? -1) ||
          (a.tbMs ?? Number.MAX_SAFE_INTEGER) - (b.tbMs ?? Number.MAX_SAFE_INTEGER) ||
          a.display_name.localeCompare(b.display_name)
        )
      }
      return (b.current_level - a.current_level) || b.last_seen_at.localeCompare(a.last_seen_at)
    })
    const isBaseTied = (a: (typeof sorted)[number], b: (typeof sorted)[number]) =>
      a.completed &&
      b.completed &&
      a.earnedPoints === b.earnedPoints &&
      (a.levelDetails[2]?.earned ?? null) === (b.levelDetails[2]?.earned ?? null) &&
      (a.levelDetails[1]?.earned ?? null) === (b.levelDetails[1]?.earned ?? null) &&
      a.durationSeconds === b.durationSeconds
    const isSameRank = (a: (typeof sorted)[number], b: (typeof sorted)[number]) =>
      isBaseTied(a, b) &&
      a.tbEarned === b.tbEarned &&
      a.tbMs === b.tbMs

    return sorted.map((row, index) => {
      if (!row.completed) return { ...row, rank: null as number | null, isTied: false, isBaseTied: false }
      let firstSameIndex = index
      while (firstSameIndex > 0 && isSameRank(sorted[firstSameIndex - 1], row)) {
        firstSameIndex -= 1
      }
      const rank = firstSameIndex + 1
      const tiedWithPrev = index > 0 && isSameRank(sorted[index - 1], row)
      const tiedWithNext = index < sorted.length - 1 && isSameRank(sorted[index + 1], row)
      const baseWithPrev = index > 0 && isBaseTied(sorted[index - 1], row)
      const baseWithNext = index < sorted.length - 1 && isBaseTied(sorted[index + 1], row)
      return { ...row, rank, isTied: tiedWithPrev || tiedWithNext, isBaseTied: baseWithPrev || baseWithNext }
    })
  }, [dbParticipants, dbSubmissions, dbEvidenceOpens, dbTieSubmissions, dbQuestions, dbLevels, level2EvidencePossible])
  const tiedParticipantIds = useMemo(
    () => new Set(resultRows.filter((row) => row.isTied).map((row) => row.id)),
    [resultRows],
  )
  function formatDuration(seconds: number | null) {
    if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '—'
    const total = Math.round(seconds)
    const hrs = Math.floor(total / 3600)
    const mins = Math.floor((total % 3600) / 60)
    const secs = total % 60
    if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`
    if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`
    return `${secs}s`
  }
  function displayAnswer(value: unknown) {
    if (value == null) return 'No answer submitted'
    return typeof value === 'string' ? value : JSON.stringify(value)
  }
  function participantAnswerDetails(row: (typeof resultRows)[number]) {
    return <div className="answer-review-panel">{dbLevels.slice().sort((a,b)=>a.level_number-b.level_number).map((level)=>{const questions=dbQuestions.filter((question)=>question.level_id===level.id&&question.is_published).sort((a,b)=>a.position-b.position);const levelEvidence=level.level_number===2?dbEvidenceItems.filter((item)=>item.level_id===level.id):[];const openedEvidence=levelEvidence.map((item)=>{const open=row.opens.find((o)=>o.evidence_id===item.id);return open?{item,open}:null}).filter((entry):entry is {item:EvidenceItemRow;open:ParticipantEvidenceOpenRow}=>Boolean(entry));const apUsed=openedEvidence.reduce((sum,entry)=>sum+Number(entry.open.ap_spent||0),0);return <section className="answer-review-level" key={level.id}><h3>Level {level.level_number} · {level.title}</h3>{level.level_number===2&&<div className="answer-review-evidence"><div className="answer-review-evidence-head"><strong>Case files inspected ({openedEvidence.length} files · {apUsed} / {level.action_points_budget||8} AP)</strong></div>{openedEvidence.length===0?<p className="answer-review-empty">No case files opened yet.</p>:<div className="answer-review-evidence-chips">{openedEvidence.map(({item,open})=><span className={`answer-review-file-chip ${item.is_biased?'biased':''}`} key={item.id}>{item.title} · {open.ap_spent} AP · {open.score>0?`+${open.score}`:open.score} pts{item.is_biased?' (Biased)':''}</span>)}</div>}</div>}{questions.length===0?<p className="answer-review-empty">No published questions.</p>:questions.map((question)=>{const submitted=row.answers.find((answer)=>answer.question_id===question.id);const correctAnswer=question.correct_answer==null?'Answer key not set':displayAnswer(question.correct_answer);const result=submitted?.score==null?'Not scored':submitted.score>0?'Correct':'Wrong';return <article className="answer-review-question" key={question.id}><div><span className="answer-review-number">Question {question.position}</span><strong>{question.prompt}</strong></div><div className="answer-review-values"><p><b>Participant answer</b><span>{submitted?displayAnswer(submitted.response):'Not answered'}</span></p><p><b>Correct answer</b><span>{correctAnswer}</span></p><span className={`answer-review-result ${result.toLowerCase().replace(' ','-')}`}>{result}</span></div>{question.explanation&&<small className="answer-review-explanation">{question.explanation}</small>}</article>})}</section>})}</div>
  }
  function relativeActive(iso: string) {
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000))
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    return `${Math.floor(hours / 24)}d ago`
  }
  const activeParticipantCount = dbParticipants.filter((participant) => {
    const activeRecently = Date.now() - new Date(participant.last_seen_at).getTime() < 5 * 60_000
    return activeRecently && !['completed', 'not_started'].includes(participant.program_status)
  }).length
  const submittedCount = dbSubmissions.length
  const possiblePoints = dbQuestions.filter((question) => question.is_published).reduce((sum, question) => sum + Number(question.points || 0), 0) + level2EvidencePossible
  const scoredParticipantPercentages = dbParticipants.map((participant) => {
    const submissions = dbSubmissions.filter((submission) => submission.participant_id === participant.id)
    const opens = dbEvidenceOpens.filter((open) => open.participant_id === participant.id)
    if ((!submissions.length && !opens.length) || !possiblePoints) return null
    const points = submissions.reduce((sum, submission) => sum + Number(submission.score || 0), 0) + opens.reduce((sum, open) => sum + Number(open.score || 0), 0)
    return Math.max(0, Math.min(100, Math.round(points / possiblePoints * 100)))
  }).filter((score): score is number => score !== null)
  const overviewAverage = scoredParticipantPercentages.length ? Math.round(scoredParticipantPercentages.reduce((sum, score) => sum + score, 0) / scoredParticipantPercentages.length) : null
  const overviewRounds = rounds.map((round) => {
    const level = dbLevels.find((item) => item.level_number === round.id)
    const questions = dbQuestions.filter((question) => question.level_id === level?.id && question.is_published)
    const currentQuestion = questions.find((question) => question.id === level?.current_question_id)
    const isLive = level?.status === 'live'
    const isReady = questions.length > 0
    const duration = level?.duration_seconds ? `${Math.round(level.duration_seconds / 60)} min` : round.duration
    return {
      ...round,
      title: level?.title || round.title,
      subtitle: level?.instructions?.trim() || round.subtitle,
      duration,
      state: (isLive ? 'Live' : level?.status === 'completed' ? 'Completed' : isReady ? 'Ready' : 'Locked') as Round['state'],
      progress: `${questions.length} published${currentQuestion ? ` · Question ${currentQuestion.position} active` : ''}`,
      questionCount: questions.length,
    }
  })
  const overviewParticipants = dbParticipants.filter((participant) => `${participant.display_name} ${participant.team_name}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 5)
  const recentActivities = [
    ...dbSubmissions.map((submission) => {
      const participant = dbParticipants.find((item) => item.id === submission.participant_id)
      const question = dbQuestions.find((item) => item.id === submission.question_id)
      const level = dbLevels.find((item) => item.id === question?.level_id)
      if (!participant) return null
      return { id: `answer-${submission.participant_id}-${submission.question_id}`, kind: 'answer' as const, at: submission.submitted_at, title: <><strong>{participant.display_name}</strong> submitted <b>{question ? `Question ${question.position}` : 'an answer'}</b></>, detail: `${level ? `Level ${level.level_number} · ${level.title}` : 'Answer submitted'}${participant.team_name ? ` · ${participant.team_name}` : ''}` }
    }),
    ...dbParticipants.map((participant) => ({ id: `join-${participant.id}`, kind: 'join' as const, at: participant.joined_at, title: <><strong>{participant.display_name}</strong> joined the event</>, detail: participant.team_name || 'Individual participant' })),
  ].filter((activity): activity is NonNullable<typeof activity> => activity !== null)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 5)
  const participantsPage = !supabaseConfigured || !session ? <section className="panel page-panel"><div className="panel-head"><div><div className="section-kicker">EVENT REGISTRATION</div><h2>Participants</h2></div></div><div className="participants-empty"><Users size={22}/><strong>Connect Supabase to view registrations</strong><span>Live participant records appear here after the database is configured.</span></div></section>
    : dbLoading ? <section className="panel page-panel participants-loading"><LoaderCircle className="loading-spinner" size={20}/> Loading participant records…</section>
    : dbError ? <section className="panel page-panel"><div className="form-error" role="alert">Could not load participants: {dbError}</div></section>
    : <>
      <section className="participant-summary-grid"><article className="panel participant-summary-card"><span>Registered</span><strong>{dbParticipants.length}{dbEvent ? ` / ${dbEvent.participant_limit}` : ''}</strong></article><article className="panel participant-summary-card"><span>In progress</span><strong>{dbParticipants.filter((participant) => participant.program_status === 'in_progress').length}</strong></article><article className="panel participant-summary-card"><span>Completed</span><strong>{dbParticipants.filter((participant) => participant.program_status === 'completed').length}</strong></article></section>
      <section className="panel page-panel"><div className="panel-head"><div><div className="section-kicker">EVENT REGISTRATION</div><h2>Participants <span className="muted-count">{dbParticipants.length} registered</span></h2></div><button className="filter-btn" disabled={adminRefreshing} onClick={() => void refreshAdminData()}>{adminRefreshing ? <LoaderCircle size={14} className="loading-spinner"/> : <RotateCw size={14}/>} {adminRefreshing ? 'Refreshing…' : 'Refresh list'}</button></div>
        <div className="table-toolbar"><div className="search-box"><Search size={15}/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or team"/></div><label className="participant-filter">Status<select value={participantStatusFilter} onChange={(event) => setParticipantStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="not_started">Not started</option><option value="level_intro">Reading level brief</option><option value="in_progress">In progress</option><option value="level_complete">Level complete</option><option value="completed">Completed</option></select></label><span className="participant-result-count">{participantRows.length} shown</span></div>
        <div className="table-wrap"><table className="wide-table"><thead><tr><th>PARTICIPANT</th><th>TEAM</th><th>STATUS</th><th>LEVEL</th><th>ANSWERS</th><th>SCORE</th><th>LAST ACTIVE</th></tr></thead><tbody>{participantRows.map((participant,index) => { const initials=participant.display_name.split(/\s+/).map((part)=>part[0]).join('').slice(0,2).toUpperCase(); const scoreTone=participant.score===null?'score-empty':participant.score>=70?'score-strong':'score-low'; const activeLevelId=dbLevels.find((level)=>level.level_number===participant.current_level)?.id; const levelQuestionCount=dbQuestions.filter((question)=>question.is_published&&question.level_id===activeLevelId).length; const levelAnswerCount=dbSubmissions.filter((answer)=>answer.participant_id===participant.id&&dbQuestions.some((question)=>question.id===answer.question_id&&question.level_id===activeLevelId)).length; return <tr key={participant.id}><td><div className="student-cell"><div className={`avatar ${['blue','green','violet','orange'][index%4]}`}>{initials}</div><span><strong>{participant.display_name}</strong><small>Joined {new Date(participant.joined_at).toLocaleDateString()}</small></span></div></td><td className="submission-time">{participant.team_name || 'Individual'}</td><td><span className={`student-status ${participant.program_status.replaceAll('_','-')}`}><i/> {participant.status}</span></td><td className="submission-time">{participant.level}</td><td className="submission-time">{levelAnswerCount} / {levelQuestionCount || '—'}</td><td><strong className={`participant-score ${scoreTone}`}>{participant.score===null?'—':`${participant.score}%`}</strong></td><td className="submission-time" title={new Date(participant.last_seen_at).toLocaleString()}>{relativeActive(participant.last_seen_at)}</td></tr>})}</tbody></table></div>
        {participantRows.length===0 && <div className="participants-empty"><Users size={22}/><strong>{dbParticipants.length===0?'No students have joined yet':'No participants match these filters'}</strong><span>{dbParticipants.length===0?'Share the join link to let students register.':'Try a different name or status filter.'}</span></div>}
        <div className="page-footnote"><Users size={14}/> Progress and scores are calculated from saved participant answers.</div></section>
      </>
  const completedResults = resultRows.filter((row) => row.completed && row.total !== null)
  const completedAverage = completedResults.length ? Math.round(completedResults.reduce((sum, row) => sum + (row.total ?? 0), 0) / completedResults.length) : null
  const highestScore = completedResults.length ? Math.max(...completedResults.map((row) => row.total ?? 0)) : null
  const resultsPage = !supabaseConfigured || !session ? <section className="panel page-panel"><div className="participants-empty"><Flag size={22}/><strong>Connect Supabase to view results</strong><span>Leaderboard scores will appear here from saved answer submissions.</span></div></section>
    : dbLoading ? <section className="panel page-panel participants-loading"><LoaderCircle size={20} className="loading-spinner"/> Loading scores and rankings…</section>
    : dbError ? <section className="panel page-panel"><div className="form-error" role="alert">Could not load results: {dbError}</div></section>
    : <>
      <section className="stats-grid result-stats"><article className="stat-card"><div className="stat-top">Completed participants</div><div className="stat-value">{completedResults.length} <small>/ {dbParticipants.length}</small></div><div className="stat-foot">Finished all three levels</div></article><article className="stat-card"><div className="stat-top">Average final score</div><div className="stat-value">{completedAverage === null ? '—' : <>{completedAverage}<small>%</small></>}</div><div className="stat-foot">Completed participants only</div></article><article className="stat-card"><div className="stat-top">Still in progress</div><div className="stat-value">{dbParticipants.filter((participant) => participant.program_status !== 'completed' && participant.program_status !== 'not_started').length}</div><div className="stat-foot">Started the programme</div></article><article className="stat-card"><div className="stat-top">Highest final score</div><div className="stat-value">{highestScore === null ? '—' : <>{highestScore}<small>%</small></>}</div><div className="stat-foot">Among completed participants</div></article></section>
      <section className="panel page-panel"><div className="panel-head"><div><div className="section-kicker">LIVE LEADERBOARD</div><h2>Results & rankings</h2></div><button className="filter-btn" disabled={adminRefreshing} onClick={() => void refreshAdminData()}>{adminRefreshing ? <LoaderCircle size={14} className="loading-spinner"/> : <RotateCw size={14}/>} {adminRefreshing ? 'Refreshing…' : 'Refresh results'}</button></div><p className="results-explainer">Completed participants are ranked by total points, then Level 3 & Level 2 scores, then fastest completion time. Exact ties share a rank. Participants still playing are listed below as provisional results.</p>
        {tiedParticipantIds.size > 0 && <div className="tb-alert-banner"><div><Flame size={16}/><span><strong>{tiedParticipantIds.size} participants are currently tied.</strong> Publish the Tie-Breaker round so they can refresh and answer rapid questions to break the tie.</span></div><button type="button" className="btn primary" onClick={() => setNav('Tie breaker')}>Open Tie breaker <ArrowRight size={14}/></button></div>}
        {resultRows.length===0 ? <div className="participants-empty"><Users size={22}/><strong>No participants to rank yet</strong><span>Results appear after students join and submit answers.</span></div> : <div className="table-wrap"><table className="wide-table"><thead><tr><th>RANK</th><th>PARTICIPANT / TEAM</th><th>LEVEL 1</th><th>LEVEL 2</th><th>LEVEL 3</th><th>POINTS</th><th>TOTAL</th><th>TIME</th><th>STATUS</th><th>ANSWERS</th></tr></thead><tbody>{resultRows.map((row,index)=>{const initials=row.display_name.split(/\s+/).map((part)=>part[0]).join('').slice(0,2).toUpperCase();const isExpanded=expandedResultId===row.id;return [<tr key={`result-${row.id}`}><td>{row.rank?<div className="rank-cell"><span className={`rank-badge rank-${row.rank}`}>{String(row.rank).padStart(2,'0')}</span>{row.isTied&&<span className="tie-tag">Tie</span>}</div>:<span className="rank-pending">—</span>}</td><td><div className="student-cell"><div className={`avatar ${['blue','green','violet','orange'][index%4]}`}>{initials}</div><span><strong>{row.display_name}</strong><small>{row.team_name||'Individual'}</small></span></div></td>{[0,1,2].map((levelIndex)=>{const detail=row.levelDetails[levelIndex];return <td className="score-cell" key={levelIndex}>{detail?.percent===null||detail?.percent===undefined?'—':<div className="score-stack"><span>{detail.percent}%</span><small className="score-sub">{detail.earned}/{detail.possible} pts</small></div>}</td>})}<td>{row.hasAnyActivity?<strong className="points-cell">{row.earnedPoints} <small>/ {row.possiblePoints}</small></strong>:<span className="score-cell">—</span>}</td><td><strong className={`total-score ${row.completed?'':'provisional-score'}`}>{row.total===null?'—':`${row.total}%`}</strong></td><td className="time-cell">{row.completed?formatDuration(row.durationSeconds):row.durationSeconds!==null?`${formatDuration(row.durationSeconds)} (live)`:'—'}</td><td><span className={`review-state ${row.completed?'reviewed':''}`}>{row.completed?'Final':'In progress'}</span></td><td><button className="answer-review-toggle" onClick={()=>setExpandedResultId(isExpanded?'':row.id)}><Eye size={14}/>{isExpanded?'Hide answers':'View answers'}</button></td></tr>,isExpanded?<tr key={`answers-${row.id}`} className="answer-review-row"><td colSpan={10}>{participantAnswerDetails(row)}</td></tr>:null]})}</tbody></table></div>}
        <div className="page-footnote"><ShieldCheck size={14}/> Scores use the saved answer keys and published question points. Ties break by Level 3, Level 2, and completion time.</div></section>
      </>
  const sidebarParticipantCount = !supabaseConfigured ? '0' : dbLoading ? '…' : String(dbParticipants.length)
  if (window.location.pathname.startsWith('/join')) return <Suspense fallback={<main className="login-screen"><div className="login-loading">Opening student check-in…</div></main>}><StudentPortal /></Suspense>
  if (supabaseConfigured && !authReady) return <main className="login-screen"><div className="login-loading">Connecting securely…</div></main>
  if (supabaseConfigured && !session) return <AdminLogin onSignIn={signIn} />
  function exportResults() {
    const escapeCsv = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`
    const headers = ['Rank', 'Tie', 'Participant', 'Team', 'Status', 'Level 1', 'Level 2', 'Level 3', 'Points', 'Max points', 'Total score', 'Completion time', 'Answers']
    const rows = [headers.map(escapeCsv).join(','), ...resultRows.map((row) => [row.rank ?? '', row.isTied ? 'Yes' : '', row.display_name, row.team_name, row.completed ? 'Completed' : row.program_status.replaceAll('_', ' '), ...[0, 1, 2].map((index) => row.levelScores[index] === null || row.levelScores[index] === undefined ? '' : `${row.levelScores[index]}%`), row.hasAnyActivity ? row.earnedPoints : '', row.possiblePoints, row.total === null ? '' : `${row.total}%`, row.completed ? formatDuration(row.durationSeconds) : '', row.answers.length].map(escapeCsv).join(','))]
    const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'hr-fest-results.csv'
    link.click()
    URL.revokeObjectURL(url)
    notify(`Exported results for ${resultRows.length} participants`)
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(`${window.location.origin}/join/${dbEvent?.join_code ?? 'HRFEST26'}`); notify('Event link copied') }
    catch { notify(`${window.location.origin}/join/${dbEvent?.join_code ?? 'HRFEST26'}`) }
  }

  const navItems = [
    { label: 'Overview', icon: LayoutDashboard },
    { label: 'Participants', icon: Users },
    { label: 'Results & rankings', icon: Flag },
  ]
  return (
    <div className="app-shell">
      {sidebarOpen && <button className="mobile-sidebar-scrim" aria-label="Close navigation menu" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="brand"><div className="brand-mark"><span>p</span></div><div><strong>peoplefirst</strong><small>EXPO CONTROL</small></div><button className="icon-btn collapse" aria-label="Collapse sidebar"><MoreHorizontal size={19} /></button></div>
        <div className="workspace"><div className="workspace-icon">{(dbEvent?.title || 'H').slice(0,1).toUpperCase()}</div><div className="workspace-copy"><strong>{dbEvent?.title || 'HR Fest 2026'}</strong><span>Event workspace</span></div></div>
        <div className="side-label">WORKSPACE</div>
        <nav>{navItems.map(({ label, icon: Icon }) => <button key={label} onClick={() => { setNav(label); setSidebarOpen(false) }} className={`nav-item ${nav === label ? 'active' : ''}`}><Icon size={17} strokeWidth={1.8} /><span>{label}</span>{label === 'Participants' && <i className="nav-count">{sidebarParticipantCount}</i>}</button>)}</nav>
        <div className="side-label tools-label">EVENT TOOLS</div>
        <button className={`nav-item ${nav === 'Question library' ? 'active' : ''}`} onClick={() => { setNav('Question library'); setSidebarOpen(false) }}><BookOpen size={17} strokeWidth={1.8} /><span>Question library</span></button>
        <button className={`nav-item ${nav === 'Tie breaker' ? 'active' : ''}`} onClick={() => { setNav('Tie breaker'); setSidebarOpen(false) }}><Flame size={17} strokeWidth={1.8} /><span>Tie breaker</span>{dbEvent?.tie_breaker_status === 'live' ? <i className="nav-count tb-live-pill">Live</i> : tiedParticipantIds.size > 0 ? <i className="nav-count">{tiedParticipantIds.size}</i> : null}</button>
        <button className={`nav-item ${nav === 'Event settings' ? 'active' : ''}`} onClick={() => { setNav('Event settings'); setSidebarOpen(false) }}><Settings2 size={17} strokeWidth={1.8} /><span>Event settings</span></button>
        <div className="sidebar-spacer" />
        <div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><strong>Need a hand?</strong><p>We’re here to help your event run smoothly.</p><button onClick={() => notify('Support details will be added')}>Visit help center <ArrowRight size={14} /></button></div>
        <div className="profile-menu-wrap" ref={profileMenuRef}>
          {profileMenuOpen && (
            <div className="profile-menu" role="menu" aria-label="Administrator options">
              <div className="profile-menu-info">
                <strong>{session?.user.user_metadata?.full_name || 'Event administrator'}</strong>
                <small>{session?.user.email || 'Demo mode'}</small>
              </div>
              {session ? (
                <button
                  type="button"
                  role="menuitem"
                  className="profile-menu-logout"
                  onClick={() => {
                    setProfileMenuOpen(false)
                    void signOut()
                  }}
                >
                  <LogOut size={14} />
                  <span>Log out</span>
                </button>
              ) : (
                <span className="profile-menu-empty">Signed out (demo mode)</span>
              )}
            </div>
          )}
          <button
            type="button"
            className="profile"
            aria-expanded={profileMenuOpen}
            aria-haspopup="menu"
            title={session?.user.email || 'Event administrator'}
            onClick={() => setProfileMenuOpen((open) => !open)}
          >
            <div className="avatar admin">{(session?.user.user_metadata?.full_name || session?.user.email || 'AD').toString().slice(0,2).toUpperCase()}</div>
            <span><strong>{session?.user.user_metadata?.full_name || 'Event administrator'}</strong><small>{session?.user.email || 'Event administrator'}</small></span>
            <MoreHorizontal size={18} className="profile-more" />
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar"><button className="icon-btn mobile-sidebar-toggle" aria-label="Open navigation menu" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Menu size={19}/></button><div className="breadcrumbs"><span>{dbEvent?.title || 'HR Fest 2026'}</span><span className="slash">/</span><strong>{nav}</strong></div><div className="top-actions"><div className="event-status"><i /> {dbEvent?.status === 'published' ? 'Event published' : dbEvent?.status || 'Event workspace'}</div><button className="icon-btn notification" aria-label="Notifications" onClick={() => notify('You’re all caught up')}><Bell size={18} /><b /></button><div className="avatar admin small">{(session?.user.user_metadata?.full_name || session?.user.email || 'AD').toString().slice(0,2).toUpperCase()}</div>{session && <button className="signout-button" onClick={signOut}>Sign out</button>}</div></header>
        <div className="content" style={{ display: nav === 'Overview' ? '' : 'none' }}>
          <section className="welcome-row"><div><div className="eyebrow"><Sparkles size={14} /> {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase()}</div><h1>Welcome, {(session?.user.user_metadata?.full_name || session?.user.email?.split('@')[0] || 'organizer').toString().split(/[ ._-]/)[0]} <span className="wave">✳</span></h1><p className="welcome-sub">{dbEvent ? `${dbEvent.title} · ${dbEvent.join_code ? `Join code ${dbEvent.join_code}` : 'Event overview'}` : 'Your event overview and live participant activity.'}</p></div><div className="welcome-actions"><button className="btn secondary" disabled={dbLoading || resultRows.length === 0} onClick={exportResults}><ArrowDownToLine size={16} /> Export results</button><button className="btn primary" onClick={copyLink}><Link2 size={16} /> Share event link</button>{session && <button className="filter-btn" disabled={adminRefreshing} onClick={() => void refreshAdminData()}>{adminRefreshing ? <LoaderCircle size={14} className="loading-spinner"/> : <RotateCw size={14}/>} Refresh</button>}</div></section>

          {dbLoading ? <section className="overview-loading"><LoaderCircle size={18} className="loading-spinner"/> Loading event overview…</section> : dbError ? <section className="panel page-panel"><div className="form-error" role="alert">Could not load event overview: {dbError}</div><button className="filter-btn" onClick={() => void refreshAdminData()}>Try again</button></section> : <>
          <section className="stats-grid">
            <article className="stat-card"><div className="stat-top"><span>Registered participants</span><span className="stat-icon blue-icon"><Users size={17} /></span></div><div className="stat-value">{dbParticipants.length} <small>/ {dbEvent?.participant_limit ?? 100}</small></div><div className="stat-foot"><span className="trend"><Activity size={13} /> {dbEvent?.participant_limit ? Math.round(dbParticipants.length / dbEvent.participant_limit * 100) : 0}%</span><span>of participant limit</span></div><div className="stat-line"><i style={{ width: `${Math.min(100, dbEvent?.participant_limit ? dbParticipants.length / dbEvent.participant_limit * 100 : 0)}%` }} /></div></article>
            <article className="stat-card"><div className="stat-top"><span>Active participants</span><span className="stat-icon green-icon"><Radio size={17} /></span></div><div className="stat-value">{activeParticipantCount}</div><div className="stat-foot"><span className="live-text"><i /> Active in last 5 min</span><span>{dbParticipants.filter((participant) => participant.program_status === 'completed').length} completed</span></div><div className="sparkline" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
            <article className="stat-card"><div className="stat-top"><span>Answers submitted</span><span className="stat-icon violet-icon"><FileText size={17} /></span></div><div className="stat-value">{submittedCount}</div><div className="stat-foot"><span className="trend">{dbQuestions.filter((question) => question.is_published).length}</span><span>published questions</span></div><div className="submission-bars" aria-hidden="true">{Array.from({ length: 13 }, (_, index) => <i key={index} style={{ height: `${submittedCount ? Math.min(100, 18 + ((index * 17 + submittedCount) % 76)) : 12}%` }} />)}</div></article>
            <article className="stat-card"><div className="stat-top"><span>Average score</span><span className="stat-icon orange-icon"><ShieldCheck size={17} /></span></div><div className="stat-value">{overviewAverage === null ? '—' : <>{overviewAverage}<small>%</small></>}</div><div className="stat-foot"><span className="trend">{scoredParticipantPercentages.length}</span><span>participants with answers</span></div><div className="score-track"><i style={{ width: `${overviewAverage ?? 0}%` }} /></div></article>
          </section>

          <section className="section-head"><div><div className="section-kicker">PROGRAMME SETUP</div><h2>Challenge levels</h2><p>Participants start once and progress through published questions independently.</p></div><button className="text-button" onClick={() => setNav('Question library')}>Edit in Question library <ArrowRight size={15} /></button></section>
          <section className="round-grid">
            {overviewRounds.map((round) => <article key={round.id} className={`round-card ${round.state === 'Live' ? 'round-live' : ''}`}>
              <div className="round-card-top"><div className={`level-icon level-${round.id}`}>{round.id === 1 ? <Zap size={18} /> : round.id === 2 ? <Search size={18} /> : <Activity size={18} />}</div><span className={`state-badge ${round.state.toLowerCase()}`}><i /> {round.state}</span><button className="icon-btn round-more" aria-label="More round options" onClick={() => notify(`Options for Level ${round.id}`)}><MoreHorizontal size={17} /></button></div>
              <div className="round-number">LEVEL 0{round.id} <span>·</span> {round.kind.toUpperCase()}</div><h3>{round.title}</h3><p className="round-subtitle">{round.subtitle}</p>
              <div className="round-meta"><span><Clock3 size={14} /> {round.duration}</span><span><FileText size={14} /> {round.questionCount} published questions</span></div>
              <div className="round-ready-footer"><span><Users size={14}/> Participants start and advance questions</span></div>
            </article>)}
          </section>

          <section className="lower-grid">
            <article className="panel participants-panel"><div className="panel-head"><div><div className="section-kicker">PARTICIPANT ACTIVITY</div><h2>Recent participants <span className="muted-count">{dbParticipants.length}</span></h2></div><button className="text-button" onClick={() => setNav('Participants')}>See all <ArrowRight size={14} /></button></div><div className="table-toolbar"><div className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search participants or teams" /></div><span className="participant-result-count">Latest 5</span></div><div className="table-wrap"><table><thead><tr><th>PARTICIPANT / TEAM</th><th>STATUS</th><th>LAST ACTIVE</th><th /></tr></thead><tbody>{overviewParticipants.map((participant, index) => { const initials = participant.display_name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(); const status = participant.program_status === 'completed' ? 'Completed' : participant.program_status === 'not_started' ? 'Not started' : 'In progress'; return <tr key={participant.id}><td><div className="student-cell"><div className={`avatar ${['blue','green','violet','orange'][index%4]}`}>{initials}</div><span><strong>{participant.display_name}</strong><small>{participant.team_name || 'Individual'}</small></span></div></td><td><span className={`student-status ${participant.program_status.replaceAll('_','-')}`}><i /> {status}</span></td><td className="submission-time" title={new Date(participant.last_seen_at).toLocaleString()}>{relativeActive(participant.last_seen_at)}</td><td><button className="icon-btn row-more" aria-label={`View ${participant.display_name}`} onClick={() => setNav('Participants')}><ArrowRight size={15} /></button></td></tr>})}</tbody></table></div>{overviewParticipants.length === 0 && <div className="participants-empty"><Users size={22}/><strong>{dbParticipants.length ? 'No participant matches your search' : 'No students have joined yet'}</strong><span>{dbParticipants.length ? 'Try another name or team.' : 'Share the event link so students can join.'}</span></div>}<button className="mobile-view-all" onClick={() => setNav('Participants')}>View all participants <ArrowRight size={14} /></button></article>

            <article className="panel activity-panel"><div className="panel-head"><div><div className="section-kicker">EVENT FEED</div><h2>Recent activity</h2></div><button className="icon-btn" disabled={adminRefreshing} aria-label="Refresh activity" onClick={() => void refreshAdminData()}>{adminRefreshing ? <LoaderCircle className="loading-spinner" size={16}/> : <RotateCw size={16}/>}</button></div><div className="activity-list">{recentActivities.map((activity) => <div className="activity-item" key={activity.id}><div className={`activity-marker ${activity.kind === 'answer' ? 'marker-green' : 'marker-blue'}`}>{activity.kind === 'answer' ? <Check size={13}/> : <Users size={13}/>}</div><div className="activity-copy"><p>{activity.title}</p><span>{activity.detail}</span></div><time title={new Date(activity.at).toLocaleString()}>{relativeActive(activity.at)}</time></div>)}</div>{recentActivities.length === 0 && <div className="participants-empty"><Activity size={20}/><strong>No activity yet</strong><span>Joins and answer submissions will appear here.</span></div>}<div className="activity-footer">Activity is based on saved joins and answers</div></article>
          </section>
          </>}
          <footer className="page-footer"><span><LockKeyhole size={13} /> Organizer view · Only you and event admins can see this page</span><span>People First <i>·</i> {dbEvent?.title || 'HR Fest 2026'}</span></footer>
        </div>
        {nav !== 'Overview' && <div className="content page-content">
          <section className="screen-heading">
            <div><div className="eyebrow"><Sparkles size={14} /> HR FEST 2026 · ORGANIZER WORKSPACE</div><h1>{nav}</h1><p className="welcome-sub">{nav === 'Participants' ? 'Manage registrations and monitor each participant’s progress.' : nav === 'Results & rankings' ? 'Review scores and prepare the event leaderboard.' : nav === 'Question library' ? 'Review the content planned for each challenge level.' : nav === 'Tie breaker' ? 'Prepare rapid questions and publish a shared-timer tie-breaker when needed.' : 'Update the event details participants see when they join.'}</p></div>
            {nav === 'Participants' && <button className="btn primary" onClick={copyLink}><Link2 size={15} /> Share join link</button>}
            {nav === 'Results & rankings' && <button className="btn primary" disabled={dbLoading || resultRows.length===0} onClick={exportResults}><ArrowDownToLine size={15} /> Export CSV</button>}
            {nav === 'Question library' && !(supabaseConfigured && session) && <button className="btn primary" onClick={() => notify('Question editor becomes available after Supabase setup')}><FileText size={15} /> Add content</button>}
          </section>
          {nav === 'Participants' && participantsPage}
          {nav === 'Results & rankings' && resultsPage}
          {nav === 'Question library' && (supabaseConfigured && session ? (dbLoading ? <div className="panel page-panel">Loading saved question bank…</div> : eventId ? <DatabaseQuestionManager eventId={eventId} levels={dbLevels} questions={dbQuestions} evidenceItems={dbEvidenceItems} submissions={dbSubmissions} evidenceOpens={dbEvidenceOpens} refresh={refreshAdminData} notify={notify} /> : <div className="panel page-panel form-error">Database setup issue: {dbError || 'No event is available for this admin.'}</div>) : <section className="library-grid">{[{n:'LEVEL 01',title:'The HR instinct test',icon:<Zap size={18}/>,color:'level-1',count:'10 situations',detail:'Green / Red decisions, including 2 context-dependent cases.',status:'Ready to review'},{n:'LEVEL 02',title:'The missing employee file',icon:<Search size={18}/>,color:'level-2',count:'6 evidence items',detail:'Attendance, complaint, employee statement, evaluation, policy, and emails.',status:'Case content needed'},{n:'LEVEL 03',title:'The HR emergency room',icon:<Activity size={18}/>,color:'level-3',count:'15 minute scenario',detail:'Initial action, reasoning, extra steps, measures, and the five-minute update.',status:'Scenario ready'}].map((item)=><article className="panel library-card" key={item.n}><div className={`level-icon ${item.color}`}>{item.icon}</div><div className="round-number">{item.n}</div><h2>{item.title}</h2><p>{item.detail}</p><div className="library-card-foot"><span><FileText size={14}/>{item.count}</span><button className="text-button" onClick={() => notify(`${item.title}: connect Supabase to edit content`)}>Review content <ArrowRight size={14}/></button></div><div className="page-footnote"><Check size={13}/>{item.status}</div></article>)}</section>)}
          {nav === 'Tie breaker' && (supabaseConfigured && session ? (dbLoading ? <div className="panel page-panel">Loading tie-breaker workspace…</div> : dbEvent ? <TieBreakerManager event={dbEvent} questions={dbTieQuestions} participants={dbParticipants} submissions={dbTieSubmissions} tiedParticipantIds={tiedParticipantIds} refresh={refreshAdminData} notify={notify} /> : <div className="panel page-panel form-error">{dbError || 'No event is available for this admin.'}</div>) : <section className="panel settings-panel"><div className="panel-head"><div><div className="section-kicker">SUDDEN-DEATH ROUND</div><h2>Tie breaker</h2></div><span className="state-badge ready"><i /> Demo</span></div><p className="welcome-sub">Connect Supabase to configure and publish tie-breaker questions.</p></section>)}
          {nav === 'Event settings' && (supabaseConfigured && session ? (dbLoading ? <div className="panel page-panel">Loading event settings…</div> : dbEvent ? <DatabaseEventSettings event={dbEvent} refresh={refreshAdminData} notify={notify} /> : <div className="panel page-panel form-error">{dbError || 'No event is available for this admin.'}</div>) : <section className="panel settings-panel"><div className="panel-head"><div><div className="section-kicker">EVENT CONFIGURATION</div><h2>Event details</h2></div><span className="state-badge ready"><i /> Demo</span></div><p className="welcome-sub">Connect Supabase to save event details and publish the join code.</p></section>)}
          <footer className="page-footer"><span><LockKeyhole size={13} /> Organizer view · Only event admins can see this</span><span>People First <i>·</i> HR Fest 2026</span></footer>
        </div>}      </main>
      {toast && <div className="toast"><div className="toast-check"><Check size={15} /></div>{toast}<button onClick={() => setToast('')} aria-label="Dismiss"><X size={15} /></button></div>}
    </div>
  )
}
















