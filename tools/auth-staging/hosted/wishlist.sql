-- Install once in the private grants schema, in one transaction. No access
-- to application tables or to the enrollment list for the runtime role.
CREATE TABLE man29_mcp.wishlist_pilot (
  slot smallint PRIMARY KEY CHECK (slot IN (1, 2)),
  owner text NOT NULL UNIQUE CHECK (owner ~ '^[a-f0-9]{64}$'),
  issuer text NOT NULL,
  subject_hash text NOT NULL UNIQUE CHECK (subject_hash ~ '^[a-f0-9]{64}$'),
  account_hash text NOT NULL UNIQUE CHECK (account_hash ~ '^[a-f0-9]{64}$')
);
REVOKE ALL ON man29_mcp.wishlist_pilot FROM PUBLIC, man29_mcp_runtime;

-- All-null grant parameters check eligibility only. A NULL result means
-- denied. Only a current grant may read titles, even for a linked account.
CREATE FUNCTION man29_mcp.read_wishlist(
  owner_key text, client_kind text, grant_id uuid, issued_at bigint
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $read$
  SELECT CASE
    WHEN client_kind IS NULL AND grant_id IS NULL AND issued_at IS NULL
      THEN '[]'::jsonb
    WHEN EXISTS (
      SELECT 1 FROM man29_mcp.grants AS g
      WHERE g.owner = p.owner AND g.kind = client_kind AND g.id = grant_id
        AND g.revoked IS NULL AND g.since <= issued_at
    ) THEN (
      SELECT COALESCE(jsonb_agg(item.title ORDER BY item.added_at DESC, item.id), '[]'::jsonb)
      FROM (
        SELECT game.title, w.added_at, w.id
        FROM public.wishlist_items AS w
        JOIN public.games AS game ON game.id = w.game_id
        WHERE w.user_id = u.id AND game.status IN ('ACTIVE', 'ONLY_DISPLAY')
        ORDER BY w.added_at DESC, w.id
        LIMIT 50
      ) AS item
    )
  END
  FROM man29_mcp.wishlist_pilot AS p
  JOIN public.neon_identities AS n
    ON n.issuer = p.issuer
    AND encode(sha256(convert_to(n.subject, 'UTF8')), 'hex') = p.subject_hash
    AND encode(sha256(convert_to(n.user_id, 'UTF8')), 'hex') = p.account_hash
  JOIN neon_auth."user" AS a ON a.id::text = n.subject
  JOIN public.users AS u ON u.id = n.user_id
  WHERE p.owner = owner_key AND a."emailVerified" AND a.banned IS NOT TRUE
    AND 'create:session' = ANY(u.features) AND 'read:wishlist' = ANY(u.features)
$read$;
REVOKE ALL ON FUNCTION man29_mcp.read_wishlist(text, text, uuid, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION man29_mcp.read_wishlist(text, text, uuid, bigint) TO man29_mcp_runtime;
