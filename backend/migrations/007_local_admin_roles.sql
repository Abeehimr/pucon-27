DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pucon_public') THEN
        CREATE ROLE pucon_public NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pucon_admin') THEN
        CREATE ROLE pucon_admin NOLOGIN;
    END IF;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA pucon_api;
REVOKE ALL ON SCHEMA pucon_api FROM PUBLIC;
GRANT USAGE ON SCHEMA pucon_api TO pucon_public, pucon_admin;

CREATE TABLE public.admin_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor name NOT NULL,
    action text NOT NULL CHECK (action = 'session_opened'),
    occurred_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE VIEW public.registration_payment_review AS
SELECT p.*, p.duplicate_reference OR EXISTS (
    SELECT FROM public.registration_payments other
    WHERE other.transfer_key = p.transfer_key AND other.registration_id <> p.registration_id
) AS reference_reused
FROM public.registration_payments p;

CREATE FUNCTION pucon_api.find_card(digest bytea)
RETURNS TABLE (id bigint, full_name text, email text, phone text, semester integer, institution text, degree text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT c.id, c.full_name, c.email, c.phone, c.semester, c.institution, c.degree
    FROM public.participant_cards c WHERE c.id_digest = digest
$$;

CREATE FUNCTION pucon_api.append_card(
    digest bytea, identifier text, encryption_key text, card_name text, card_email text,
    card_phone text, card_semester integer, card_institution text, card_degree text
)
RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO public.participant_cards
        (id_digest, encrypted_id, full_name, email, phone, semester, institution, degree)
    VALUES (digest, public.pgp_sym_encrypt(identifier, encryption_key, 'cipher-algo=aes256'),
            card_name, card_email, card_phone, card_semester, card_institution, card_degree)
    ON CONFLICT (id_digest) DO NOTHING
    RETURNING id
$$;

CREATE FUNCTION pucon_api.find_discount(code_value text)
RETURNS TABLE (kind text, value integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT d.kind, d.value FROM public.discount_codes d WHERE d.code = code_value AND d.enabled
$$;

CREATE FUNCTION pucon_api.lock_module(slug_value text)
RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT m.slug FROM public.module_settings m WHERE m.slug = slug_value FOR UPDATE
$$;

CREATE FUNCTION pucon_api.registration_conflicts(slug_value text, captain_value bigint, roster_value bytea)
RETURNS TABLE (captain_exists boolean, roster_exists boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(bool_or(r.captain_id = captain_value), false),
           coalesce(bool_or(r.roster_key = roster_value), false)
    FROM public.registrations r WHERE r.module_slug = slug_value AND r.status IN ('pending', 'confirmed')
        AND (r.captain_id = captain_value OR r.roster_key = roster_value)
$$;

CREATE FUNCTION pucon_api.find_registration(retry_key uuid)
RETURNS TABLE (registration_id uuid, module_slug text, team_name text, status text, request_digest bytea,
               payable_paisa integer, amount_paid_paisa integer, amount_mismatch boolean,
               duplicate_reference boolean, participant_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT r.id, r.module_slug, r.team_name, r.status, r.request_digest, r.payable_paisa, p.amount_paisa,
           p.amount_mismatch, p.reference_reused,
           (SELECT count(*) FROM public.registration_members m WHERE m.registration_id = r.id)
    FROM public.registrations r JOIN public.registration_payment_review p ON p.registration_id = r.id
    WHERE r.idempotency_key = retry_key
$$;

CREATE FUNCTION pucon_api.append_registration(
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
    SELECT EXISTS (SELECT FROM public.registration_payments WHERE transfer_key = transfer_key_value)
        INTO duplicate_value;

    INSERT INTO public.registrations
        (id, module_slug, captain_id, team_name, roster_key, idempotency_key, request_digest,
         fee_paisa, saving_paisa, payable_paisa, discount_source, applied_code)
    VALUES (registration_value, slug_value, members[1], team_value, roster_value, retry_key,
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

CREATE FUNCTION pucon_api.record_admin_session()
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO public.admin_audit (actor, action) VALUES (session_user, 'session_opened')
$$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA pucon_api FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.find_card(bytea),
    pucon_api.append_card(bytea, text, text, text, text, text, integer, text, text),
    pucon_api.find_discount(text), pucon_api.lock_module(text), pucon_api.registration_conflicts(text, bigint, bytea),
    pucon_api.find_registration(uuid),
    pucon_api.append_registration(uuid, text, text, bytea, uuid, bytea, integer, integer, integer,
                                  text, text, bigint[], text, text, text, integer, text)
TO pucon_public;

GRANT SELECT ON public.registration_modules TO pucon_public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.participant_lookup_limits TO pucon_public;
GRANT EXECUTE ON FUNCTION pucon_api.record_admin_session() TO pucon_admin;
GRANT SELECT ON public.admin_audit TO pucon_admin;
