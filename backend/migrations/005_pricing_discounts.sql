ALTER TABLE module_settings
    ADD COLUMN fee_paisa integer CHECK (fee_paisa > 0),
    ADD COLUMN fcit_discount_kind text,
    ADD COLUMN fcit_discount_value integer,
    ADD CONSTRAINT valid_fcit_discount CHECK (
        (fcit_discount_kind IS NULL AND fcit_discount_value IS NULL)
        OR (
            fcit_discount_kind IS NOT NULL AND fcit_discount_value IS NOT NULL
            AND fcit_discount_value > 0
            AND (fcit_discount_kind = 'fixed'
                OR (fcit_discount_kind = 'percentage' AND fcit_discount_value < 10000))
        )
    );

CREATE TABLE discount_codes (
    code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    kind text NOT NULL CHECK (kind IN ('fixed', 'percentage')),
    value integer NOT NULL CHECK (value > 0 AND (kind <> 'percentage' OR value < 10000)),
    enabled boolean NOT NULL DEFAULT false
);
