ALTER TABLE participant_cards
    DROP CONSTRAINT participant_cards_semester_check,
    ADD CONSTRAINT participant_cards_semester_check CHECK (semester BETWEEN 1 AND 8);

ALTER TABLE module_settings
    DROP CONSTRAINT semester_range,
    ADD CONSTRAINT semester_range CHECK (
        (min_semester IS NULL AND max_semester IS NULL)
        OR (min_semester IS NOT NULL AND max_semester IS NOT NULL
            AND min_semester >= 1 AND max_semester <= 8 AND max_semester >= min_semester)
    );
