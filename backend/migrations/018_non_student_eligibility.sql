ALTER TABLE public.module_settings ADD COLUMN allow_non_students boolean NOT NULL DEFAULT false;
UPDATE public.module_settings SET allow_non_students = true WHERE min_semester IS NULL;

CREATE OR REPLACE VIEW public.registration_modules AS
SELECT m.slug, m.is_open, m.min_team_size, m.max_team_size, m.min_semester, m.max_semester,
       m.deadline_at, m.entry_cap, m.fee_paisa, m.fcit_discount_kind, m.fcit_discount_value,
       (SELECT count(*) FROM public.registrations r WHERE r.module_slug = m.slug
        AND r.status IN ('pending', 'confirmed')) AS active_entries,
       m.allow_non_students
FROM public.module_settings m;

DROP FUNCTION pucon_api.update_module_settings(text,boolean,integer,integer,integer,integer,timestamptz,integer,integer,text,integer);
CREATE FUNCTION pucon_api.update_module_settings(
    slug_value text, opened boolean, team_min integer, team_max integer,
    semester_min integer, semester_max integer, deadline_value timestamptz, capacity integer,
    fee integer, discount_kind text, discount_value integer, non_students boolean
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    previous public.module_settings%ROWTYPE;
    updated public.module_settings%ROWTYPE;
BEGIN
    SELECT * INTO previous FROM public.module_settings WHERE slug = slug_value FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'Module not found';
    END IF;

    IF (previous.min_team_size, previous.max_team_size, previous.min_semester, previous.max_semester, previous.allow_non_students)
        IS DISTINCT FROM (team_min, team_max, semester_min, semester_max, non_students)
        AND EXISTS (SELECT FROM public.registrations WHERE module_slug = slug_value AND status IN ('pending', 'confirmed'))
    THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'Roster rules are locked while active entries exist';
    END IF;
    IF team_max > 100 OR (discount_kind IS NOT NULL AND (fee IS NULL
        OR (discount_kind = 'fixed' AND discount_value >= fee)
        OR (discount_kind = 'percentage' AND (fee::bigint * discount_value + 5000) / 10000 >= fee)))
    THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'Invalid team size or FCIT discount';
    END IF;

    UPDATE public.module_settings SET is_open = opened, min_team_size = team_min, max_team_size = team_max,
        allow_non_students = non_students, min_semester = semester_min, max_semester = semester_max, deadline_at = deadline_value,
        entry_cap = capacity, fee_paisa = fee, fcit_discount_kind = discount_kind, fcit_discount_value = discount_value
    WHERE slug = slug_value RETURNING * INTO updated;
    IF previous IS DISTINCT FROM updated THEN
        INSERT INTO public.admin_audit (actor, action, resource_key, before_settings, after_settings)
        VALUES (session_user, 'module_settings_updated', slug_value, to_jsonb(previous), to_jsonb(updated));
    END IF;
END
$$;

REVOKE EXECUTE ON FUNCTION pucon_api.update_module_settings(text,boolean,integer,integer,integer,integer,timestamptz,integer,integer,text,integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.update_module_settings(text,boolean,integer,integer,integer,integer,timestamptz,integer,integer,text,integer,boolean) TO pucon_admin;
