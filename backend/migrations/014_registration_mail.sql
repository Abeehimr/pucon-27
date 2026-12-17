DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'pucon_mail') THEN
        CREATE ROLE pucon_mail NOLOGIN;
    END IF;
END
$$;

CREATE TABLE public.registration_mail (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id uuid NOT NULL REFERENCES public.registrations(id) ON DELETE CASCADE,
    captain_id bigint NOT NULL REFERENCES public.participant_cards(id),
    kind text NOT NULL CHECK (kind IN ('submitted', 'confirmed', 'rejected')),
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'sending', 'accepted', 'failed', 'superseded')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    accepted_at timestamptz,
    last_error text
);

CREATE INDEX registration_mail_entry_idx ON public.registration_mail (registration_id);
CREATE INDEX registration_mail_ready_idx ON public.registration_mail (next_attempt_at) WHERE state IN ('queued', 'sending');
CREATE UNIQUE INDEX registration_mail_once_idx ON public.registration_mail (registration_id, kind)
    WHERE kind IN ('submitted', 'rejected');

CREATE FUNCTION pucon_api.queue_registration_mail()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.registration_mail (registration_id, captain_id, kind)
        VALUES (NEW.id, NEW.captain_id, 'submitted');
    ELSIF NEW.status <> OLD.status THEN
        UPDATE public.registration_mail SET state = 'superseded'
        WHERE registration_id = NEW.id AND state IN ('queued', 'sending', 'failed')
            AND (kind = 'confirmed' OR (kind = 'rejected' AND NEW.status <> 'pending'));
        IF NEW.status = 'confirmed' THEN
            INSERT INTO public.registration_mail (registration_id, captain_id, kind)
            VALUES (NEW.id, NEW.captain_id, 'confirmed');
        END IF;
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER queue_registration_mail AFTER INSERT OR UPDATE OF status ON public.registrations
FOR EACH ROW EXECUTE FUNCTION pucon_api.queue_registration_mail();

CREATE FUNCTION pucon_api.queue_payment_rejection(entry_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE item public.registrations%ROWTYPE;
BEGIN
    item := pucon_api.lock_admin_registration(entry_id);
    IF item.status <> 'pending' THEN
        RAISE EXCEPTION USING ERRCODE = 'PJ002', MESSAGE = 'Only pending payments can be rejected';
    END IF;
    INSERT INTO public.registration_mail (registration_id, captain_id, kind)
    VALUES (item.id, item.captain_id, 'rejected') ON CONFLICT DO NOTHING;
    RETURN FOUND;
END
$$;

CREATE FUNCTION pucon_api.retry_registration_mail(entry_id uuid, mail_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH retried AS (
        UPDATE public.registration_mail
        SET state = 'queued', attempts = 0, next_attempt_at = clock_timestamp(), last_error = NULL
        WHERE registration_id = entry_id AND id = mail_id AND state = 'failed'
        RETURNING id
    )
    SELECT EXISTS (SELECT FROM retried)
$$;

CREATE VIEW public.admin_registration_mail AS
SELECT id, registration_id, kind, state, attempts, created_at, accepted_at,
       COALESCE(last_error = 'RestoreReview', false) AS review_after_restore
FROM public.registration_mail;

CREATE VIEW public.registration_mail_recipient AS
SELECT job.id, card.email, entry.module_slug
FROM public.registration_mail job
JOIN public.registrations entry ON entry.id = job.registration_id
JOIN public.participant_cards card ON card.id = job.captain_id;

REVOKE ALL ON FUNCTION pucon_api.queue_registration_mail(), pucon_api.queue_payment_rejection(uuid),
    pucon_api.retry_registration_mail(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.queue_payment_rejection(uuid),
    pucon_api.retry_registration_mail(uuid, uuid) TO pucon_admin;
GRANT SELECT ON public.admin_registration_mail TO pucon_admin;
GRANT SELECT ON public.registration_mail, public.registration_mail_recipient TO pucon_mail;
GRANT UPDATE (state, attempts, next_attempt_at, accepted_at, last_error) ON public.registration_mail TO pucon_mail;
