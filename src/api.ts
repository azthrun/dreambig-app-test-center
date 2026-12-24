import { createClient } from '@supabase/supabase-js'

const sb = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
)

export type Exam = { id: string; year: number; title: string; duration_seconds: number; allow_view_only: boolean }
export type Question = { number: number; body: string; figure: string | null; choices: { label: string; text: string }[] }
export type Attempt = {
  attempt_id: string
  exam_id: string
  answers: Record<string, string>
  submitted: boolean
  score: number | null
  seconds_left: number
  duration_seconds: number
}

async function rpc<T>(fn: string, args?: object): Promise<T> {
  const { data, error } = await sb.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

export const listExams = () => rpc<Exam[]>('mock_list_exams')
export const getAttemptQuestions = (attempt: string) =>
  rpc<Question[]>('mock_get_attempt_questions', { p_attempt: attempt })
export const getViewQuestions = (exam: string) =>
  rpc<Question[]>('mock_get_view_questions', { p_exam: exam })
export const startAttempt = (exam: string, first: string, last: string) =>
  rpc<Attempt>('mock_start_attempt', { p_exam: exam, p_first: first, p_last: last })
export const getAttempt = (id: string) => rpc<Attempt>('mock_get_attempt', { p_attempt: id })
export const saveAnswers = (id: string, answers: Record<string, string>) =>
  rpc<Attempt>('mock_save_answers', { p_attempt: id, p_answers: answers })
export const submitAttempt = (id: string, answers: Record<string, string>) =>
  rpc<Attempt>('mock_submit_attempt', { p_attempt: id, p_answers: answers })

/** questions.figure holds raw SVG markup (or a data/http image URL). It is shown through <img>, never injected as HTML. */
export const figureSrc = (f: string) =>
  f.trimStart().startsWith('<svg') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(f)}` : f

// ---- Teacher mode (password is checked on the server; the token is kept per tab only) ----
export type LoginResult =
  | { ok: true; token: string }
  | { ok: false; reason: 'wrong' | 'locked' | 'not_set'; locked_seconds?: number; attempts_left?: number }
export type AttemptRow = {
  id: string; first_name: string; last_name: string; exam_title: string
  started_at: string; submitted_at: string | null; score: number | null; answered: number
  status: 'submitted' | 'in_progress' | 'expired'
}
export type Review = {
  first_name: string; last_name: string; exam_title: string; score: number | null; submitted: boolean
  answers: Record<string, string>; key: Record<string, string>; questions: Question[]
}
export const teacherLogin = (password: string) => rpc<LoginResult>('mock_teacher_login', { p_password: password })
export const teacherLogout = (token: string) => rpc<null>('mock_teacher_logout', { p_token: token })
export const teacherList = (token: string, offset: number, limit = 10) =>
  rpc<{ total: number; rows: AttemptRow[] }>('mock_teacher_list_attempts', { p_token: token, p_limit: limit, p_offset: offset })
export const teacherReview = (token: string, attempt: string) =>
  rpc<Review>('mock_teacher_get_review', { p_token: token, p_attempt: attempt })
