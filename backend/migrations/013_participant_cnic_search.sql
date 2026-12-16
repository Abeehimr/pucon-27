CREATE FUNCTION pucon_api.participant_uuid_for_digest(digest bytea)
RETURNS uuid LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT c.participant_uuid FROM public.participant_cards c WHERE c.id_digest = digest
$$;

REVOKE ALL ON FUNCTION pucon_api.participant_uuid_for_digest(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pucon_api.participant_uuid_for_digest(bytea) TO pucon_admin;
