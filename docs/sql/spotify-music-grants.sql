-- REVIEW-ONLY production migration draft. NOT approved/applied to a live project.
-- Requires privileged operator review; execute as one transaction. Intentionally fails
-- on pre-existing names: inspect collisions rather than silently inheriting old grants.
-- auth.users/auth.uid(), anon/authenticated are Supabase prerequisites. The local
-- integration fixture supplies FAKE auth equivalents, not live Supabase acceptance.
-- Keep studyroom_music_private OUT of Data API/GraphQL/Realtime exposed schemas.
-- Password/LOGIN provisioning is a SEPARATE protected setup; no secrets in this draft.
-- No authenticator membership, global revocations or default-ACL changes.
-- Use a direct migration-role connection, not a session temporarily SET ROLE'd
-- to another principal. Fail before creating anything; cleanup restores that
-- same connection identity explicitly, not a connection-time role default.
BEGIN;
DO $$ BEGIN
 IF current_user IS DISTINCT FROM session_user THEN
   RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Music migration requires a direct role connection';
 END IF;
END $$;
CREATE ROLE studyroom_music_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
CREATE ROLE studyroom_music_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 4;
ALTER ROLE studyroom_music_runtime SET statement_timeout = '5s';
ALTER ROLE studyroom_music_runtime SET lock_timeout = '2s';
ALTER ROLE studyroom_music_runtime SET idle_in_transaction_session_timeout = '5s';
-- CONNECT is commonly inherited from PUBLIC. Explicitly grant only this database.
DO $$ BEGIN EXECUTE pg_catalog.format('GRANT CONNECT ON DATABASE %I TO studyroom_music_runtime', pg_catalog.current_database()); END $$;
CREATE SCHEMA studyroom_music_private;
REVOKE ALL ON SCHEMA studyroom_music_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA studyroom_music_private TO studyroom_music_owner, studyroom_music_runtime;
GRANT USAGE ON SCHEMA public TO studyroom_music_owner;

CREATE TABLE studyroom_music_private.grants (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  generation uuid,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 9007199254740991),
  envelope jsonb,
  scope text CHECK (scope = 'user-read-currently-playing'),
  authorized_at timestamptz,
  authorization_expires_at timestamptz,
  pending_intent uuid,
  pending_until timestamptz,
  lease_id uuid,
  lease_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CHECK ((pending_intent IS NULL) = (pending_until IS NULL)),
  CHECK ((lease_id IS NULL) = (lease_until IS NULL)),
  CHECK ((envelope IS NULL AND generation IS NULL AND revision = 0 AND scope IS NULL
    AND authorized_at IS NULL AND authorization_expires_at IS NULL AND lease_id IS NULL)
    OR (envelope IS NOT NULL AND generation IS NOT NULL AND revision >= 1
    AND scope IS NOT NULL AND authorized_at IS NOT NULL AND authorization_expires_at IS NOT NULL
    AND authorization_expires_at > authorized_at)),
  CHECK (envelope IS NULL OR CASE WHEN pg_catalog.jsonb_typeof(envelope) = 'object' THEN
    envelope ?& ARRAY['version','keyId','nonce','ciphertext','tag']
    AND envelope - ARRAY['version','keyId','nonce','ciphertext','tag'] = '{}'::jsonb
    AND envelope->'version' = '1'::jsonb
    AND pg_catalog.jsonb_typeof(envelope->'keyId') = 'string'
    AND envelope->>'keyId' ~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$'
    AND pg_catalog.jsonb_typeof(envelope->'nonce') = 'string'
    AND envelope->>'nonce' ~ '^[A-Za-z0-9_-]{16}$'
    AND pg_catalog.jsonb_typeof(envelope->'tag') = 'string'
    AND envelope->>'tag' ~ '^[A-Za-z0-9_-]{22}$'
    AND pg_catalog.jsonb_typeof(envelope->'ciphertext') = 'string'
    AND pg_catalog.length(envelope->>'ciphertext') BETWEEN 1 AND 10923
    AND envelope->>'ciphertext' ~ '^[A-Za-z0-9_-]+$'
    ELSE false END)
);
ALTER TABLE studyroom_music_private.grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE studyroom_music_private.grants FORCE ROW LEVEL SECURITY;
CREATE POLICY music_broker ON studyroom_music_private.grants TO studyroom_music_owner USING (true) WITH CHECK (true);
REVOKE ALL ON studyroom_music_private.grants FROM PUBLIC, anon, authenticated, studyroom_music_runtime;
GRANT SELECT, INSERT, UPDATE ON studyroom_music_private.grants TO studyroom_music_owner;

-- Browser-readable owner status is a separate relation: no envelope, generation,
-- revision, key ID, lease, token, auth JWT, provider response, track or profile data.
CREATE TABLE public.studyroom_music_connection_status (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'spotify' CHECK (provider = 'spotify'),
  remembered boolean NOT NULL,
  updated_at timestamptz NOT NULL
);
ALTER TABLE public.studyroom_music_connection_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyroom_music_connection_status FORCE ROW LEVEL SECURITY;
CREATE POLICY music_status_broker ON public.studyroom_music_connection_status TO studyroom_music_owner USING (true) WITH CHECK (true);
CREATE POLICY music_status_owner ON public.studyroom_music_connection_status FOR SELECT TO authenticated USING ((SELECT auth.uid()) = owner_id);
REVOKE ALL ON public.studyroom_music_connection_status FROM PUBLIC, anon, authenticated, studyroom_music_runtime;
GRANT SELECT ON public.studyroom_music_connection_status TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.studyroom_music_connection_status TO studyroom_music_owner;
CREATE FUNCTION studyroom_music_private.read_state(p_owner uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
 SELECT pg_catalog.jsonb_build_object(
   'exists', g.owner_id IS NOT NULL, 'remembered', g.envelope IS NOT NULL,
   'connected', g.envelope IS NOT NULL AND g.authorization_expires_at > pg_catalog.clock_timestamp(),
   'generation', g.generation, 'revision', COALESCE(g.revision,0),
   'authorizedAt', g.authorized_at, 'authorizationExpiresAt', g.authorization_expires_at,
   'pending', COALESCE(g.pending_until > pg_catalog.clock_timestamp(), false),
   'refreshBlocked', COALESCE(g.lease_id IS NOT NULL AND g.lease_until <= pg_catalog.clock_timestamp(), false))
 FROM (SELECT p_owner AS id) AS requested
 LEFT JOIN studyroom_music_private.grants AS g ON g.owner_id = requested.id;
$$;

CREATE FUNCTION studyroom_music_private.begin_connection(p_owner uuid, p_intent uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE deadline timestamptz := pg_catalog.clock_timestamp() + interval '10 minutes';
BEGIN
 IF p_owner IS NULL OR p_intent IS NULL THEN RAISE EXCEPTION 'Invalid music operation'; END IF;
 INSERT INTO studyroom_music_private.grants(owner_id,pending_intent,pending_until)
 VALUES(p_owner,p_intent,deadline)
 ON CONFLICT(owner_id) DO UPDATE SET pending_intent=p_intent, pending_until=deadline,
   updated_at=pg_catalog.clock_timestamp();
 -- Preserve an already-issued active-generation lease: it may carry rotated credentials.
 -- Pending consent fences NEW claims; commit_grant/disconnect/delete supersede old ones.
 RETURN pg_catalog.jsonb_build_object('intentId',p_intent,'expiresAt',deadline);
END;
$$;

CREATE FUNCTION studyroom_music_private.cancel_connection(p_owner uuid,p_intent uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 UPDATE studyroom_music_private.grants SET pending_intent=NULL,pending_until=NULL,
   updated_at=pg_catalog.clock_timestamp() WHERE owner_id=p_owner AND pending_intent=p_intent;
 RETURN FOUND;
END;
$$;

CREATE FUNCTION studyroom_music_private.commit_grant(p_owner uuid,p_intent uuid,p_envelope jsonb,
 p_scope text,p_authorized_at timestamptz,p_expires_at timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM owner_id FROM studyroom_music_private.grants WHERE owner_id=p_owner FOR UPDATE;
 IF p_envelope IS NULL OR p_scope IS DISTINCT FROM 'user-read-currently-playing'
 OR p_authorized_at IS NULL OR p_expires_at IS NULL
 OR NOT pg_catalog.isfinite(p_authorized_at) OR NOT pg_catalog.isfinite(p_expires_at)
 OR p_authorized_at > pg_catalog.clock_timestamp() + interval '1 minute'
 OR p_expires_at <= p_authorized_at OR p_expires_at <= pg_catalog.clock_timestamp()
 THEN RAISE EXCEPTION 'Invalid music operation'; END IF;
 UPDATE studyroom_music_private.grants SET generation=p_intent,revision=1,envelope=p_envelope,
 scope=p_scope,authorized_at=p_authorized_at,authorization_expires_at=p_expires_at,
 pending_intent=NULL,pending_until=NULL,lease_id=NULL,lease_until=NULL,updated_at=pg_catalog.clock_timestamp()
 WHERE owner_id=p_owner AND pending_intent=p_intent AND pending_until > pg_catalog.clock_timestamp();
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.studyroom_music_connection_status(owner_id,remembered,updated_at)
 VALUES(p_owner,true,pg_catalog.clock_timestamp()) ON CONFLICT(owner_id)
 DO UPDATE SET remembered=true,updated_at=pg_catalog.clock_timestamp();
 RETURN true;
END;
$$;

CREATE FUNCTION studyroom_music_private.claim_refresh(p_owner uuid,p_lease uuid,p_seconds integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE g studyroom_music_private.grants%ROWTYPE;
BEGIN
 IF p_lease IS NULL OR p_seconds IS NULL OR p_seconds NOT BETWEEN 5 AND 120
 THEN RAISE EXCEPTION 'Invalid music operation'; END IF;
 PERFORM owner_id FROM studyroom_music_private.grants WHERE owner_id=p_owner FOR UPDATE;
 UPDATE studyroom_music_private.grants SET lease_id=p_lease,
 lease_until=pg_catalog.clock_timestamp() + p_seconds * interval '1 second'
 WHERE owner_id=p_owner AND envelope IS NOT NULL
 AND authorization_expires_at > pg_catalog.clock_timestamp()
 -- Issued credentials may have been consumed even after this deadline. Expiry
 -- bounds commit/invalidation, NOT permission to replay an unresolved refresh.
 -- Even a crash before POST can require fresh validated owner authorization.
 AND lease_id IS NULL
 AND (pending_until IS NULL OR pending_until <= pg_catalog.clock_timestamp())
 RETURNING * INTO g;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN pg_catalog.jsonb_build_object('generation',g.generation,'revision',g.revision,
 'envelope',g.envelope,'leaseId',g.lease_id,'leaseExpiresAt',g.lease_until,
 'authorizedAt',g.authorized_at,'authorizationExpiresAt',g.authorization_expires_at);
END;
$$;

CREATE FUNCTION studyroom_music_private.commit_refresh(p_owner uuid,p_generation uuid,p_revision bigint,
 p_lease uuid,p_envelope jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF p_envelope IS NULL THEN RAISE EXCEPTION 'Invalid music operation'; END IF;
 -- Acquire the row before checking clock-based predicates. A lock-only wait
 -- need not trigger UPDATE predicate re-evaluation after its deadline passes.
 PERFORM owner_id FROM studyroom_music_private.grants WHERE owner_id=p_owner FOR UPDATE;
 UPDATE studyroom_music_private.grants SET envelope=p_envelope,revision=revision+1,
 lease_id=NULL,lease_until=NULL,updated_at=pg_catalog.clock_timestamp()
 WHERE owner_id=p_owner AND generation=p_generation AND revision=p_revision
 AND revision < 9007199254740991 AND lease_id=p_lease AND lease_until > pg_catalog.clock_timestamp()
 AND authorization_expires_at > pg_catalog.clock_timestamp();
 RETURN FOUND;
END;
$$;

CREATE FUNCTION studyroom_music_private.release_refresh(p_owner uuid,p_generation uuid,p_revision bigint,p_lease uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 UPDATE studyroom_music_private.grants SET lease_id=NULL,lease_until=NULL
 WHERE owner_id=p_owner AND generation=p_generation AND revision=p_revision AND lease_id=p_lease;
 RETURN FOUND;
END;
$$;

-- Automatic credential failure is narrower than explicit owner disconnect.
-- Only the still-current, unexpired issued capability may clear the active grant.
-- A pending reconnect is retained; a stale failure cannot erase its eventual grant.
CREATE FUNCTION studyroom_music_private.invalidate_refresh(p_owner uuid,p_generation uuid,p_revision bigint,p_lease uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM owner_id FROM studyroom_music_private.grants WHERE owner_id=p_owner FOR UPDATE;
 UPDATE studyroom_music_private.grants SET generation=NULL,revision=0,envelope=NULL,scope=NULL,
 authorized_at=NULL,authorization_expires_at=NULL,lease_id=NULL,lease_until=NULL,
 updated_at=pg_catalog.clock_timestamp()
 WHERE owner_id=p_owner AND generation=p_generation AND revision=p_revision
 AND lease_id=p_lease AND lease_until > pg_catalog.clock_timestamp();
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.studyroom_music_connection_status SET remembered=false,updated_at=pg_catalog.clock_timestamp()
 WHERE owner_id=p_owner;
 RETURN true;
END;
$$;

CREATE FUNCTION studyroom_music_private.disconnect(p_owner uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF p_owner IS NULL THEN RAISE EXCEPTION 'Invalid music operation'; END IF;
 INSERT INTO studyroom_music_private.grants(owner_id) VALUES(p_owner)
 ON CONFLICT(owner_id) DO UPDATE SET generation=NULL,revision=0,envelope=NULL,scope=NULL,
 authorized_at=NULL,authorization_expires_at=NULL,pending_intent=NULL,pending_until=NULL,
 lease_id=NULL,lease_until=NULL,updated_at=pg_catalog.clock_timestamp();
 INSERT INTO public.studyroom_music_connection_status(owner_id,remembered,updated_at)
 VALUES(p_owner,false,pg_catalog.clock_timestamp()) ON CONFLICT(owner_id)
 DO UPDATE SET remembered=false,updated_at=pg_catalog.clock_timestamp();
 RETURN true;
END;
$$;

-- PG17 CREATEROLE self-membership has ADMIN but not SET/INHERIT by default.
-- Temporary prerequisites for non-superuser ownership transfer, transaction-only.
GRANT CREATE ON SCHEMA studyroom_music_private TO studyroom_music_owner;
DO $$ BEGIN EXECUTE pg_catalog.format('GRANT studyroom_music_owner TO %I WITH INHERIT FALSE, SET TRUE', current_user); END $$;
-- Explicit signature-by-signature ownership and ACLs; no global default-ACL edits.
ALTER FUNCTION studyroom_music_private.read_state(uuid) OWNER TO studyroom_music_owner;
ALTER FUNCTION studyroom_music_private.begin_connection(uuid,uuid) OWNER TO studyroom_music_owner;
ALTER FUNCTION studyroom_music_private.cancel_connection(uuid,uuid) OWNER TO studyroom_music_owner;
ALTER FUNCTION studyroom_music_private.commit_grant(uuid,uuid,jsonb,text,timestamptz,timestamptz) OWNER TO studyroom_music_owner;
ALTER FUNCTION studyroom_music_private.claim_refresh(uuid,uuid,integer) OWNER TO studyroom_music_owner;
ALTER FUNCTION studyroom_music_private.commit_refresh(uuid,uuid,bigint,uuid,jsonb) OWNER TO studyroom_music_owner;
ALTER FUNCTION studyroom_music_private.release_refresh(uuid,uuid,bigint,uuid) OWNER TO studyroom_music_owner;
ALTER FUNCTION studyroom_music_private.invalidate_refresh(uuid,uuid,bigint,uuid) OWNER TO studyroom_music_owner;
ALTER FUNCTION studyroom_music_private.disconnect(uuid) OWNER TO studyroom_music_owner;
SET LOCAL ROLE studyroom_music_owner;
REVOKE ALL ON FUNCTION studyroom_music_private.read_state(uuid),
 studyroom_music_private.begin_connection(uuid,uuid), studyroom_music_private.cancel_connection(uuid,uuid),
 studyroom_music_private.commit_grant(uuid,uuid,jsonb,text,timestamptz,timestamptz),
 studyroom_music_private.claim_refresh(uuid,uuid,integer),
 studyroom_music_private.commit_refresh(uuid,uuid,bigint,uuid,jsonb),
 studyroom_music_private.release_refresh(uuid,uuid,bigint,uuid),
 studyroom_music_private.invalidate_refresh(uuid,uuid,bigint,uuid),
 studyroom_music_private.disconnect(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION studyroom_music_private.read_state(uuid),
 studyroom_music_private.begin_connection(uuid,uuid), studyroom_music_private.cancel_connection(uuid,uuid),
 studyroom_music_private.commit_grant(uuid,uuid,jsonb,text,timestamptz,timestamptz),
 studyroom_music_private.claim_refresh(uuid,uuid,integer),
 studyroom_music_private.commit_refresh(uuid,uuid,bigint,uuid,jsonb),
 studyroom_music_private.release_refresh(uuid,uuid,bigint,uuid),
 studyroom_music_private.invalidate_refresh(uuid,uuid,bigint,uuid),
 studyroom_music_private.disconnect(uuid) TO studyroom_music_runtime;
SET LOCAL ROLE NONE;
REVOKE CREATE ON SCHEMA studyroom_music_private FROM studyroom_music_owner;
DO $$ BEGIN EXECUTE pg_catalog.format('REVOKE studyroom_music_owner FROM %I', current_user); END $$;
-- Owner is a member of NO roles, owns NO tables/schemas and has no BYPASSRLS.
-- PG17 leaves the creator an automatic bootstrap-granted ADMIN-only membership
-- in each newly created role (no SET/INHERIT). The creator cannot revoke that
-- bootstrap grant. Review this target-specific administrative trust separately;
-- do NOT claim the temporary grant cleanup removes that automatic ADMIN edge.
-- Audit inherited PUBLIC privileges (including TEMP and unrelated callable definer
-- functions) in the TARGET project separately; this draft does not globally revoke.
-- Broker principal can act for ANY owner: verified/live app identity remains mandatory.
COMMIT;
