import { useCallback, useEffect, useState } from 'react'
import { Tex } from './Tex'
import { Center, FontSize, Modal, useFontSize } from './ui'
import {
  type AttemptRow, type Review,
  figureSrc, teacherList, teacherLogin, teacherLogout, teacherReview,
} from './api'

const TOKEN_KEY = 'amc8.teacher' // sessionStorage: gone when the tab closes
const PAGE = 10
const STATUS = { submitted: 'Submitted', in_progress: 'In progress', expired: 'Not submitted' }

export function Teacher({ onExit }: { onExit: () => void }) {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) ?? '')
  const [review, setReview] = useState<{ id: string } | null>(null)

  const lock = () => {
    if (token) teacherLogout(token).catch(() => {})
    sessionStorage.removeItem(TOKEN_KEY)
    setToken('')
    setReview(null)
  }
  const expired = () => { sessionStorage.removeItem(TOKEN_KEY); setToken(''); setReview(null) }

  if (!token) return <Login onExit={onExit} onToken={(t) => { sessionStorage.setItem(TOKEN_KEY, t); setToken(t) }} />
  if (review) return <ReviewView token={token} id={review.id} onBack={() => setReview(null)} onExpired={expired} />
  return <List token={token} onOpen={(id) => setReview({ id })} onLock={() => { lock(); onExit() }} onExpired={expired} />
}

function Login({ onExit, onToken }: { onExit: () => void; onToken: (t: string) => void }) {
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true); setMsg('')
    try {
      const r = await teacherLogin(pw)
      if (r.ok) return onToken(r.token)
      setPw('')
      setMsg(
        r.reason === 'locked' ? `Too many wrong passwords. Try again in ${Math.ceil((r.locked_seconds ?? 600) / 60)} minute(s).`
        : r.reason === 'not_set' ? 'Teacher password has not been set yet.'
        : `Wrong password (${r.attempts_left} tries left).`)
    } catch { setMsg('Could not reach the server.') }
    setBusy(false)
  }
  return (
    <Center>
      <h1>Teacher mode</h1>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (pw) go() }}>
        <input type="password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        {msg && <p className="err">{msg}</p>}
        <button className="primary" disabled={!pw || busy}>{busy ? 'Checking…' : 'Unlock'}</button>
        <button type="button" onClick={onExit}>Back</button>
      </form>
    </Center>
  )
}

const when = (s: string) => new Date(s).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

function List(p: { token: string; onOpen: (id: string) => void; onLock: () => void; onExpired: () => void }) {
  const [page, setPage] = useState(0)
  const [data, setData] = useState<{ total: number; rows: AttemptRow[] } | null>(null)
  const [err, setErr] = useState('')
  const [size, setSize] = useFontSize()
  const { token, onExpired } = p

  const load = useCallback(async () => {
    setErr('')
    try { setData(await teacherList(token, page * PAGE, PAGE)) }
    catch (e) {
      if (/expired/.test((e as Error).message)) onExpired()
      else setErr('Could not load results.')
    }
  }, [token, page, onExpired])
  useEffect(() => { load() }, [load])

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1
  return (
    <div className="exam">
      <header>
        <span className="title">Results</span>
        <FontSize size={size} onChange={setSize} />
        <button onClick={p.onLock}>Lock</button>
      </header>
      <section className="question">
        {err && <p className="err">{err} <button onClick={load}>Retry</button></p>}
        {!data && !err && <p>Loading…</p>}
        {data && data.rows.length === 0 && <p>No attempts yet.</p>}
        <div className="stack">
          {data?.rows.map((r) => (
            <button key={r.id} className="card" onClick={() => p.onOpen(r.id)}>
              <strong>{r.first_name} {r.last_name}</strong>
              <span>{r.exam_title} · {when(r.started_at)}</span>
              <span>
                {r.status === 'submitted' ? `Score ${r.score ?? '–'} / 25` : `${r.answered} answered`} · {STATUS[r.status]}
              </span>
            </button>
          ))}
        </div>
      </section>
      <nav>
        <button disabled={page === 0} onClick={() => setPage(page - 1)}>← Newer</button>
        <span>Page {page + 1} / {pages}</span>
        <button disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Older →</button>
      </nav>
    </div>
  )
}

function ReviewView(p: { token: string; id: string; onBack: () => void; onExpired: () => void }) {
  const [r, setR] = useState<Review | null>(null)
  const [err, setErr] = useState('')
  const [idx, setIdx] = useState(0)
  const [overview, setOverview] = useState(false)
  const [size, setSize] = useFontSize()
  const { token, id, onExpired } = p

  useEffect(() => {
    teacherReview(token, id).then(setR).catch((e) => {
      if (/expired/.test((e as Error).message)) onExpired(); else setErr('Could not load this exam.')
    })
  }, [token, id, onExpired])

  if (err) return <Center><p className="err">{err}</p><button onClick={p.onBack}>Back</button></Center>
  if (!r) return <Center>Loading…</Center>
  const q = r.questions[idx]
  const mine = r.answers[q.number]
  const right = r.key[q.number]
  const mark = (n: number) => {
    const a = r.answers[n], k = r.key[n]
    return !a ? 'blank' : !k ? 'done' : a === k ? 'right' : 'wrong'
  }
  return (
    <div className="exam fixed">
      <header>
        <span className="title">{r.first_name} {r.last_name} · Q {idx + 1} / {r.questions.length}</span>
        {r.submitted && r.score != null && <span className="timer">{r.score} / 25</span>}
        <FontSize size={size} onChange={setSize} />
        <button onClick={() => setOverview(true)}>Overview</button>
        <button onClick={p.onBack}>Back</button>
      </header>

      <section className="question" key={idx}>
        <p className="qnum">Question {q.number} · {!mine ? 'No answer' : right ? (mine === right ? 'Correct' : 'Wrong') : 'Answered'}</p>
        <Tex text={q.body} />
        {q.figure && <img className="figure" src={figureSrc(q.figure)} alt={`Figure for question ${q.number}`} />}
        <div className="choices">
          {q.choices.map((c) => {
            const cls = c.label === right ? 'correct' : c.label === mine ? 'wrongpick' : ''
            return (
              <button key={c.label} className={cls + (c.label === mine ? ' mine' : '')} disabled aria-label={`${c.label}${c.label === mine ? ', student choice' : ''}${c.label === right ? ', correct answer' : ''}`}>
                <b>{c.label}</b>
                <span><Tex text={c.text} inline /></span>
                {c.label === mine && <em>Student</em>}
              </button>
            )
          })}
        </div>
      </section>

      <nav>
        <button disabled={idx === 0} onClick={() => setIdx(idx - 1)}>← Previous</button>
        <button disabled={idx === r.questions.length - 1} onClick={() => setIdx(idx + 1)}>Next →</button>
      </nav>

      {overview && (
        <Modal onClose={() => setOverview(false)} title="Overview">
          <div className="grid">
            {r.questions.map((x, i) => (
              <button key={x.number} className={mark(x.number)} onClick={() => { setIdx(i); setOverview(false) }}>
                <small>{x.number}</small><b>{r.answers[x.number] ?? '–'}</b>
              </button>
            ))}
          </div>
          <p className="legend"><i className="right" /> correct <i className="wrong" /> wrong <i className="blank" /> blank</p>
        </Modal>
      )}
    </div>
  )
}
