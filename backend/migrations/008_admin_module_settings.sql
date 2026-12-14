-- Close legacy modules that were opened before pricing became mandatory.
UPDATE public.module_settings SET is_open = false WHERE is_open AND fee_paisa IS NULL;
ALTER TABLE public.module_settings
    ADD CONSTRAINT open_requires_fee CHECK (NOT is_open OR fee_paisa IS NOT NULL),
    ADD CONSTRAINT quiz_requires_three CHECK (
        slug <> 'quiz-competition' OR (min_team_size IS NOT DISTINCT FROM 3 AND max_team_size IS NOT DISTINCT FROM 3)
    ),
    ADD CONSTRAINT junior_semester_restriction CHECK (
        slug <> 'junior-competitive-programming' OR (min_semester IS NOT DISTINCT FROM 1 AND max_semester IS NOT DISTINCT FROM 4)
    );

ALTER TABLE public.admin_audit
    DROP CONSTRAINT admin_audit_action_check,
    ADD CONSTRAINT admin_audit_action_check CHECK (
        action IN ('session_opened', 'module_settings_updated', 'discount_code_created', 'discount_code_disabled')
    ),
    ADD COLUMN resource_key text,
    ADD COLUMN before_settings jsonb,
    ADD COLUMN after_settings jsonb;

CREATE FUNCTION pucon_api.update_module_settings(
    slug_value text, opened boolean, team_min integer, team_max integer,
    semester_min integer, semester_max integer, deadline_value timestamptz, capacity integer,
    fee integer, discount_kind text, discount_value integer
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

    IF (previous.min_team_size, previous.max_team_size, previous.min_semester, previous.max_semester)
        IS DISTINCT FROM (team_min, team_max, semester_min, semester_max)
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
        min_semester = semester_min, max_semester = semester_max, deadline_at = deadline_value,
        entry_cap = capacity, fee_paisa = fee, fcit_discount_kind = discount_kind, fcit_discount_value = discount_value
    WHERE slug = slug_value RETURNING * INTO updated;
    IF previous IS DISTINCT FROM updated THEN
        INSERT INTO public.admin_audit (actor, action, resource_key, before_settings, after_settings)
        VALUES (session_user, 'module_settings_updated', slug_value, to_jsonb(previous), to_jsonb(updated));
    END IF;
END
$$;

CREATE FUNCTION pucon_api.create_discount_code(code_value text, discount_kind text, discount_value integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    created public.discount_codes%ROWTYPE;
BEGIN
    INSERT INTO public.discount_codes (code, kind, value, enabled)
    VALUES (code_value, discount_kind, discount_value, true)
    ON CONFLICT (code) DO NOTHING RETURNING * INTO created;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'This discount code already exists';
    END IF;
    INSERT INTO public.admin_audit (actor, action, resource_key, after_settings)
    VALUES (session_user, 'discount_code_created', code_value, to_jsonb(created));
END
$$;

CREATE FUNCTION pucon_api.disable_discount_code(code_value text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    previous public.discount_codes%ROWTYPE;
    disabled public.discount_codes%ROWTYPE;
BEGIN
    SELECT * INTO previous FROM public.discount_codes WHERE code = code_value FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ005', MESSAGE = 'Discount code not found';
    END IF;
    IF previous.enabled THEN
        UPDATE public.discount_codes SET enabled = false WHERE code = code_value RETURNING * INTO disabled;
        INSERT INTO public.admin_audit (actor, action, resource_key, before_settings, after_settings)
        VALUES (session_user, 'discount_code_disabled', code_value, to_jsonb(previous), to_jsonb(disabled));
    END IF;
END
$$;

REVOKE EXECUTE ON FUNCTION pucon_api.update_module_settings(text, boolean, integer, integer, integer, integer,
    timestamptz, integer, integer, text, integer), pucon_api.create_discount_code(text, text, integer),
    pucon_api.disable_discount_code(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION pucon_api.update_module_settings(text, boolean, integer, integer, integer, integer,
    timestamptz, integer, integer, text, integer), pucon_api.create_discount_code(text, text, integer),
    pucon_api.disable_discount_code(text) TO pucon_admin;

GRANT SELECT ON public.registration_modules, public.discount_codes TO pucon_admin;
