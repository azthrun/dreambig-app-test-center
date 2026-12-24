-- Questions are stored as text (LaTeX between $...$) plus an optional figure (PNG data URL) in the database.
alter table mock_exam.questions drop column image_url;
alter table mock_exam.questions add column figure text;
comment on column mock_exam.questions.body is 'Question stem; LaTeX between $...$ (inline) or $$...$$ (display); \n = line break';
comment on column mock_exam.questions.choices is '[{"label":"A","text":"$\frac12$"}, ...]';
comment on column mock_exam.questions.figure is 'Optional figure as a data:image/png;base64,... URL';

drop function public.mock_get_questions(uuid);
create function public.mock_get_questions(p_exam uuid)
returns table(number int, body text, figure text, choices jsonb)
language sql security definer set search_path = '' stable as $$
  select q.number, q.body, q.figure, q.choices from mock_exam.questions q
  join mock_exam.exams e on e.id = q.exam_id where e.id = p_exam and e.is_active order by q.number;
$$;
revoke all on function public.mock_get_questions(uuid) from public;
grant execute on function public.mock_get_questions(uuid) to anon;
