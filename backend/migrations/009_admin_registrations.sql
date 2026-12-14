ALTER TABLE public.registrations ADD COLUMN review_bill boolean NOT NULL DEFAULT false;

ALTER TABLE public.admin_audit DROP CONSTRAINT admin_audit_action_check,
    ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
        'session_opened', 'module_settings_updated', 'discount_code_created', 'discount_code_disabled',
        'participant_corrected', 'roster_corrected', 'payment_corrected',
        'payment_confirmed', 'payment_reversed', 'registration_cancelled'
    ));

CREATE FUNCTION pucon_api.roster_digest(members bigint[])
RETURNS bytea LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT public.digest(string_agg(member::text, ',' ORDER BY member), 'sha256')
    FROM unnest(members) AS m(member)
$$;

-- Existing active keys remain unique because every existing roster has unique members.
UPDATE public.registrations r SET roster_key = pucon_api.roster_digest(
    ARRAY(SELECT m.participant_id FROM public.registration_members m WHERE m.registration_id = r.id)
);

CREATE FUNCTION pucon_api.normalize_transfer(reference_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT lower(regexp_replace(reference_value, '[[:space:]]+', '', 'g'))
$$;

REVOKE EXECUTE ON FUNCTION pucon_api.normalize_transfer(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.normalize_transfer(text) TO pucon_public;
UPDATE public.registration_payments SET transfer_key = pucon_api.normalize_transfer(transfer_reference);

CREATE OR REPLACE VIEW public.registration_payment_review AS
SELECT p.*, EXISTS (
    SELECT FROM public.registration_payments other
    JOIN public.registrations active ON active.id = other.registration_id
    WHERE other.transfer_key = p.transfer_key AND other.registration_id <> p.registration_id
        AND active.status <> 'cancelled'
) AS reference_reused
FROM public.registration_payments p;

CREATE VIEW public.admin_cards AS
SELECT id, full_name, email, phone, semester, institution, degree FROM public.participant_cards;

CREATE VIEW public.admin_registration_details AS
SELECT r.id, r.module_slug, r.captain_id, r.team_name, r.status, r.created_at, r.fee_paisa,
       r.saving_paisa, r.payable_paisa, r.discount_source, r.applied_code, r.review_bill,
       p.amount_paisa, p.transfer_reference, p.sender_name, p.amount_mismatch,
       p.reference_reused, p.receipt_reference,
       EXISTS (
           SELECT FROM public.registration_members m
           JOIN public.participant_cards c ON c.id = m.participant_id
           JOIN public.module_settings ms ON ms.slug = r.module_slug
           WHERE m.registration_id = r.id AND ms.min_semester IS NOT NULL
             AND (c.semester IS NULL OR c.semester NOT BETWEEN ms.min_semester AND ms.max_semester)
       ) AS roster_ineligible
FROM public.registrations r JOIN public.registration_payment_review p ON p.registration_id = r.id;

CREATE VIEW public.admin_registration_members AS
SELECT m.registration_id, m.position, c.*
FROM public.registration_members m JOIN public.admin_cards c ON c.id = m.participant_id;

-- Lock order matches public submission: module before registration and transfer.
CREATE FUNCTION pucon_api.lock_admin_registration(entry_id uuid)
RETURNS public.registrations LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE item public.registrations%ROWTYPE;
BEGIN
    PERFORM 1 FROM public.module_settings WHERE slug = (
        SELECT module_slug FROM public.registrations WHERE id = entry_id
    ) FOR UPDATE;
    SELECT * INTO item FROM public.registrations WHERE id = entry_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'PJ001', MESSAGE = 'Registration not found'; END IF;
    RETURN item;
END
$$;

CREATE FUNCTION pucon_api.correct_payment(entry_id uuid, reference_value text, sender text, paid integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    item public.registrations%ROWTYPE;
    previous public.registration_payments%ROWTYPE;
    changed public.registration_payments%ROWTYPE;
    next_key text := pucon_api.normalize_transfer(reference_value);
    transfer_lock text;
BEGIN
    item := pucon_api.lock_admin_registration(entry_id);
    IF item.status = 'cancelled' THEN RAISE EXCEPTION USING ERRCODE = 'PJ002', MESSAGE = 'Entry is cancelled'; END IF;
    SELECT * INTO STRICT previous FROM public.registration_payments WHERE registration_id = entry_id;
    FOR transfer_lock IN SELECT DISTINCT key_value FROM unnest(ARRAY[previous.transfer_key, next_key]) AS keys(key_value) ORDER BY key_value
    LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended('transfer:' || transfer_lock, 0));
    END LOOP;
    IF item.status = 'confirmed' AND (
        paid <> item.payable_paisa OR EXISTS (
            SELECT FROM public.registration_payments p JOIN public.registrations r ON r.id = p.registration_id
            WHERE p.transfer_key = next_key AND p.registration_id <> entry_id AND r.status <> 'cancelled'
        )
    ) THEN RAISE EXCEPTION USING ERRCODE = 'PJ003', MESSAGE = 'Correct payment flags before confirmation'; END IF;
    UPDATE public.registration_payments SET transfer_reference = reference_value,
        transfer_key = next_key, sender_name = sender, amount_paisa = paid,
        amount_mismatch = paid <> item.payable_paisa, duplicate_reference = false
    WHERE registration_id = entry_id RETURNING * INTO changed;
    IF previous IS DISTINCT FROM changed THEN
        INSERT INTO public.admin_audit (actor, action, resource_key, before_settings, after_settings)
        VALUES (session_user, 'payment_corrected', entry_id::text, to_jsonb(previous) - 'receipt_reference',
                to_jsonb(changed) - 'receipt_reference');
    END IF;
END
$$;

CREATE FUNCTION pucon_api.change_registration_status(entry_id uuid, operation text, reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    item public.registrations%ROWTYPE;
    target text;
    event text;
    transfer text;
BEGIN
    item := pucon_api.lock_admin_registration(entry_id);
    IF operation = 'confirm' THEN
        IF item.status = 'confirmed' THEN RETURN; END IF;
        IF item.status <> 'pending' THEN RAISE EXCEPTION USING ERRCODE = 'PJ002', MESSAGE = 'Entry is cancelled'; END IF;
        SELECT transfer_key INTO STRICT transfer FROM public.registration_payments WHERE registration_id = entry_id;
        PERFORM pg_advisory_xact_lock(hashtextextended('transfer:' || transfer, 0));
        IF EXISTS (SELECT FROM public.registration_payment_review p
                   WHERE p.registration_id = entry_id AND (p.amount_mismatch OR p.reference_reused))
        THEN RAISE EXCEPTION USING ERRCODE = 'PJ003', MESSAGE = 'Correct payment flags before confirmation'; END IF;
        target := 'confirmed'; event := 'payment_confirmed';
    ELSIF operation IN ('reverse', 'cancel') THEN
        IF reason IS NULL OR char_length(btrim(reason)) NOT BETWEEN 1 AND 500
        THEN RAISE EXCEPTION USING ERRCODE = 'PJ004', MESSAGE = 'Reason is required'; END IF;
        IF operation = 'reverse' THEN
            IF item.status <> 'confirmed' THEN RAISE EXCEPTION USING ERRCODE = 'PJ002', MESSAGE = 'Only confirmed entries can be reversed'; END IF;
            target := 'pending'; event := 'payment_reversed';
        ELSE
            IF item.status = 'cancelled' THEN RETURN; END IF;
            target := 'cancelled'; event := 'registration_cancelled';
        END IF;
    ELSE
        RAISE EXCEPTION USING ERRCODE = 'PJ004', MESSAGE = 'Invalid status action';
    END IF;
    UPDATE public.registrations SET status = target WHERE id = entry_id;
    INSERT INTO public.admin_audit (actor, action, resource_key, before_settings, after_settings)
    VALUES (session_user, event, entry_id::text, jsonb_build_object('status', item.status),
            jsonb_build_object('status', target, 'reason', reason));
END
$$;

CREATE FUNCTION pucon_api.correct_roster(entry_id uuid, team text, members bigint[])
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
    IF members IS NULL OR cardinality(members) NOT BETWEEN rules.min_team_size AND rules.max_team_size
        OR (cardinality(members) > 1 AND team IS NULL)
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

CREATE FUNCTION pucon_api.correct_participant(
    card_id bigint, card_name text, card_email text, card_phone text, card_semester integer,
    card_institution text, card_degree text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    previous public.admin_cards%ROWTYPE;
    changed public.admin_cards%ROWTYPE;
BEGIN
    -- Serialize with edits and submissions to affected modules.
    PERFORM 1 FROM public.module_settings m WHERE EXISTS (
        SELECT FROM public.registrations r JOIN public.registration_members rm ON rm.registration_id = r.id
        WHERE r.module_slug = m.slug AND r.status <> 'cancelled' AND rm.participant_id = card_id
    ) ORDER BY m.slug FOR UPDATE;
    PERFORM 1 FROM public.participant_cards WHERE id = card_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'PJ007', MESSAGE = 'Card not found'; END IF;
    SELECT * INTO STRICT previous FROM public.admin_cards WHERE id = card_id;
    UPDATE public.participant_cards SET full_name = card_name, email = card_email, phone = card_phone,
        semester = card_semester, institution = card_institution, degree = card_degree WHERE id = card_id;
    SELECT * INTO STRICT changed FROM public.admin_cards WHERE id = card_id;
    IF previous IS DISTINCT FROM changed THEN
        IF lower(split_part(previous.email, '@', 2)) <> lower(split_part(changed.email, '@', 2)) THEN
            UPDATE public.registrations SET review_bill = true WHERE captain_id = card_id AND status <> 'cancelled';
        END IF;
        INSERT INTO public.admin_audit (actor, action, resource_key, before_settings, after_settings)
        VALUES (session_user, 'participant_corrected', card_id::text,
                to_jsonb(previous), to_jsonb(changed));
    END IF;
END
$$;

REVOKE EXECUTE ON FUNCTION pucon_api.roster_digest(bigint[]), pucon_api.lock_admin_registration(uuid),
    pucon_api.correct_payment(uuid, text, text, integer), pucon_api.change_registration_status(uuid, text, text),
    pucon_api.correct_roster(uuid, text, bigint[]),
    pucon_api.correct_participant(bigint, text, text, text, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.correct_payment(uuid, text, text, integer),
    pucon_api.change_registration_status(uuid, text, text), pucon_api.correct_roster(uuid, text, bigint[]),
    pucon_api.correct_participant(bigint, text, text, text, integer, text, text) TO pucon_admin;
GRANT SELECT ON public.admin_cards, public.admin_registration_details, public.admin_registration_members TO pucon_admin;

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
        OR (cardinality(members) > 1 AND team_value IS NULL)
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

