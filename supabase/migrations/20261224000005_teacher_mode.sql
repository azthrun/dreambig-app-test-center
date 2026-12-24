-- Teacher mode: password-protected, read-only review of attempts. All checks run on the server.
-- The password hash lives only in the database; set it from the SQL editor:
--   select mock_exam.set_teacher_password('...');
create table mock_exam.teacher_config (
  id int primary key default 1 check (id = 1),
  password_hash text,
  failed_count int not null default 0,
  locked_until timestamptz
);
insert into mock_exam.teacher_config(id) values (1);

create table mock_exam.teacher_sessions (
  token_hash text primary key,
  expires_at timestamptz not null
);
alter table mock_exam.teacher_config enable row level security;
alter table mock_exam.teacher_sessions enable row level security;

create function mock_exam.set_teacher_password(p_password text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if length(coalesce(p_password, '')) < 6 then raise exception 'password too short (min 6)'; end if;
  update mock_exam.teacher_config
    set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf')), failed_count = 0, locked_until = null
    where id = 1;
  delete from mock_exam.teacher_sessions;   -- changing the password signs everyone out
end $$;
revoke all on function mock_exam.set_teacher_password(text) from public, anon, authenticated;

create function mock_exam.assert_teacher(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_token is null or not exists (
    select 1 from mock_exam.teacher_sessions
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and expires_at > now()
  ) then
    raise exception 'teacher session expired';
  end if;
end $$;
revoke all on function mock_exam.assert_teacher(text) from public, anon, authenticated;

-- 5 wrong passwords in a row lock teacher login (for everyone) for 10 minutes. Returns jsonb instead of
-- raising on a wrong password, so the failure counter is committed.
create function public.mock_teacher_login(p_password text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c mock_exam.teacher_config; t text;
begin
  select * into c from mock_exam.teacher_config where id = 1 for update;
  if c.password_hash is null then return jsonb_build_object('ok', false, 'reason', 'not_set'); end if;
  if c.locked_until is not null and c.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked',
      'locked_seconds', ceil(extract(epoch from (c.locked_until - now())))::int);
  end if;
  if extensions.crypt(coalesce(p_password, ''), c.password_hash) = c.password_hash then
    update mock_exam.teacher_config set failed_count = 0, locked_until = null where id = 1;
    delete from mock_exam.teacher_sessions where expires_at <= now();
    t := encode(extensions.gen_random_bytes(32), 'hex');
    insert into mock_exam.teacher_sessions values (encode(extensions.digest(t, 'sha256'), 'hex'), now() + interval '2 hours');
    return jsonb_build_object('ok', true, 'token', t);
  end if;
  if c.failed_count + 1 >= 5 then
    update mock_exam.teacher_config set failed_count = 0, locked_until = now() + interval '10 minutes' where id = 1;
    return jsonb_build_object('ok', false, 'reason', 'locked', 'locked_seconds', 600);
  end if;
  update mock_exam.teacher_config set failed_count = failed_count + 1 where id = 1;
  return jsonb_build_object('ok', false, 'reason', 'wrong', 'attempts_left', 4 - c.failed_count);
end $$;

create function public.mock_teacher_logout(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from mock_exam.teacher_sessions where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
$$;

-- Newest first, one page at a time. Read-only.
create function public.mock_teacher_list_attempts(p_token text, p_limit int default 10, p_offset int default 0)
returns jsonb language plpgsql security definer set search_path = '' stable as $$
begin
  perform mock_exam.assert_teacher(p_token);
  return jsonb_build_object(
    'total', (select count(*) from mock_exam.attempts),
    'rows', coalesce((
      select jsonb_agg(r) from (
        select a.id, a.first_name, a.last_name, e.title as exam_title, a.started_at, a.submitted_at, a.score,
          (select count(*) from jsonb_object_keys(a.answers))::int as answered,
          case when a.submitted_at is not null then 'submitted'
               when now() > a.started_at + make_interval(secs => e.duration_seconds + 15) then 'expired'
               else 'in_progress' end as status
        from mock_exam.attempts a join mock_exam.exams e on e.id = a.exam_id
        order by a.started_at desc, a.id
        limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)
      ) r), '[]'::jsonb));
end $$;

-- Everything the review screen needs: student answers, questions and the answer key. Never writes.
create function public.mock_teacher_get_review(p_token text, p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = '' stable as $$
declare a mock_exam.attempts; e mock_exam.exams;
begin
  perform mock_exam.assert_teacher(p_token);
  select * into a from mock_exam.attempts where id = p_attempt;
  if not found then raise exception 'attempt not found'; end if;
  select * into e from mock_exam.exams where id = a.exam_id;
  return jsonb_build_object(
    'first_name', a.first_name, 'last_name', a.last_name, 'exam_title', e.title,
    'score', a.score, 'submitted', a.submitted_at is not null, 'answers', a.answers,
    'key', coalesce((select jsonb_object_agg(k.number::text, k.answer) from mock_exam.answer_keys k where k.exam_id = a.exam_id), '{}'::jsonb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('number', q.number, 'body', q.body, 'figure', q.figure, 'choices', q.choices) order by q.number)
                           from mock_exam.questions q where q.exam_id = a.exam_id), '[]'::jsonb));
end $$;

revoke all on function public.mock_teacher_login(text), public.mock_teacher_logout(text),
  public.mock_teacher_list_attempts(text, int, int), public.mock_teacher_get_review(text, uuid) from public;
grant execute on function public.mock_teacher_login(text), public.mock_teacher_logout(text),
  public.mock_teacher_list_attempts(text, int, int), public.mock_teacher_get_review(text, uuid) to anon;
