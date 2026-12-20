-- Widen the original Quiz range without changing other organizer settings.
UPDATE public.module_settings
SET min_team_size = 1
WHERE slug = 'quiz-competition' AND min_team_size = 3 AND max_team_size = 3;
