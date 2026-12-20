ALTER TABLE public.module_settings ADD COLUMN allow_repeat_entries boolean NOT NULL DEFAULT false;

DROP INDEX public.registrations_active_captain;
DROP INDEX public.registrations_active_roster;
DROP FUNCTION pucon_api.registration_conflicts(text,bigint,bytea);

CREATE OR REPLACE VIEW public.registration_modules AS
SELECT m.slug, m.is_open, m.min_team_size, m.max_team_size, m.min_semester, m.max_semester,
       m.deadline_at, m.entry_cap, m.fee_paisa, m.fcit_discount_kind, m.fcit_discount_value,
       (SELECT count(*) FROM public.registrations r WHERE r.module_slug = m.slug
        AND r.status IN ('pending', 'confirmed')) AS active_entries,
       m.allow_non_students, m.allow_repeat_entries
FROM public.module_settings m;

DROP FUNCTION pucon_api.update_module_settings(text,boolean,integer,integer,integer,integer,timestamptz,integer,integer,text,integer,boolean);
CREATE FUNCTION pucon_api.update_module_settings(
    slug_value text, opened boolean, team_min integer, team_max integer,
    semester_min integer, semester_max integer, deadline_value timestamptz, capacity integer,
    fee integer, discount_kind text, discount_value integer, non_students boolean, repeats boolean DEFAULT NULL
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
    IF previous.allow_repeat_entries AND NOT repeats AND EXISTS (
        SELECT FROM public.registrations r JOIN public.registration_members m ON m.registration_id = r.id
        WHERE r.module_slug = slug_value AND r.status IN ('pending', 'confirmed')
        GROUP BY m.participant_id HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ006', MESSAGE = 'Active repeat entries exist';
    END IF;
    IF team_max > 100 OR (discount_kind IS NOT NULL AND (fee IS NULL
        OR (discount_kind = 'fixed' AND discount_value >= fee)
        OR (discount_kind = 'percentage' AND (fee::bigint * discount_value + 5000) / 10000 >= fee)))
    THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'Invalid team size or FCIT discount';
    END IF;

    UPDATE public.module_settings SET is_open = opened, min_team_size = team_min, max_team_size = team_max,
        allow_repeat_entries = coalesce(repeats, previous.allow_repeat_entries), allow_non_students = non_students, min_semester = semester_min, max_semester = semester_max, deadline_at = deadline_value,
        entry_cap = capacity, fee_paisa = fee, fcit_discount_kind = discount_kind, fcit_discount_value = discount_value
    WHERE slug = slug_value RETURNING * INTO updated;
    IF previous IS DISTINCT FROM updated THEN
        INSERT INTO public.admin_audit (actor, action, resource_key, before_settings, after_settings)
        VALUES (session_user, 'module_settings_updated', slug_value, to_jsonb(previous), to_jsonb(updated));
    END IF;
END
$$;

REVOKE EXECUTE ON FUNCTION pucon_api.update_module_settings(text,boolean,integer,integer,integer,integer,timestamptz,integer,integer,text,integer,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.update_module_settings(text,boolean,integer,integer,integer,integer,timestamptz,integer,integer,text,integer,boolean,boolean) TO pucon_admin;


-- Both writers already hold the module row lock. Check other active entries only.
CREATE FUNCTION pucon_api.check_module_entry(
    module_value text, repeats boolean, team text, members bigint[], current_entry uuid
)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT repeats AND EXISTS (
        SELECT FROM public.registrations r JOIN public.registration_members m ON m.registration_id = r.id
        WHERE r.module_slug = module_value AND r.status IN ('pending', 'confirmed')
          AND r.id IS DISTINCT FROM current_entry AND m.participant_id = ANY(members)
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PJ006', MESSAGE = 'Participant already registered';
    END IF;
    IF repeats AND team IS NOT NULL AND array_position(members, NULL) IS NULL AND EXISTS (
        SELECT FROM public.registrations r
        WHERE r.module_slug = module_value AND r.status IN ('pending', 'confirmed')
          AND r.id IS DISTINCT FROM current_entry AND r.roster_key = pucon_api.roster_digest(members)
          AND lower(btrim(regexp_replace(r.team_name, '[[:space:]]+', ' ', 'g')))
            = lower(btrim(regexp_replace(team, '[[:space:]]+', ' ', 'g')))
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PJ010', MESSAGE = 'Team name already registered';
    END IF;
END
$$;
REVOKE EXECUTE ON FUNCTION pucon_api.check_module_entry(text,boolean,text,bigint[],uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION pucon_api.correct_roster(entry_id uuid, team text, members bigint[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    item public.registrations%ROWTYPE;
    rules public.module_settings%ROWTYPE;
    previous_members bigint[];
    roster bytea;
BEGIN
    item := pucon_api.lock_admin_registration(entry_id);
    IF item.status = 'cancelled' THEN RAISE EXCEPTION USING ERRCODE = 'PJ002', MESSAGE = 'Entry is cancelled'; END IF;
    SELECT * INTO STRICT rules FROM public.module_settings WHERE slug = item.module_slug;
    IF rules.max_team_size > 1 AND NULLIF(btrim(team), '') IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PJ008', MESSAGE = 'Team name required for this module';
    END IF;
    IF members IS NULL OR cardinality(members) NOT BETWEEN rules.min_team_size AND rules.max_team_size
        OR (SELECT count(*) FROM public.participant_cards c WHERE c.id = ANY(members)
            AND pucon_api.eligible_semester(c.semester, rules.min_semester, rules.max_semester, rules.allow_non_students))
            <> cardinality(members)
    THEN RAISE EXCEPTION USING ERRCODE = 'PJ005', MESSAGE = 'Roster does not meet module rules'; END IF;
    roster := pucon_api.roster_digest(members);
    PERFORM pucon_api.check_module_entry(item.module_slug, rules.allow_repeat_entries, team, members, entry_id);
    SELECT array_agg(participant_id ORDER BY position) INTO previous_members
        FROM public.registration_members WHERE registration_id = entry_id;
    IF previous_members = members AND item.team_name IS NOT DISTINCT FROM team THEN RETURN; END IF;
    UPDATE public.registrations SET captain_id = members[1], roster_key = roster,
        team_name = team, review_bill = review_bill OR captain_id <> members[1] WHERE id = entry_id;
    DELETE FROM public.registration_members WHERE registration_id = entry_id;
    INSERT INTO public.registration_members (registration_id, participant_id, position)
        SELECT entry_id, member, position - 1 FROM unnest(members) WITH ORDINALITY AS m(member, position);
    INSERT INTO public.admin_audit (actor, action, resource_key, before_settings, after_settings)
    VALUES (session_user, 'roster_corrected', entry_id::text,
            jsonb_build_object('team_name', item.team_name, 'members', previous_members),
            jsonb_build_object('team_name', team, 'members', members));
END
$$;

CREATE OR REPLACE FUNCTION pucon_api.append_registration(
    registration_value uuid, slug_value text, team_value text, roster_value bytea,
    retry_key uuid, digest_value bytea, fee_value integer, saving_value integer,
    payable_value integer, source_value text, code_value text, members bigint[],
    transfer_reference_value text, transfer_key_value text, sender_value text,
    amount_value integer, receipt_value text
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    module_row public.module_settings%ROWTYPE;
    duplicate_value boolean;
BEGIN
    SELECT * INTO module_row FROM public.module_settings WHERE slug = slug_value FOR UPDATE;
    IF NOT FOUND OR NOT module_row.is_open OR module_row.fee_paisa IS DISTINCT FROM fee_value
        OR (module_row.deadline_at IS NOT NULL AND module_row.deadline_at <= clock_timestamp())
        OR cardinality(members) NOT BETWEEN module_row.min_team_size AND module_row.max_team_size
        OR (module_row.max_team_size > 1 AND NULLIF(btrim(team_value), '') IS NULL)
        OR (module_row.entry_cap IS NOT NULL AND (SELECT count(*) FROM public.registrations
            WHERE module_slug = slug_value AND status IN ('pending', 'confirmed')) >= module_row.entry_cap)
        OR EXISTS (
            SELECT FROM public.participant_cards c WHERE c.id = ANY(members)
                AND NOT pucon_api.eligible_semester(c.semester, module_row.min_semester, module_row.max_semester, module_row.allow_non_students)
        )
    THEN
        RAISE EXCEPTION 'Registration is not eligible for insertion';
    END IF;

    PERFORM pucon_api.check_module_entry(slug_value, module_row.allow_repeat_entries, team_value, members, NULL);
    PERFORM pg_advisory_xact_lock(hashtextextended('transfer:' || transfer_key_value, 0));
    SELECT EXISTS (SELECT FROM public.registration_payments p WHERE p.transfer_key = transfer_key_value AND EXISTS (
        SELECT FROM public.registrations r WHERE r.id = p.registration_id AND r.status <> 'cancelled'
    ))
        INTO duplicate_value;

    INSERT INTO public.registrations
        (id, module_slug, captain_id, team_name, roster_key, idempotency_key, request_digest,
         fee_paisa, saving_paisa, payable_paisa, discount_source, applied_code)
    VALUES (registration_value, slug_value, members[1], team_value, pucon_api.roster_digest(members), retry_key,
            digest_value, fee_value, saving_value, payable_value, source_value, code_value);
    INSERT INTO public.registration_members (registration_id, participant_id, position)
        SELECT registration_value, member, position - 1 FROM unnest(members) WITH ORDINALITY AS m(member, position);
    INSERT INTO public.registration_payments
        (registration_id, transfer_reference, transfer_key, sender_name, amount_paisa,
         amount_mismatch, duplicate_reference, receipt_reference)
    VALUES (registration_value, transfer_reference_value, transfer_key_value, sender_value,
            amount_value, amount_value <> payable_value, duplicate_value, receipt_value);
    RETURN duplicate_value;
END
$$;

-- Check the draft before payment. The final write checks again under lock.
CREATE FUNCTION pucon_api.check_entry_quote(module_value text, team text, digests bytea[])
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT pucon_api.check_module_entry(m.slug, m.allow_repeat_entries, team,
        -- Keep a NULL for each new card so a partial match cannot look like the entire team.
        ARRAY(SELECT c.id FROM unnest(digests) AS input(digest)
              LEFT JOIN public.participant_cards c ON c.id_digest = input.digest), NULL)
    FROM public.module_settings m WHERE m.slug = module_value
$$;
REVOKE EXECUTE ON FUNCTION pucon_api.check_entry_quote(text,text,bytea[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.check_entry_quote(text,text,bytea[]) TO pucon_public;
