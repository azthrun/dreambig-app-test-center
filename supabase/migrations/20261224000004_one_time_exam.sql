-- Each activation is good for exactly one attempt: starting an exam atomically deactivates it,
-- so it disappears from the list and nobody else can start it. Re-activate it to allow one more attempt.
create or replace function public.mock_start_attempt(p_exam uuid, p_first text, p_last text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a mock_exam.attempts; taken uuid;
begin
  update mock_exam.exams set is_active = false where id = p_exam and is_active returning id into taken;
  if taken is null then
    raise exception 'exam not available';
  end if;
  insert into mock_exam.attempts(exam_id, first_name, last_name)
  values (p_exam, trim(p_first), trim(p_last)) returning * into a;
  return public.mock_get_attempt(a.id);
end $$;

-- Questions for a running attempt (the exam is already inactive by then, so the attempt id is the ticket).
create function public.mock_get_attempt_questions(p_attempt uuid)
returns table(number int, body text, figure text, choices jsonb)
language sql security definer set search_path = '' stable as $$
  select q.number, q.body, q.figure, q.choices
  from mock_exam.attempts a join mock_exam.questions q on q.exam_id = a.exam_id
  where a.id = p_attempt and a.submitted_at is null order by q.number;
$$;
revoke all on function public.mock_get_attempt_questions(uuid) from public;
grant execute on function public.mock_get_attempt_questions(uuid) to anon;

-- Transition only: keep the old one-argument call working for the already deployed site while an
-- attempt is running. Dropped by the next migration once the new site is live.
create or replace function public.mock_get_questions(p_exam uuid)
returns table(number int, body text, figure text, choices jsonb)
language sql security definer set search_path = '' stable as $$
  select q.number, q.body, q.figure, q.choices from mock_exam.questions q
  join mock_exam.exams e on e.id = q.exam_id
  where e.id = p_exam and (e.is_active or exists (
    select 1 from mock_exam.attempts a where a.exam_id = e.id and a.submitted_at is null
      and a.started_at > now() - make_interval(secs => e.duration_seconds + 60)))
  order by q.number;
$$;
