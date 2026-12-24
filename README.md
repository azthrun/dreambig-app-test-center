# AMC 8 Mock Exam

Static React + Supabase site for practicing AMC 8 (25 questions, 40 minutes).

- Supabase project: **Kiddos**, schema `mock_exam` (see `supabase/migrations`). Tables have RLS with no anon policies; the site only calls `mock_*` RPCs. Timing and grading are server-side and the answer key never reaches the browser.
- **No exam content lives in this repo.** Questions are rows in `mock_exam.questions` (`body` and each choice's `text` are plain text with LaTeX between `$...$`, rendered with KaTeX). Optional figures are raw SVG in `questions.figure` (shown through `<img>`).
- Create an exam / questions / answer keys with SQL in the Supabase dashboard (never commit keys; the repo is public). Activate: `update mock_exam.exams set is_active = true where year = <year>;` Several can be active at once.
- Figures: `python tools/extract_figures.py exam.pdf <year> 6,11,12 > figures.sql` cuts the vector figures out of the PDF as small SVGs and prints `update` statements to run in Supabase (needs poppler + Pillow; `--out dir` also writes the .svg files).
- Teacher mode (small button on the home page): password checked on the server (bcrypt hash in `mock_exam.teacher_config`). Set/change it in the SQL editor: `select mock_exam.set_teacher_password('...');`. 5 wrong tries lock login for 10 minutes. Lists attempts 10 per page; opening one shows a read-only review with the student's answers and the key.
- Results (admin only): `select first_name, last_name, score, submitted_at from mock_exam.attempts order by started_at desc;`
- Dev: copy `.env.example` to `.env.local`, `npm i`, `npm run dev`.

## Deploy (GitHub Pages)
Settings → Pages → Source: **GitHub Actions**. Pushes to `main` run `.github/workflows/deploy.yml`. Site: https://azthrun.github.io/dreambig-app-test-center/
