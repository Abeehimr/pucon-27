CREATE INDEX registration_members_participant_idx ON public.registration_members (participant_id);

CREATE FUNCTION pucon_api.registrations_for_card(digest bytea)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT m.registration_id FROM public.participant_cards c
    JOIN public.registration_members m ON m.participant_id = c.id
    WHERE c.id_digest = digest
$$;

CREATE FUNCTION pucon_api.apply_registration_status(entry_id uuid, operation text, reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE entry_status text;
BEGIN
    SELECT status INTO entry_status FROM pucon_api.lock_admin_registration(entry_id);
    IF (operation = 'confirm' AND entry_status = 'confirmed')
        OR (operation = 'cancel' AND entry_status = 'cancelled') THEN
        RETURN false;
    END IF;
    PERFORM pucon_api.change_registration_status(entry_id, operation, reason);
    RETURN true;
END
$$;

CREATE TABLE public.receipt_deletion_queue (
    reference text PRIMARY KEY CHECK (reference ~ '^[a-f0-9]{32}[.](jpg|png|webp)$'),
    queued_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE public.deleted_registration_retries (
    idempotency_key uuid PRIMARY KEY
);

CREATE FUNCTION pucon_api.delete_cancelled_registration(entry_id uuid, reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    entry_status text;
    receipt text;
BEGIN
    IF reason IS NULL OR char_length(btrim(reason)) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION USING ERRCODE = 'PJ004', MESSAGE = 'Reason is required';
    END IF;
    SELECT status INTO entry_status FROM pucon_api.lock_admin_registration(entry_id);
    IF entry_status <> 'cancelled' THEN
        RAISE EXCEPTION USING ERRCODE = 'PJ009', MESSAGE = 'Cancel the registration before deleting it';
    END IF;
    DELETE FROM public.registration_payments WHERE registration_id = entry_id RETURNING receipt_reference INTO receipt;
    IF receipt IS NOT NULL THEN INSERT INTO public.receipt_deletion_queue (reference) VALUES (receipt); END IF;
    DELETE FROM public.registration_members WHERE registration_id = entry_id;
    INSERT INTO public.deleted_registration_retries (idempotency_key)
    SELECT idempotency_key FROM public.registrations WHERE id = entry_id;
    DELETE FROM public.registrations WHERE id = entry_id;
    INSERT INTO public.admin_audit (actor, action, resource_key, after_settings)
    VALUES (session_user, 'registration_deleted', entry_id::text, jsonb_build_object('reason', btrim(reason)));
END
$$;

CREATE OR REPLACE FUNCTION pucon_api.find_registration(retry_key uuid)
RETURNS TABLE (registration_id uuid, module_slug text, team_name text, status text, request_digest bytea,
               payable_paisa integer, amount_paid_paisa integer, amount_mismatch boolean,
               duplicate_reference boolean, participant_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT r.id, r.module_slug, r.team_name, r.status, r.request_digest, r.payable_paisa, p.amount_paisa,
           p.amount_mismatch, p.reference_reused,
           (SELECT count(*) FROM public.registration_members m WHERE m.registration_id = r.id)
    FROM public.registrations r JOIN public.registration_payment_review p ON p.registration_id = r.id
    WHERE r.idempotency_key = retry_key
    UNION ALL
    SELECT NULL::uuid, NULL::text, NULL::text, 'deleted', NULL::bytea,
           NULL::integer, NULL::integer, NULL::boolean, NULL::boolean, NULL::bigint
    FROM public.deleted_registration_retries WHERE idempotency_key = retry_key
$$;

CREATE FUNCTION pucon_api.pending_receipt_deletions()
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT reference FROM public.receipt_deletion_queue ORDER BY queued_at, reference LIMIT 100
$$;

CREATE FUNCTION pucon_api.finish_receipt_deletion(receipt text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM public.receipt_deletion_queue WHERE reference = receipt
$$;

REVOKE ALL ON FUNCTION pucon_api.registrations_for_card(bytea), pucon_api.apply_registration_status(uuid,text,text),
    pucon_api.delete_cancelled_registration(uuid,text), pucon_api.pending_receipt_deletions(),
    pucon_api.finish_receipt_deletion(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.registrations_for_card(bytea), pucon_api.apply_registration_status(uuid,text,text),
    pucon_api.delete_cancelled_registration(uuid,text) TO pucon_admin;
GRANT EXECUTE ON FUNCTION pucon_api.pending_receipt_deletions(), pucon_api.finish_receipt_deletion(text) TO pucon_public;
