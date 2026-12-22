import { createAuthClient } from "@neon/auth";
import { authorization, callbackResult } from "./policy.mjs";
import { startRequest, oauthClient, rotatingClient } from "./client.mjs";
import {
  account,
  consentView,
  denied,
  unavailable,
  fail,
  loading,
  login,
  resultView,
} from "./views.js";
import { openConnections } from "./connections.jsx";

const auth = createAuthClient(ISSUER);
const origin = location.origin;
const path = location.pathname.slice(MOUNT.length);
const home = MOUNT ? MOUNT + "/account" : "/";
const local = CLIENTS.find((c) => c.kind === "local");
const config = { issuer: ISSUER, origin, client: local?.id };
const params = new URLSearchParams(location.search);

async function permission(body, token) {
  const jwt = token || (await auth.token({ query: {} })).data?.token;
  if (!jwt) throw new Error();
  const r = await fetch(MOUNT + "/permissions", {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + jwt,
    },
    body: JSON.stringify(body),
  });
  if (REAL_WISHLIST && body.prepare && [401, 403].includes(r.status))
    return false;
  if (!r.ok) throw new Error();
  if (r.status === 200) return r.json();
}

async function finish() {
  history.replaceState(null, "", "/callback");
  const saved = JSON.parse(sessionStorage.getItem("pkce"));
  sessionStorage.removeItem("pkce");
  if (!local || !saved) return fail();
  const code = callbackResult(params, ISSUER, saved.state);
  if (!code) return denied();
  loading();
  const oauth = oauthClient(config);
  const response = await oauth.code(code, saved.verifier);
  if (!response.ok) return fail();
  const tokens = await response.json();
  if (!saved.diagnostic) {
    const read = rotatingClient(oauth, tokens);
    const consult = async () => {
      const { games, status } = await read();
      resultView(
        games,
        games
          ? []
          : [
              {
                label: "Leitura bloqueada",
                detail: "HTTP " + status,
                failed: true,
              },
            ],
        games ? consult : null,
      );
    };
    return consult();
  }
  let access = tokens.access_token;
  let refresh = tokens.refresh_token;
  let games;
  const checks = [];
  try {
    const first = await oauth.wishlist(access);
    games = first.games;
    if (!games) {
      checks.push({
        label: "Leitura bloqueada",
        detail: "HTTP " + first.status,
        failed: true,
      });
    } else {
      if (!refresh) throw new Error();
      const renewed = await oauth.renew(refresh);
      if (!renewed.ok) throw new Error();
      const next = await renewed.json();
      refresh = next.refresh_token || refresh;
      access = next.access_token;
      const second = await oauth.wishlist(access);
      if (JSON.stringify(second.games) !== JSON.stringify(games))
        throw new Error();
      checks.push({ label: "Mesma lista após a renovação" });
    }
  } catch {
    checks.push({ label: "Falha na leitura ou renovação", failed: true });
  } finally {
    if (refresh) {
      try {
        if (!(await oauth.revoke(refresh)).ok) throw new Error();
        const retry = await oauth.renew(refresh);
        if (
          retry.status !== 400 ||
          (await retry.json()).error !== "invalid_grant"
        )
          throw new Error();
        checks.push({
          label: "Nova renovação bloqueada",
          detail: "invalid_grant",
        });
        const after = await oauth.wishlist(access);
        checks.push({
          label: "Leitura após revogar a renovação",
          detail: "HTTP " + after.status,
          failed: ![200, 401, 403].includes(after.status),
        });
      } catch {
        checks.push({
          label: "Revogação da renovação não confirmada",
          failed: true,
        });
      }
    }
    try {
      await permission({ client: local.id, offline: true, allow: false });
      const check = await oauth.wishlist(access);
      checks.push({
        label: "Leitura após retirar a permissão",
        detail: "HTTP " + check.status,
        failed: check.status !== 403,
      });
    } catch {
      checks.push({
        label: "Confira a permissão na página inicial",
        failed: true,
      });
    }
  }
  resultView(games, checks);
}

async function consent(request) {
  const { client, offline, redirect, state } = request;
  const meta = await auth.oauth2.publicClient({
    query: { client_id: client.id },
  });
  if (!meta.data || (meta.data.client_id && meta.data.client_id !== client.id))
    return fail();
  consentView(request, async (accept) => {
    const web = accept ? (await auth.token({ query: {} })).data?.token : null;
    if (accept) {
      if (!web) return fail();
      if ((await permission({ prepare: true }, web)) === false)
        return unavailable();
    }
    // Better Fetch awaits this callback before the SDK's automatic redirect.
    return auth.oauth2.consent({
      accept,
      fetchOptions: {
        onSuccess: async ({ data }) => {
          const target = new URL(data.url);
          if (
            !data.redirect ||
            target.origin + target.pathname !== redirect ||
            !!callbackResult(target.searchParams, ISSUER, state) !== accept
          )
            throw new Error();
          if (accept)
            await permission(
              {
                client: client.id,
                offline,
                allow: true,
                ...(REAL_WISHLIST ? { purpose: "store-wishlist-v1" } : {}),
              },
              web,
            );
        },
      },
    });
  });
}

async function run() {
  if (path === "/callback") return finish();
  const flow =
    ["/login", "/consent"].includes(path) &&
    authorization(
      params,
      origin,
      CLIENTS,
      origin + (REAL_WISHLIST ? MOUNT + "/wishlist" : MOUNT || "/mcp"),
    );
  const { data, error } = await auth.getSession({ query: {} });
  if (error) return fail();
  const start =
    local && !flow
      ? async (diagnostic) => {
          location.assign(
            await startRequest({ ...config, diagnostic }, sessionStorage),
          );
        }
      : null;
  if (!data?.user) {
    login(
      flow?.client,
      () =>
        auth.signIn.social({ provider: "google", callbackURL: location.href }),
      start,
    );
  } else if (path === "/login") {
    if ((await auth.oauth2.continue({ selected: true })).error) fail();
  } else if (path === "/consent") {
    return consent(flow);
  } else if (path === "/account/connections") {
    openConnections(
      async () => (await permission({ list: true })).connections,
      async (id) => {
        await permission({ revoke: id });
      },
      home,
    );
  } else {
    account(
      () => location.assign(MOUNT + "/account/connections"),
      async () => {
        const result = await auth.signOut({});
        if (result.error) return fail();
        location.replace(home);
      },
      start,
    );
  }
}
run().catch(fail);
