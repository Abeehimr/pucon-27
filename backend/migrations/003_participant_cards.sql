CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE participant_cards (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_digest bytea NOT NULL UNIQUE CHECK (octet_length(id_digest) = 32),
    encrypted_id bytea NOT NULL CHECK (octet_length(encrypted_id) > 0),
    full_name text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 120),
    email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
    phone text NOT NULL CHECK (phone ~ '^[+]923[0-9]{9}$'),
    semester integer CHECK (semester BETWEEN 1 AND 12),
    institution text CHECK (char_length(institution) BETWEEN 1 AND 160),
    degree text CHECK (char_length(degree) BETWEEN 1 AND 120),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT student_details_required CHECK (
        semester IS NULL OR (institution IS NOT NULL AND degree IS NOT NULL)
    )
);

CREATE TABLE participant_lookup_limits (
    client_digest bytea PRIMARY KEY CHECK (octet_length(client_digest) = 32),
    attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 12),
    expires_at timestamptz NOT NULL
);

CREATE INDEX participant_lookup_limits_expiry_idx ON participant_lookup_limits (expires_at);
