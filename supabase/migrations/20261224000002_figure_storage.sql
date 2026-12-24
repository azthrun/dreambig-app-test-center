-- Public Storage bucket for question figures. questions.figure holds either a full URL / data URL
-- or a path inside this bucket (e.g. "2026/q6.png").
insert into storage.buckets (id, name, public) values ('exam-figures', 'exam-figures', true)
on conflict (id) do nothing;

-- Admin-only helper used by tools/upload_figures.py (service_role key).
create function public.mock_admin_set_figure(p_year int, p_number int, p_figure text)
returns void language sql security definer set search_path = '' as $$
  update mock_exam.questions q set figure = p_figure
  from mock_exam.exams e where e.id = q.exam_id and e.year = p_year and q.number = p_number;
$$;
revoke all on function public.mock_admin_set_figure(int, int, text) from public, anon, authenticated;
grant execute on function public.mock_admin_set_figure(int, int, text) to service_role;
