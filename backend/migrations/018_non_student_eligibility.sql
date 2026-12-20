ALTER TABLE public.module_settings ADD COLUMN allow_non_students boolean NOT NULL DEFAULT false;
UPDATE public.module_settings SET allow_non_students = true WHERE min_semester IS NULL;

CREATE OR REPLACE VIEW public.registration_modules AS
SELECT m.slug, m.is_open, m.min_team_size, m.max_team_size, m.min_semester, m.max_semester,
       m.deadline_at, m.entry_cap, m.fee_paisa, m.fcit_discount_kind, m.fcit_discount_value,
       (SELECT count(*) FROM public.registrations r WHERE r.module_slug = m.slug
        AND r.status IN ('pending', 'confirmed')) AS active_entries,
       m.allow_non_students
FROM public.module_settings m;
