-- Give existing and future cards their own UUID without renumbering roster relationships.
ALTER TABLE public.participant_cards
    ADD COLUMN participant_uuid uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
    ADD CONSTRAINT participant_cards_participant_uuid_key UNIQUE (participant_uuid);

CREATE OR REPLACE VIEW public.admin_cards AS
SELECT id, full_name, email, phone, semester, institution, degree, participant_uuid
FROM public.participant_cards;

CREATE OR REPLACE VIEW public.admin_registration_members AS
SELECT m.registration_id, m.position, c.*
FROM public.registration_members m JOIN public.admin_cards c ON c.id = m.participant_id;
