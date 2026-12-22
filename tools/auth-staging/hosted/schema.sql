-- Run once as schema owner. Give the runtime access only to this schema.
CREATE SCHEMA man29_mcp;
REVOKE ALL ON SCHEMA man29_mcp FROM PUBLIC;
CREATE TABLE man29_mcp.grants (
  id uuid NOT NULL UNIQUE,
  owner text NOT NULL CHECK (length(owner) = 64),
  kind text NOT NULL CHECK (kind IN ('chatgpt', 'codex')),
  since bigint NOT NULL,
  last_used bigint,
  revoked bigint,
  PRIMARY KEY (owner, kind)
);
