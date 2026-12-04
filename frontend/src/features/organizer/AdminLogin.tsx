import { useState } from 'react'
import { LoaderCircle, LockKeyhole, LogIn, Sparkles } from 'lucide-react'

type Props = { onSignIn: (email: string, password: string) => Promise<string | null> }
export default function AdminLogin({ onSignIn }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try { const message = await onSignIn(email, password); if (message) setError(message) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not sign in.') }
    finally { setBusy(false) }
  }
  return <main className="login-screen"><section className="login-card"><div className="brand-mark login-mark"><span>p</span></div><div className="section-kicker">PEOPLEFIRST · EVENT CONTROL</div><h1>Welcome back</h1><p>Sign in to manage questions, answer keys, and event results.</p><form onSubmit={submit}><label>Email address<input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Password<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <div className="form-error">{error}</div>}<button className="btn primary login-submit" disabled={busy}>{busy ? <LoaderCircle size={15} className="loading-spinner"/> : <LogIn size={15}/>} {busy ? 'Signing in…' : 'Sign in'}</button></form><div className="login-note"><LockKeyhole size={14}/> Admin accounts are created by the project owner.</div></section><div className="login-caption"><Sparkles size={13}/> HR Fest 2026 · Secure organizer access</div></main>
}
