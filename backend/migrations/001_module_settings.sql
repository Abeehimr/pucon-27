CREATE TABLE module_settings (
    slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    is_open boolean NOT NULL DEFAULT false,
    min_team_size integer,
    max_team_size integer,
    min_semester integer,
    max_semester integer,
    deadline_at timestamptz,
    entry_cap integer CHECK (entry_cap > 0),
    CONSTRAINT team_size_range CHECK (
        (min_team_size IS NULL AND max_team_size IS NULL)
        OR (min_team_size IS NOT NULL AND max_team_size IS NOT NULL
            AND min_team_size > 0 AND max_team_size >= min_team_size)
    ),
    CONSTRAINT semester_range CHECK (
        (min_semester IS NULL AND max_semester IS NULL)
        OR (min_semester IS NOT NULL AND max_semester IS NOT NULL
            AND min_semester >= 1 AND max_semester <= 12 AND max_semester >= min_semester)
    ),
    CONSTRAINT open_requires_team_size CHECK (NOT is_open OR min_team_size IS NOT NULL)
);
