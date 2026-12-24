-- AMC 8 mock exam schema. Answer keys are never readable by anon; grading happens in RPCs.
create schema if not exists mock_exam;

create table mock_exam.exams (
  id uuid primary key default gen_random_uuid(),
  year int not null unique,
  title text not null,
  is_active boolean not null default false,
  duration_seconds int not null default 2400,
  created_at timestamptz not null default now()
);

create table mock_exam.questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references mock_exam.exams(id) on delete cascade,
  number int not null check (number between 1 and 25),
  body text not null,                 -- text with optional $LaTeX$
  image_url text,                     -- optional diagram (Supabase Storage public URL)
  choices jsonb not null,             -- [{"label":"A","text":"18"}, ...]
  unique (exam_id, number)
);

create table mock_exam.answer_keys (
  exam_id uuid not null references mock_exam.exams(id) on delete cascade,
  number int not null check (number between 1 and 25),
  answer char(1) not null check (answer in ('A','B','C','D','E')),
  primary key (exam_id, number)
);

create table mock_exam.attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references mock_exam.exams(id),
  first_name text not null check (length(trim(first_name)) between 1 and 60),
  last_name text not null check (length(trim(last_name)) between 1 and 60),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  answers jsonb not null default '{}'::jsonb,   -- {"1":"A","7":"C"}
  score int
);

alter table mock_exam.exams enable row level security;
alter table mock_exam.questions enable row level security;
alter table mock_exam.answer_keys enable row level security;
alter table mock_exam.attempts enable row level security;

-- No direct anon access to any table (no policies). Everything goes through the RPCs below.

create function public.mock_list_exams()
returns table(id uuid, year int, title text, duration_seconds int)
language sql security definer set search_path = '' stable as $$
  select id, year, title, duration_seconds from mock_exam.exams where is_active order by year desc;
$$;

create function public.mock_get_questions(p_exam uuid)
returns table(number int, body text, image_url text, choices jsonb)
language sql security definer set search_path = '' stable as $$
  select q.number, q.body, q.image_url, q.choices from mock_exam.questions q
  join mock_exam.exams e on e.id = q.exam_id where e.id = p_exam and e.is_active order by q.number;
$$;

-- Start an attempt. The returned id is the (unguessable) capability for later calls.
create function public.mock_start_attempt(p_exam uuid, p_first text, p_last text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a mock_exam.attempts;
begin
  if not exists (select 1 from mock_exam.exams where id = p_exam and is_active) then
    raise exception 'exam not active';
  end if;
  insert into mock_exam.attempts(exam_id, first_name, last_name)
  values (p_exam, trim(p_first), trim(p_last)) returning * into a;
  return public.mock_get_attempt(a.id);
end $$;

create function public.mock_get_attempt(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a mock_exam.attempts; d int;
begin
  select * into a from mock_exam.attempts where id = p_attempt;
  if not found then raise exception 'attempt not found'; end if;
  select duration_seconds into d from mock_exam.exams where id = a.exam_id;
  return jsonb_build_object(
    'attempt_id', a.id, 'exam_id', a.exam_id, 'answers', a.answers,
    'submitted', a.submitted_at is not null, 'score', a.score,
    'seconds_left', greatest(0, d - extract(epoch from (now() - a.started_at))::int),
    'duration_seconds', d);
end $$;

-- Save in-progress answers (ignored once submitted or after time is up + 15s grace).
create function public.mock_save_answers(p_attempt uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a mock_exam.attempts; d int;
begin
  select * into a from mock_exam.attempts where id = p_attempt;
  if not found then raise exception 'attempt not found'; end if;
  select duration_seconds into d from mock_exam.exams where id = a.exam_id;
  if a.submitted_at is null and now() <= a.started_at + make_interval(secs => d + 15) then
    update mock_exam.attempts set answers = p_answers where id = p_attempt;
  end if;
  return public.mock_get_attempt(p_attempt);
end $$;

-- Submit (blank answers allowed). Idempotent. Late submits (>15s past deadline) use last saved answers.
create function public.mock_submit_attempt(p_attempt uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a mock_exam.attempts; d int; s int; keys int;
begin
  select * into a from mock_exam.attempts where id = p_attempt for update;
  if not found then raise exception 'attempt not found'; end if;
  if a.submitted_at is null then
    select duration_seconds into d from mock_exam.exams where id = a.exam_id;
    if now() <= a.started_at + make_interval(secs => d + 15) and p_answers is not null then
      a.answers := p_answers;
    end if;
    select count(*), count(*) filter (where a.answers ->> k.number::text = k.answer)
      into keys, s from mock_exam.answer_keys k where k.exam_id = a.exam_id;
    update mock_exam.attempts
      set answers = a.answers, submitted_at = now(), score = case when keys = 0 then null else s end
      where id = p_attempt;
  end if;
  return public.mock_get_attempt(p_attempt);
end $$;

revoke all on function public.mock_list_exams, public.mock_get_questions, public.mock_start_attempt, public.mock_get_attempt, public.mock_save_answers, public.mock_submit_attempt from public;
grant execute on function public.mock_list_exams, public.mock_get_questions, public.mock_start_attempt, public.mock_get_attempt, public.mock_save_answers, public.mock_submit_attempt to anon;
