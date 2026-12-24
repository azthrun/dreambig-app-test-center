-- View Only: an exam can allow people to open it read-only (no timer, no name, no attempt, no answers, no key).
alter table mock_exam.exams add column allow_view_only boolean not null default false;

-- Extra column; the already deployed site ignores it.
drop function public.mock_list_exams();
create function public.mock_list_exams()
returns table(id uuid, year int, title text, duration_seconds int, allow_view_only boolean)
language sql security definer set search_path = '' stable as $$
  select id, year, title, duration_seconds, allow_view_only from mock_exam.exams where is_active order by year desc;
$$;
revoke all on function public.mock_list_exams() from public;
grant execute on function public.mock_list_exams() to anon;

-- Questions for read-only viewing. Enforced here: the exam must be active AND allow View Only.
-- Once someone starts the exam it is deactivated, so this stops returning anything.
create function public.mock_get_view_questions(p_exam uuid)
returns table(number int, body text, figure text, choices jsonb)
language sql security definer set search_path = '' stable as $$
  select q.number, q.body, q.figure, q.choices
  from mock_exam.questions q join mock_exam.exams e on e.id = q.exam_id
  where e.id = p_exam and e.is_active and e.allow_view_only order by q.number;
$$;
revoke all on function public.mock_get_view_questions(uuid) from public;
grant execute on function public.mock_get_view_questions(uuid) to anon;
