import { useCallback, useEffect, useRef, useState } from 'react'
import { Tex } from './Tex'
import {
  type Attempt, type Exam, type Question,
  figureSrc, getAttempt, getAttemptQuestions, listExams, saveAnswers, startAttempt, submitAttempt,
} from './api'

const KEY = 'amc8.attempt'
const FS_KEY = 'amc8.fontsize'
type Size = 's' | 'm' | 'l'

function useFontSize(): [Size, (s: Size) => void] {
  const [size, set] = useState<Size>(() => (localStorage.getItem(FS_KEY) as Size) || 'm')
  useEffect(() => {
    document.documentElement.dataset.fs = size
    localStorage.setItem(FS_KEY, size)
  }, [size])
  return [size, set]
}

function FontSize({ size, onChange }: { size: Size; onChange: (s: Size) => void }) {
  return (
    <div className="fs" role="group" aria-label="Text size">
      {(['s', 'm', 'l'] as Size[]).map((x) => (
        <button key={x} className={size === x ? 'on' : ''} onClick={() => onChange(x)} aria-label={`Text size ${x}`}>
          <span style={{ fontSize: x === 's' ? '.8rem' : x === 'm' ? '1rem' : '1.25rem' }}>A</span>
        </button>
      ))}
    </div>
  )
}
type Answers = Record<string, string>

const fmt = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

export default function App() {
  const [exams, setExams] = useState<Exam[] | null>(null)
  const [picked, setPicked] = useState<Exam | null>(null)
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [error, setError] = useState('')
  const [booting, setBooting] = useState(true)

  // Resume an in-progress (or just-submitted) attempt after refresh.
  useEffect(() => {
    ;(async () => {
      try {
        const saved = localStorage.getItem(KEY)
        if (saved) {
          const a = await getAttempt(saved)
          setAttempt(a)
          if (!a.submitted) setQuestions(await getAttemptQuestions(a.attempt_id))
        } else {
          setExams(await listExams())
        }
      } catch {
        localStorage.removeItem(KEY)
        setExams(await listExams().catch(() => []))
      } finally {
        setBooting(false)
      }
    })()
  }, [])

  const begin = async (first: string, last: string) => {
    if (!picked) return
    setError('')
    try {
      const a = await startAttempt(picked.id, first, last)
      localStorage.setItem(KEY, a.attempt_id)
      setQuestions(await getAttemptQuestions(a.attempt_id))
      setAttempt(a)
    } catch {
      // Most likely someone else just started this exam (each activation allows one attempt).
      setPicked(null)
      setExams(await listExams().catch(() => []))
      setError('Sorry, that exam is no longer available.')
    }
  }

  const done = (a: Attempt) => setAttempt(a)
  const reset = () => {
    localStorage.removeItem(KEY)
    setAttempt(null); setPicked(null); setQuestions([])
    listExams().then(setExams)
  }

  if (booting) return <Center>Loading…</Center>
  if (attempt?.submitted) return <Result a={attempt} onDone={reset} />
  if (attempt) return <Exam_ attempt={attempt} questions={questions} onSubmitted={done} />
  if (picked) return <NameForm exam={picked} error={error} onBack={() => setPicked(null)} onStart={begin} />
  return (
    <Center>
      <h1>Dreambig Test Center</h1>
      {error && <p className="err">{error}</p>}
      {exams && exams.length === 0 && <p>No exam is available right now.</p>}
      <div className="stack">
        {exams?.map((e) => (
          <button key={e.id} className="card" onClick={() => setPicked(e)}>
            <strong>{e.title}</strong>
            <span>25 questions · {Math.round(e.duration_seconds / 60)} minutes</span>
          </button>
        ))}
      </div>
    </Center>
  )
}

function Center({ children }: { children: React.ReactNode }) {
  const [size, setSize] = useFontSize()
  return (
    <main className="center">
      <div className="fs-top"><FontSize size={size} onChange={setSize} /></div>
      {children}
    </main>
  )
}

function NameForm(p: {
  exam: Exam; error: string; onBack: () => void; onStart: (f: string, l: string) => void
}) {
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const ok = first.trim() && last.trim()
  return (
    <Center>
      <h1>{p.exam.title}</h1>
      <p>25 questions · {Math.round(p.exam.duration_seconds / 60)} minutes. The timer starts when you press Start.</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ok) p.onStart(first, last) }}>
        <input placeholder="First name" value={first} onChange={(e) => setFirst(e.target.value)} autoFocus />
        <input placeholder="Last name" value={last} onChange={(e) => setLast(e.target.value)} />
        {p.error && <p className="err">{p.error}</p>}
        <button className="primary" disabled={!ok}>Start Exam</button>
        <button type="button" onClick={p.onBack}>Back</button>
      </form>
    </Center>
  )
}

function Exam_(p: { attempt: Attempt; questions: Question[]; onSubmitted: (a: Attempt) => void }) {
  const { attempt, questions } = p
  const [answers, setAnswers] = useState<Answers>(attempt.answers ?? {})
  const [idx, setIdx] = useState(0)
  const [overview, setOverview] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [size, setSize] = useFontSize()
  const [left, setLeft] = useState(attempt.seconds_left)
  const deadline = useRef(Date.now() + attempt.seconds_left * 1000)
  const answersRef = useRef(answers)
  answersRef.current = answers
  const submitting = useRef(false)

  const submit = useCallback(async () => {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    for (let i = 0; i < 5; i++) {
      try {
        p.onSubmitted(await submitAttempt(attempt.attempt_id, answersRef.current))
        return
      } catch {
        await new Promise((r) => setTimeout(r, 1500))
      }
    }
    submitting.current = false
    setBusy(false)
  }, [attempt.attempt_id, p])

  useEffect(() => {
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((deadline.current - Date.now()) / 1000))
      setLeft(s)
      if (s === 0) submit()
    }, 500)
    return () => clearInterval(t)
  }, [submit])

  // Autosave to the server (debounced); local state is the source while the page is open.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => saveAnswers(attempt.attempt_id, answers).catch(() => {}), 600)
    return () => clearTimeout(t)
  }, [answers, attempt.attempt_id])

  const q = questions[idx]
  const choose = (label: string) =>
    setAnswers((a) => {
      const n = { ...a }
      if (n[q.number] === label) delete n[q.number]
      else n[q.number] = label
      return n
    })
  const unanswered = questions.length - questions.filter((x) => answers[x.number]).length

  return (
    <div className="exam">
      <header>
        <span className="title">Q {idx + 1} / {questions.length}</span>
        <span className={'timer' + (left <= 300 ? ' low' : '')}>{fmt(left)}</span>
        <FontSize size={size} onChange={setSize} />
        <button onClick={() => setOverview(true)}>Overview</button>
        <button className="primary" onClick={() => setConfirm(true)}>Submit</button>
      </header>

      <section className="question">
        <p className="qnum">Question {q.number}</p>
        <Tex text={q.body} />
        {q.figure && <img className="figure" src={figureSrc(q.figure)} alt={`Figure for question ${q.number}`} />}
        <div className="choices">
          {q.choices.map((c) => (
            <button
              key={c.label}
              className={answers[q.number] === c.label ? 'sel' : ''}
              onClick={() => choose(c.label)}
            >
              <b>{c.label}</b>
              <span><Tex text={c.text} inline /></span>
            </button>
          ))}
        </div>
      </section>

      <nav>
        <button disabled={idx === 0} onClick={() => setIdx(idx - 1)}>← Previous</button>
        <button disabled={idx === questions.length - 1} onClick={() => setIdx(idx + 1)}>Next →</button>
      </nav>

      {overview && (
        <Modal onClose={() => setOverview(false)} title="Overview">
          <div className="grid">
            {questions.map((x, i) => (
              <button key={x.number} className={answers[x.number] ? 'done' : ''}
                onClick={() => { setIdx(i); setOverview(false) }}>
                <small>{x.number}</small><b>{answers[x.number] ?? '–'}</b>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal onClose={() => setConfirm(false)} title="Submit exam?">
          <p>{unanswered > 0 ? `${unanswered} question(s) are unanswered.` : 'All questions answered.'} You cannot change answers after submitting.</p>
          <div className="row">
            <button onClick={() => setConfirm(false)}>Keep working</button>
            <button className="primary" disabled={busy} onClick={submit}>{busy ? 'Submitting…' : 'Submit'}</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Modal(p: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="backdrop" onClick={p.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{p.title}</h2>
        {p.children}
      </div>
    </div>
  )
}

function Result({ a, onDone }: { a: Attempt; onDone: () => void }) {
  return (
    <Center>
      <h1>Submitted</h1>
      {a.score != null
        ? <p className="score">{a.score} <span>/ 25</span></p>
        : <p>Your answers were recorded.</p>}
      <p>Results can only be viewed again by the teacher.</p>
      <button className="primary" onClick={onDone}>Done</button>
    </Center>
  )
}
