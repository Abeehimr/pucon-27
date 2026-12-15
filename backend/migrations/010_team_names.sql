-- Apply the module team-name rule to new entries and roster corrections.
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
            AND (rules.min_semester IS NULL OR c.semester BETWEEN rules.min_semester AND rules.max_semester))
            <> cardinality(members)
    THEN RAISE EXCEPTION USING ERRCODE = 'PJ005', MESSAGE = 'Roster does not meet module rules'; END IF;
    roster := pucon_api.roster_digest(members);
    IF EXISTS (
        SELECT FROM public.registrations WHERE module_slug = item.module_slug AND id <> entry_id
            AND status IN ('pending', 'confirmed') AND (captain_id = members[1] OR roster_key = roster)
    ) THEN RAISE EXCEPTION USING ERRCODE = 'PJ006', MESSAGE = 'Captain or roster already registered'; END IF;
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
        OR (module_row.min_semester IS NOT NULL AND EXISTS (
            SELECT FROM public.participant_cards c WHERE c.id = ANY(members)
                AND (c.semester IS NULL OR c.semester NOT BETWEEN module_row.min_semester AND module_row.max_semester)
        ))
    THEN
        RAISE EXCEPTION 'Registration is not eligible for insertion';
    END IF;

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
