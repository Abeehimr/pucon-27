CREATE TABLE registrations (
    id uuid PRIMARY KEY,
    module_slug text NOT NULL REFERENCES module_settings(slug),
    captain_id bigint NOT NULL REFERENCES participant_cards(id),
    team_name text,
    roster_key bytea NOT NULL CHECK (octet_length(roster_key) = 32),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
    idempotency_key uuid NOT NULL UNIQUE,
    request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
    fee_paisa integer NOT NULL CHECK (fee_paisa > 0),
    saving_paisa integer NOT NULL CHECK (saving_paisa >= 0),
    payable_paisa integer NOT NULL CHECK (payable_paisa > 0),
    discount_source text CHECK (discount_source IN ('fcit', 'code')),
    applied_code text,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (payable_paisa = fee_paisa - saving_paisa),
    CHECK (team_name IS NULL OR char_length(team_name) BETWEEN 1 AND 120)
);

CREATE UNIQUE INDEX registrations_active_captain
    ON registrations (module_slug, captain_id) WHERE status IN ('pending', 'confirmed');
CREATE UNIQUE INDEX registrations_active_roster
    ON registrations (module_slug, roster_key) WHERE status IN ('pending', 'confirmed');

CREATE TABLE registration_members (
    registration_id uuid NOT NULL REFERENCES registrations(id),
    participant_id bigint NOT NULL REFERENCES participant_cards(id),
    position integer NOT NULL CHECK (position >= 0),
    PRIMARY KEY (registration_id, position),
    UNIQUE (registration_id, participant_id)
);

CREATE TABLE registration_payments (
    registration_id uuid PRIMARY KEY REFERENCES registrations(id),
    transfer_reference text NOT NULL CHECK (char_length(transfer_reference) BETWEEN 1 AND 128),
    transfer_key text NOT NULL,
    sender_name text NOT NULL CHECK (char_length(sender_name) BETWEEN 1 AND 120),
    amount_paisa integer NOT NULL CHECK (amount_paisa > 0),
    amount_mismatch boolean NOT NULL,
    duplicate_reference boolean NOT NULL DEFAULT false,
    receipt_reference text NOT NULL UNIQUE CHECK (receipt_reference ~ '^[a-f0-9]{32}[.](jpg|png|webp)$')
);
CREATE INDEX registration_payments_transfer_idx ON registration_payments (transfer_key);

CREATE VIEW registration_modules AS
SELECT m.*, (
    SELECT count(*) FROM registrations r
    WHERE r.module_slug = m.slug AND r.status IN ('pending', 'confirmed')
) AS active_entries
FROM module_settings m;
