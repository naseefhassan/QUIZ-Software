import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, BookOpen, Check, ChevronDown,
  CircleHelp, Clock3, Copy, FileText, Flag, LayoutDashboard, Link2, LockKeyhole,
  MoreHorizontal, Play, Radio, Search, Settings2, ShieldCheck, Sparkles, Users,
  X, Zap,
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import DatabaseQuestionManager from './features/organizer/DatabaseQuestionManager'
const StudentPortal = lazy(() => import('./features/participant/StudentPortal'))
import DatabaseEventSettings from './features/organizer/DatabaseEventSettings'
import AdminLogin from './features/organizer/AdminLogin'
import { loadAdminEvent, type EventRow, type LevelRow, type QuestionRow } from './services/adminData'
import { supabase, supabaseConfigured } from './services/supabase'

type Round = { id: number; title: string; subtitle: string; kind: string; duration: string; progress: string; state: 'Live' | 'Ready' | 'Locked' }
const initialRounds: Round[] = [
  { id: 1, title: 'The HR instinct test', subtitle: '10 quick workplace decisions', kind: 'Rapid decisions', duration: '5 min', progress: 'Question 1 of 10', state: 'Live' },
  { id: 2, title: 'The missing employee file', subtitle: 'Investigate Alex’s case file', kind: 'Case investigation', duration: '12 min', progress: '6 documents', state: 'Ready' },
  { id: 3, title: 'The HR emergency room', subtitle: 'The Monday morning crisis', kind: 'Team response', duration: '15 min', progress: 'Update at 05:00', state: 'Locked' },
]
const students = [
  { initials: 'AS', name: 'Aarav Shah', team: 'Team Northstar', status: 'Working', score: '—', tone: 'blue' },
  { initials: 'PK', name: 'Priya Kapoor', team: 'Team Catalyst', status: 'Submitted', score: '82%', tone: 'green' },
  { initials: 'RV', name: 'Rohan Verma', team: 'Team Orbit', status: 'Working', score: '—', tone: 'violet' },
  { initials: 'MI', name: 'Meera Iyer', team: 'Team Luminary', status: 'Submitted', score: '91%', tone: 'orange' },
]

export default function App() {
  const [rounds, setRounds] = useState(initialRounds)
  const [activeRound, setActiveRound] = useState(1)
  const [question, setQuestion] = useState(1)
  const [toast, setToast] = useState('')
  const [search, setSearch] = useState('')
  const [nav, setNav] = useState('Overview')
  const [showAnswers, setShowAnswers] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(!supabaseConfigured)
  const [eventId, setEventId] = useState('')
  const [dbEvent, setDbEvent] = useState<EventRow | null>(null)
  const [dbLevels, setDbLevels] = useState<LevelRow[]>([])
  const [dbQuestions, setDbQuestions] = useState<QuestionRow[]>([])
  const [dbLoading, setDbLoading] = useState(false)
  const [dbError, setDbError] = useState('')
  const live = rounds.find((round) => round.id === activeRound)!
  const visibleStudents = useMemo(() => students.filter((student) => `${student.name} ${student.team}`.toLowerCase().includes(search.toLowerCase())), [search])
  useEffect(() => {
    if (!supabase) { setAuthReady(true); return }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => { setSession(nextSession); setAuthReady(true) })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !session?.user.id) { setEventId(''); setDbEvent(null); setDbLevels([]); setDbQuestions([]); return }
    let active = true
    setDbLoading(true); setDbError('')
    loadAdminEvent(session.user.id).then((data) => {
      if (!active) return
      setEventId(data.eventId); setDbEvent(data.event as EventRow); setDbLevels(data.levels); setDbQuestions(data.questions)
    setRounds((current) => current.map((round) => {
      const level = data.levels.find((item) => item.level_number === round.id)
      const currentQuestion = data.questions.find((item) => item.id === level?.current_question_id)
      const count = data.questions.filter((item) => item.level_id === level?.id && item.is_published).length
      const state: Round['state'] = level?.status === 'live' ? 'Live' : level?.status === 'ready' ? 'Ready' : 'Locked'
      return { ...round, state, progress: currentQuestion ? `Question ${currentQuestion.position} of ${count}` : round.progress }
    }))
      setRounds((current) => current.map((round) => {
        const level = data.levels.find((item) => item.level_number === round.id)
        const currentQuestion = data.questions.find((item) => item.id === level?.current_question_id)
        const count = data.questions.filter((item) => item.level_id === level?.id && item.is_published).length
        const state: Round['state'] = level?.status === 'live' ? 'Live' : level?.status === 'ready' ? 'Ready' : 'Locked'
        return { ...round, state, progress: currentQuestion ? `Question ${currentQuestion.position} of ${count}` : round.progress }
      }))
      const liveLevel = data.levels.find((item) => item.status === 'live')
      if (liveLevel) { setActiveRound(liveLevel.level_number); const currentQuestion = data.questions.find((item) => item.id === liveLevel.current_question_id); if (currentQuestion) setQuestion(currentQuestion.position) }
    }).catch((error: Error) => { if (active) setDbError(error.message) }).finally(() => { if (active) setDbLoading(false) })
    return () => { active = false }
  }, [session?.user.id])

  function notify(message: string) {
    setToast(message)
    window.setTimeout(() => setToast(''), 2600)
  }
  function setRoundState(id: number, state: Round['state']) {
    setRounds((current) => current.map((round) => ({ ...round, state: round.id === id ? state : state === 'Live' && round.state === 'Live' ? 'Ready' : round.state })))
  }
  async function startRound(id: number) {
    if (supabase && eventId) {
      const level = dbLevels.find((item) => item.level_number === id)
      const published = dbQuestions.filter((item) => item.level_id === level?.id && item.is_published).sort((a, b) => a.position - b.position)
      if (!level) { notify('This level is not available in the event database'); return }
      if (!published.length) { notify(`Add and publish at least one question for Level ${id} first`); return }
      if (id === 2 && !dbLevels.find((item) => item.level_number === 1)?.answers_revealed_at) { notify('Reveal the Level 1 answers before opening Level 2'); return }
      const timestamp = new Date().toISOString()
      const other = dbLevels.filter((item) => item.status === 'live' && item.id !== level.id)
      for (const previous of other) await supabase.from('levels').update({ status: 'completed' }).eq('id', previous.id)
      const { error } = await supabase.from('levels').update({ status: 'live', started_at: timestamp, current_question_id: published[0].id, current_question_started_at: timestamp, answers_revealed_at: null }).eq('id', level.id)
      if (error) { notify(error.message); return }
      await refreshAdminData(); setQuestion(published[0].position)
    }
    setActiveRound(id); setRoundState(id, 'Live'); notify(`Level ${id} is now live for participants`)
  }
  async function pauseRound(id: number) {
    const level = dbLevels.find((item) => item.level_number === id)
    if (supabase && level) {
      const { error } = await supabase.from('levels').update({ status: 'ready' }).eq('id', level.id)
      if (error) { notify(error.message); return }
      await refreshAdminData()
    }
    setRoundState(id, 'Ready'); notify(`Level ${id} paused`)
  }
  async function nextQuestion() {
    if (supabase && eventId) {
      const level = dbLevels.find((item) => item.level_number === activeRound)
      const published = dbQuestions.filter((item) => item.level_id === level?.id && item.is_published).sort((a, b) => a.position - b.position)
      const index = published.findIndex((item) => item.id === level?.current_question_id)
      if (level && index >= 0 && index < published.length - 1) {
        const next = published[index + 1]
        const { error } = await supabase.from('levels').update({ current_question_id: next.id, current_question_started_at: new Date().toISOString() }).eq('id', level.id)
        if (error) { notify(error.message); return }
        setQuestion(next.position); await refreshAdminData(); notify(`Situation ${next.position} is on screen`); return
      }
      if (activeRound === 1) { setShowAnswers(true); notify('Answer key is ready to reveal'); return }
      if (level) {
        const { error } = await supabase.from('levels').update({ status: 'completed', current_question_id: null }).eq('id', level.id)
        if (error) { notify(error.message); return }
        const nextLevel = dbLevels.find((item) => item.level_number === activeRound + 1)
        if (nextLevel) await supabase.from('levels').update({ status: 'ready' }).eq('id', nextLevel.id)
        await refreshAdminData(); notify(`Level ${activeRound} completed`); return
      }
    }
    if (activeRound === 1 && question < 10) {
      setQuestion((value) => value + 1)
      setRounds((current) => current.map((round) => round.id === 1 ? { ...round, progress: `Question ${question + 1} of 10` } : round))
      notify(`Situation ${question + 1} is on screen`)
    } else if (activeRound === 1) { setShowAnswers(true); notify('Answer key and explanations are ready to reveal') }
    else notify('Submission window advanced')
  }
  async function revealAnswers() {
    if (supabase && eventId) {
      const level = dbLevels.find((item) => item.level_number === 1)
      if (!level) { notify('Level 1 is not available'); return }
      const now = new Date().toISOString()
      const { error } = await supabase.from('levels').update({ answers_revealed_at: now, status: 'completed', current_question_id: null }).eq('id', level.id)
      if (error) { notify(error.message); return }
      const levelTwo = dbLevels.find((item) => item.level_number === 2)
      if (levelTwo) await supabase.from('levels').update({ status: 'ready' }).eq('id', levelTwo.id)
      await refreshAdminData()
    }
    setShowAnswers(false); setRoundState(1, 'Locked'); if (dbLevels.find((item) => item.level_number === 2)) setRoundState(2, 'Ready'); notify('Answer key revealed to participants')
  }
  async function signIn(email: string, password: string) {
    if (!supabase) return 'Database connection is not configured.'
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error?.message ?? null
  }
  async function signOut() { if (supabase) await supabase.auth.signOut() }
  async function refreshAdminData() {
    if (!session?.user.id) return
    const data = await loadAdminEvent(session.user.id)
    setEventId(data.eventId); setDbEvent(data.event as EventRow); setDbLevels(data.levels); setDbQuestions(data.questions)
    setRounds((current) => current.map((round) => {
      const level = data.levels.find((item) => item.level_number === round.id)
      const currentQuestion = data.questions.find((item) => item.id === level?.current_question_id)
      const count = data.questions.filter((item) => item.level_id === level?.id && item.is_published).length
      const state: Round['state'] = level?.status === 'live' ? 'Live' : level?.status === 'ready' ? 'Ready' : 'Locked'
      return { ...round, state, progress: currentQuestion ? `Question ${currentQuestion.position} of ${count}` : round.progress }
    }))
  }
  if (window.location.pathname.startsWith('/join')) return <Suspense fallback={<main className="login-screen"><div className="login-loading">Opening student check-in…</div></main>}><StudentPortal /></Suspense>
  if (supabaseConfigured && !authReady) return <main className="login-screen"><div className="login-loading">Connecting securely…</div></main>
  if (supabaseConfigured && !session) return <AdminLogin onSignIn={signIn} />
  function exportResults() {
    const rows = ['Rank,Participant,Team,Status,Score', ...students.map((student, index) => `${index + 1},"${student.name}","${student.team}",${student.status},${student.score}`)]
    const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'hr-fest-results.csv'
    link.click()
    URL.revokeObjectURL(url)
    notify('Prototype results downloaded as CSV')
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(`${window.location.origin}/join/${dbEvent?.join_code ?? 'HRFEST26'}`); notify('Event link copied') }
    catch { notify('Event link: expo.peoplefirst.app/join/HRFEST26') }
  }

  const navItems = [
    { label: 'Overview', icon: LayoutDashboard }, { label: 'Participants', icon: Users },
    { label: 'Challenge rounds', icon: Zap }, { label: 'Results & rankings', icon: Flag },
  ]
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><span>p</span></div><div><strong>peoplefirst</strong><small>EXPO CONTROL</small></div><button className="icon-btn collapse" aria-label="Collapse sidebar"><MoreHorizontal size={19} /></button></div>
        <div className="workspace"><div className="workspace-icon">H</div><div className="workspace-copy"><strong>HR FEST 2026</strong><span>Event workspace</span></div><ChevronDown size={15} /></div>
        <div className="side-label">WORKSPACE</div>
        <nav>{navItems.map(({ label, icon: Icon }) => <button key={label} onClick={() => setNav(label)} className={`nav-item ${nav === label ? 'active' : ''}`}><Icon size={17} strokeWidth={1.8} /><span>{label}</span>{label === 'Participants' && <i className="nav-count">24</i>}</button>)}</nav>
        <div className="side-label tools-label">EVENT TOOLS</div>
        <button className="nav-item" onClick={() => setNav('Question library')}><BookOpen size={17} strokeWidth={1.8} /><span>Question library</span></button>
        <button className="nav-item" onClick={() => setNav('Event settings')}><Settings2 size={17} strokeWidth={1.8} /><span>Event settings</span></button>
        <div className="sidebar-spacer" />
        <div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><strong>Need a hand?</strong><p>We’re here to help your event run smoothly.</p><button onClick={() => notify('Support details will be added')}>Visit help center <ArrowRight size={14} /></button></div>
        <button className="profile"><div className="avatar admin">JD</div><span><strong>Jordan Davis</strong><small>Event administrator</small></span><MoreHorizontal size={18} className="profile-more" /></button>
      </aside>

      <main className="main-area">
        <header className="topbar"><div className="breadcrumbs"><span>HR Fest 2026</span><span className="slash">/</span><strong>{nav}</strong></div><div className="top-actions"><div className="event-status"><i /> Event in progress</div><button className="icon-btn notification" aria-label="Notifications" onClick={() => notify('You’re all caught up')}><Bell size={18} /><b /></button><div className="avatar admin small">JD</div>{session && <button className="signout-button" onClick={signOut}>Sign out</button>}</div></header>
        <div className="content" style={{ display: nav === 'Overview' ? '' : 'none' }}>
          <section className="welcome-row"><div><div className="eyebrow"><Sparkles size={14} /> THURSDAY, 12 MARCH 2026 <span className="eyebrow-dot">•</span> MUMBAI</div><h1>Good morning, Jordan <span className="wave">✳</span></h1><p className="welcome-sub">Your event is underway. Here’s what’s happening right now.</p></div><div className="welcome-actions"><button className="btn secondary" onClick={exportResults}><ArrowDownToLine size={16} /> Export results</button><button className="btn primary" onClick={copyLink}><Link2 size={16} /> Share event link</button></div></section>

          <section className="stats-grid">
            <article className="stat-card"><div className="stat-top"><span>Registered participants</span><span className="stat-icon blue-icon"><Users size={17} /></span></div><div className="stat-value">24 <small>/ 30</small></div><div className="stat-foot"><span className="trend"><Activity size={13} /> 80%</span><span>of expected participants</span><div className="mini-avatars"><i>AS</i><i>PK</i><i>+22</i></div></div><div className="stat-line"><i style={{ width: '80%' }} /></div></article>
            <article className="stat-card"><div className="stat-top"><span>Currently participating</span><span className="stat-icon green-icon"><Radio size={17} /></span></div><div className="stat-value">18</div><div className="stat-foot"><span className="live-text"><i /> 18 active now</span><span>across all 3 levels</span></div><div className="sparkline"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
            <article className="stat-card"><div className="stat-top"><span>Submissions received</span><span className="stat-icon violet-icon"><FileText size={17} /></span></div><div className="stat-value">42</div><div className="stat-foot"><span className="trend">+12</span><span>in the last 10 minutes</span></div><div className="submission-bars"><i style={{ height: '36%' }} /><i style={{ height: '60%' }} /><i style={{ height: '46%' }} /><i style={{ height: '78%' }} /><i style={{ height: '51%' }} /><i style={{ height: '90%' }} /><i style={{ height: '66%' }} /><i style={{ height: '100%' }} /><i style={{ height: '72%' }} /><i style={{ height: '83%' }} /><i style={{ height: '57%' }} /><i style={{ height: '96%' }} /><i style={{ height: '76%' }} /></div></article>
            <article className="stat-card"><div className="stat-top"><span>Average score</span><span className="stat-icon orange-icon"><ShieldCheck size={17} /></span></div><div className="stat-value">78<small>%</small></div><div className="stat-foot"><span className="trend">↑ 4.2%</span><span>compared to last round</span></div><div className="score-track"><i /></div></article>
          </section>

          <section className="section-head"><div><div className="section-kicker">LIVE CONTROL ROOM</div><h2>Challenge rounds <span className="live-pill"><i /> LIVE</span></h2><p>Move through each level at your own pace. Participants see updates instantly.</p></div><button className="text-button" onClick={() => setNav('Challenge rounds')}>View all rounds <ArrowRight size={15} /></button></section>
          <section className="round-grid">
            {rounds.map((round) => <article key={round.id} className={`round-card ${round.state === 'Live' ? 'round-live' : ''}`}>
              <div className="round-card-top"><div className={`level-icon level-${round.id}`}>{round.id === 1 ? <Zap size={18} /> : round.id === 2 ? <Search size={18} /> : <Activity size={18} />}</div><span className={`state-badge ${round.state.toLowerCase()}`}><i /> {round.state}</span><button className="icon-btn round-more" aria-label="More round options" onClick={() => notify(`Options for Level ${round.id}`)}><MoreHorizontal size={17} /></button></div>
              <div className="round-number">LEVEL 0{round.id} <span>·</span> {round.kind.toUpperCase()}</div><h3>{round.title}</h3><p className="round-subtitle">{round.subtitle}</p>
              <div className="round-meta"><span><Clock3 size={14} /> {round.duration}</span><span><FileText size={14} /> {round.id === 1 ? '10 situations' : round.id === 2 ? '6 evidence items' : 'Action plan'}</span></div>
              {round.state === 'Live' ? <div className="live-round-progress"><div className="progress-label"><span>{round.progress}</span><strong>{question * 10}%</strong></div><div className="progress-track"><i style={{ width: `${question * 10}%` }} /></div><div className="round-actions"><button className="btn primary full" onClick={nextQuestion}>{activeRound === 1 && question < 10 ? 'Show next situation' : showAnswers ? 'Answers revealed' : 'Reveal answers'} <ArrowRight size={15} /></button><button className="icon-btn pause" aria-label="Pause round" onClick={() => void pauseRound(round.id)}><span>Ⅱ</span></button></div></div> : <div className="round-ready-footer"><span>{round.state === 'Locked' ? <><LockKeyhole size={14} /> Unlock after Level 2</> : <><Check size={14} /> Ready when you are</>}</span>{round.state === 'Ready' && <button className="btn outline" onClick={() => startRound(round.id)}><Play size={14} /> Start level</button>}</div>}
            </article>)}
          </section>

          <section className="lower-grid">
            <article className="panel participants-panel"><div className="panel-head"><div><div className="section-kicker">PARTICIPANT ACTIVITY</div><h2>Recent participants <span className="muted-count">24</span></h2></div><button className="text-button" onClick={() => setNav('Participants')}>See all <ArrowRight size={14} /></button></div><div className="table-toolbar"><div className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search participants or teams" /></div><button className="filter-btn" onClick={() => notify('Showing all participant statuses')}>All statuses <ChevronDown size={14} /></button></div><div className="table-wrap"><table><thead><tr><th>PARTICIPANT / TEAM</th><th>STATUS</th><th>LAST SUBMISSION</th><th /></tr></thead><tbody>{visibleStudents.map((student) => <tr key={student.name}><td><div className="student-cell"><div className={`avatar ${student.tone}`}>{student.initials}</div><span><strong>{student.name}</strong><small>{student.team}</small></span></div></td><td><span className={`student-status ${student.status.toLowerCase()}`}><i /> {student.status}</span></td><td className="submission-time">{student.score === '—' ? 'Just now' : `Score ${student.score}`}</td><td><button className="icon-btn row-more" aria-label={`More options for ${student.name}`} onClick={() => notify(`Participant details for ${student.name}`)}><MoreHorizontal size={17} /></button></td></tr>)}</tbody></table></div><button className="mobile-view-all" onClick={() => setNav('Participants')}>View all participants <ArrowRight size={14} /></button></article>

            <article className="panel activity-panel"><div className="panel-head"><div><div className="section-kicker">EVENT FEED</div><h2>Live activity</h2></div><button className="icon-btn" aria-label="Activity options" onClick={() => notify('Activity feed options')}><MoreHorizontal size={17} /></button></div><div className="activity-list"><div className="activity-item"><div className="activity-marker marker-green"><Check size={13} /></div><div className="activity-copy"><p><strong>Meera Iyer</strong> submitted <b>Situation 1</b></p><span>Level 1 · Team Luminary</span></div><time>2m ago</time></div><div className="activity-item"><div className="activity-marker marker-blue"><Users size={13} /></div><div className="activity-copy"><p><strong>Team Catalyst</strong> joined the event</p><span>Priya Kapoor and 3 teammates</span></div><time>5m ago</time></div><div className="activity-item"><div className="activity-marker marker-violet"><FileText size={13} /></div><div className="activity-copy"><p><strong>Rohan Verma</strong> started <b>Level 1</b></p><span>The HR instinct test</span></div><time>8m ago</time></div><div className="activity-item"><div className="activity-marker marker-orange"><Copy size={13} /></div><div className="activity-copy"><p>Event link was copied</p><span>By Jordan Davis</span></div><time>12m ago</time></div></div><button className="activity-footer" onClick={() => notify('Showing the full event history')}>View event history <ArrowRight size={14} /></button></article>
          </section>
          <footer className="page-footer"><span><LockKeyhole size={13} /> Organizer view · Only you and event admins can see this page</span><span>People First <i>·</i> HR Fest 2026</span></footer>
        </div>
        {nav !== 'Overview' && <div className="content page-content">
          <section className="screen-heading">
            <div><div className="eyebrow"><Sparkles size={14} /> HR FEST 2026 · ORGANIZER WORKSPACE</div><h1>{nav}</h1><p className="welcome-sub">{nav === 'Participants' ? 'Manage registrations and monitor each participant’s progress.' : nav === 'Challenge rounds' ? 'Control the live flow of all three challenge levels.' : nav === 'Results & rankings' ? 'Review scores and prepare the event leaderboard.' : nav === 'Question library' ? 'Review the content planned for each challenge level.' : 'Update the event details participants see when they join.'}</p></div>
            {nav === 'Participants' && <button className="btn primary" onClick={copyLink}><Link2 size={15} /> Share join link</button>}
            {nav === 'Results & rankings' && <button className="btn primary" onClick={exportResults}><ArrowDownToLine size={15} /> Export CSV</button>}
            {nav === 'Question library' && !(supabaseConfigured && session) && <button className="btn primary" onClick={() => notify('Question editor becomes available after Supabase setup')}><FileText size={15} /> Add content</button>}
          </section>
          {nav === 'Participants' && <section className="panel page-panel"><div className="panel-head"><div><div className="section-kicker">EVENT REGISTRATION</div><h2>Participants <span className="muted-count">24 registered</span></h2></div><button className="filter-btn" onClick={() => notify('Showing all participant statuses')}>All statuses <ChevronDown size={14} /></button></div><div className="table-toolbar"><div className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search participants or teams" /></div></div><div className="table-wrap"><table className="wide-table"><thead><tr><th>PARTICIPANT</th><th>TEAM</th><th>STATUS</th><th>LEVEL</th><th>SCORE</th><th>LAST ACTIVE</th></tr></thead><tbody>{visibleStudents.map((student, index) => <tr key={student.name}><td><div className="student-cell"><div className={`avatar ${student.tone}`}>{student.initials}</div><span><strong>{student.name}</strong><small>{student.name.toLowerCase().replace(' ', '.')}@student.edu</small></span></div></td><td className="submission-time">{student.team}</td><td><span className={`student-status ${student.status.toLowerCase()}`}><i /> {student.status}</span></td><td className="submission-time">{index < 2 ? 'Level 1' : 'Not started'}</td><td className="submission-time">{student.score}</td><td className="submission-time">{index === 0 ? 'Just now' : `${index * 3} min ago`}</td></tr>)}</tbody></table></div><div className="page-footnote"><Users size={14} /> Prototype list; live registrations will connect when the backend is added.</div></section>}
          {nav === 'Challenge rounds' && <section className="round-list-page">{rounds.map((round) => <article className={`panel round-detail ${round.state === 'Live' ? 'selected-round' : ''}`} key={round.id}><div className={`level-icon level-${round.id}`}>{round.id === 1 ? <Zap size={18} /> : round.id === 2 ? <Search size={18} /> : <Activity size={18} />}</div><div className="round-detail-copy"><div className="round-number">LEVEL 0{round.id} · {round.kind.toUpperCase()}</div><h2>{round.title}</h2><p>{round.id === 1 ? 'Reveal ten workplace situations one by one, then reveal the answer key.' : round.id === 2 ? 'Participants investigate Alex’s file before the organizer releases secret evidence.' : 'Participants submit an initial response, receive the five-minute update, then submit a final action plan.'}</p><div className="round-meta"><span><Clock3 size={14} /> {round.duration}</span><span><FileText size={14} /> {round.progress}</span><span className={`state-badge ${round.state.toLowerCase()}`}><i /> {round.state}</span></div></div><div className="round-detail-actions">{round.state === 'Live' ? <><button className="btn primary" onClick={() => { setActiveRound(round.id); void nextQuestion() }}>{round.id === 1 ? (question >= dbQuestions.filter((item) => item.level_id === dbLevels.find((level) => level.level_number === 1)?.id && item.is_published).length ? 'Reveal answers' : 'Show next situation') : 'Advance to next step'} <ArrowRight size={14}/></button><button className="btn secondary" onClick={() => void pauseRound(round.id)}>Pause round</button><span className="control-hint">Students update automatically</span></> : <button className="btn primary" disabled={round.state === 'Locked'} onClick={() => void startRound(round.id)}><Play size={14} /> {round.state === 'Locked' ? 'Locked' : 'Start level'}</button>}</div></article>)}</section>}
          {nav === 'Results & rankings' && <><section className="stats-grid result-stats"><article className="stat-card"><div className="stat-top">Completed participants</div><div className="stat-value">12 <small>/ 24</small></div><div className="stat-foot">50% completed all rounds</div></article><article className="stat-card"><div className="stat-top">Average total score</div><div className="stat-value">78<small>%</small></div><div className="stat-foot">Across completed submissions</div></article><article className="stat-card"><div className="stat-top">Awaiting review</div><div className="stat-value">8</div><div className="stat-foot">Written responses need scoring</div></article><article className="stat-card"><div className="stat-top">Tied rankings</div><div className="stat-value">2</div><div className="stat-foot">Use the agreed tie-break rule</div></article></section><section className="panel page-panel"><div className="panel-head"><div><div className="section-kicker">PROVISIONAL LEADERBOARD</div><h2>Results & rankings</h2></div></div><div className="table-wrap"><table className="wide-table"><thead><tr><th>RANK</th><th>PARTICIPANT / TEAM</th><th>LEVEL 1</th><th>LEVEL 2</th><th>LEVEL 3</th><th>TOTAL</th><th>REVIEW</th></tr></thead><tbody>{[{...students[3],l1:92,l2:88,l3:91,total:91},{...students[1],l1:86,l2:80,l3:80,total:82},{...students[0],l1:78,l2:74,l3:0,total:76},{...students[2],l1:73,l2:0,l3:0,total:73}].map((student,index)=><tr key={student.name}><td><span className={`rank-badge rank-${index+1}`}>{String(index+1).padStart(2,'0')}</span></td><td><div className="student-cell"><div className={`avatar ${student.tone}`}>{student.initials}</div><span><strong>{student.name}</strong><small>{student.team}</small></span></div></td><td className="score-cell">{student.l1}</td><td className="score-cell">{student.l2 || '—'}</td><td className="score-cell">{student.l3 || '—'}</td><td><strong className="total-score">{student.total}%</strong></td><td><span className={`review-state ${index < 2 ? 'reviewed' : ''}`}>{index < 2 ? 'Reviewed' : 'In progress'}</span></td></tr>)}</tbody></table></div><div className="page-footnote"><ShieldCheck size={14} /> Prototype scores only; final rankings will use saved submissions and the approved rubric.</div></section></>}
          {nav === 'Question library' && (supabaseConfigured && session ? (dbLoading ? <div className="panel page-panel">Loading saved question bank…</div> : eventId ? <DatabaseQuestionManager eventId={eventId} levels={dbLevels} questions={dbQuestions} refresh={refreshAdminData} notify={notify} /> : <div className="panel page-panel form-error">Database setup issue: {dbError || 'No event is available for this admin.'}</div>) : <section className="library-grid">{[{n:'LEVEL 01',title:'The HR instinct test',icon:<Zap size={18}/>,color:'level-1',count:'10 situations',detail:'Green / Red decisions, including 2 context-dependent cases.',status:'Ready to review'},{n:'LEVEL 02',title:'The missing employee file',icon:<Search size={18}/>,color:'level-2',count:'6 evidence items',detail:'Attendance, complaint, employee statement, evaluation, policy, and emails.',status:'Case content needed'},{n:'LEVEL 03',title:'The HR emergency room',icon:<Activity size={18}/>,color:'level-3',count:'15 minute scenario',detail:'Initial action, reasoning, extra steps, measures, and the five-minute update.',status:'Scenario ready'}].map((item)=><article className="panel library-card" key={item.n}><div className={`level-icon ${item.color}`}>{item.icon}</div><div className="round-number">{item.n}</div><h2>{item.title}</h2><p>{item.detail}</p><div className="library-card-foot"><span><FileText size={14}/>{item.count}</span><button className="text-button" onClick={() => notify(`${item.title}: connect Supabase to edit content`)}>Review content <ArrowRight size={14}/></button></div><div className="page-footnote"><Check size={13}/>{item.status}</div></article>)}</section>)}
          {nav === 'Event settings' && (supabaseConfigured && session ? (dbLoading ? <div className="panel page-panel">Loading event settings…</div> : dbEvent ? <DatabaseEventSettings event={dbEvent} refresh={refreshAdminData} notify={notify} /> : <div className="panel page-panel form-error">{dbError || 'No event is available for this admin.'}</div>) : <section className="panel settings-panel"><div className="panel-head"><div><div className="section-kicker">EVENT CONFIGURATION</div><h2>Event details</h2></div><span className="state-badge ready"><i /> Demo</span></div><p className="welcome-sub">Connect Supabase to save event details and publish the join code.</p></section>)}
          <footer className="page-footer"><span><LockKeyhole size={13} /> Organizer view · Only event admins can see this</span><span>People First <i>·</i> HR Fest 2026</span></footer>
        </div>}      </main>
      {toast && <div className="toast"><div className="toast-check"><Check size={15} /></div>{toast}<button onClick={() => setToast('')} aria-label="Dismiss"><X size={15} /></button></div>}
      {showAnswers && <div className="modal-scrim" onClick={() => setShowAnswers(false)}><div className="answer-modal" onClick={(event) => event.stopPropagation()}><div className="modal-icon"><Sparkles size={20} /></div><button className="icon-btn modal-close" onClick={() => setShowAnswers(false)} aria-label="Close"><X size={18} /></button><div className="section-kicker">LEVEL 01 · ANSWER REVEAL</div><h2>Time to reveal the answers.</h2><p>Participants will now see the correct response and a short explanation for every situation.</p><div className="reveal-summary"><div><span>Situations</span><strong>10</strong></div><div><span>Tricky cases</span><strong>2</strong></div><div><span>Responses</span><strong>24</strong></div></div><div className="modal-actions"><button className="btn secondary" onClick={() => setShowAnswers(false)}>Not yet</button><button className="btn primary" onClick={() => void revealAnswers()}>Reveal answer key <ArrowRight size={15} /></button></div><div className="modal-note"><LockKeyhole size={13} /> This action is visible to participants and can’t be undone.</div></div></div>}
    </div>
  )
}














