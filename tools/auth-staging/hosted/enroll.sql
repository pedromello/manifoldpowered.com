-- Owner only. Bind slot, verified production subject digest, web issuer,
-- full token issuer and canonical resource as private parameters. An
-- existing slot, duplicate identity or missing link must never be replaced.
INSERT INTO man29_mcp.wishlist_pilot (slot, owner, issuer, subject_hash, account_hash)
SELECT $1,
  encode(sha256(convert_to(
    '[' || to_json($4::text)::text || ',' || to_json($5::text)::text ||
    ',"wishlist:read:store:v1",' || to_json(n.subject)::text || ']', 'UTF8')), 'hex'),
  n.issuer, $2, encode(sha256(convert_to(n.user_id, 'UTF8')), 'hex')
FROM public.neon_identities AS n
JOIN neon_auth."user" AS a ON a.id::text = n.subject
JOIN public.users AS u ON u.id = n.user_id
WHERE n.issuer = $3 AND encode(sha256(convert_to(n.subject, 'UTF8')), 'hex') = $2
  AND a."emailVerified" AND a.banned IS NOT TRUE
  AND 'create:session' = ANY(u.features) AND 'read:wishlist' = ANY(u.features)
RETURNING slot;
