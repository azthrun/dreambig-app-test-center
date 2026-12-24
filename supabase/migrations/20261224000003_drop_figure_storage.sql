-- Figures are stored inline as SVG in questions.figure, so the admin RPC is not needed.
-- (The empty `exam-figures` bucket from the previous migration can be removed in the dashboard.)
drop function if exists public.mock_admin_set_figure(int, int, text);
