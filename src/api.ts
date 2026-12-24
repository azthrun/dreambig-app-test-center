import { createClient } from '@supabase/supabase-js'

const sb = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
)

export type Exam = { id: string; year: number; title: string; duration_seconds: number }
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
