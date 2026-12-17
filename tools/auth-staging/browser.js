import { createAuthClient } from "@neon/auth";
import { authorization, callbackResult } from "./policy.mjs";
import { startRequest, oauthClient } from "./client.mjs";

const auth = createAuthClient(ISSUER);
const origin = location.origin;
const local = CLIENTS.find((c) => c.kind === "local");
const config = { issuer: ISSUER, origin, client: local?.id };
const main = document.querySelector("main");
const params = new URLSearchParams(location.search);
function add(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  main.append(el);
  return el;
}
function title(text) {
  main.replaceChildren();
  add("h1", text);
}
const home = () => {
  add("a", "Voltar ao início").href = "/";
};
function fail() {
  title("Não foi possível concluir");
  add(
    "p",
    "Verifique a conta de teste e reinicie a autorização. O link pode ter expirado.",
  );
  home();
}
function button(label, action, primary = false) {
  const b = add("button", label);
  if (primary) b.className = "primary";
  b.onclick = async () => {
    for (const item of main.querySelectorAll("button")) item.disabled = true;
    try {
      if ((await action())?.error) fail();
    } catch {
      fail();
    } finally {
      for (const item of main.querySelectorAll("button")) item.disabled = false;
    }
  };
}
async function permission(body, token) {
  const jwt = token || (await auth.token({ query: {} })).data?.token;
  if (!jwt) throw new Error();
  const r = await fetch("/permissions", {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + jwt,
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error();
}

async function finish() {
  history.replaceState(null, "", "/callback");
  const saved = JSON.parse(sessionStorage.getItem("pkce"));
  sessionStorage.removeItem("pkce");
  if (!local || !saved) return fail();
  const code = callbackResult(params, ISSUER, saved.state);
  if (!code) {
    title("Acesso recusado");
    home();
    return;
  }
  const oauth = oauthClient(config);
  const response = await oauth.code(code, saved.verifier);
  if (!response.ok) return fail();
  const tokens = await response.json();
  title("Resultado do teste");
  let access = tokens.access_token;
  let refresh = tokens.refresh_token;
  try {
    const first = await oauth.wishlist(access);
    if (!first.games) {
      add("p", "Leitura bloqueada (HTTP " + first.status + ").");
      return;
    }
    add("p", "Sua lista de teste • " + first.games.join(", "));
    if (!saved.offline) return;
    if (!refresh) throw new Error();
    const renewed = await oauth.renew(refresh);
    if (!renewed.ok) throw new Error();
    const next = await renewed.json();
    refresh = next.refresh_token || refresh;
    access = next.access_token;
    const second = await oauth.wishlist(access);
    if (JSON.stringify(second.games) !== JSON.stringify(first.games))
      throw new Error();
    add("p", "Renovação confirmada com os mesmos jogos.");
  } catch {
    add("p", "Falha na leitura ou renovação.");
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
        add("p", "Renovação bloqueada após revogação (invalid_grant).");
        const after = await oauth.wishlist(access);
        add(
          "p",
          "Nova consulta com o último token de acesso após revogar a renovação • HTTP " +
            after.status +
            ".",
        );
      } catch {
        add("p", "Não foi possível confirmar a revogação da renovação.");
      }
    }
    if (saved.offline) {
      try {
        await permission({ client: local.id, offline: true, allow: false });
        const check = await oauth.wishlist(access);
        add(
          "p",
          "Após retirar a permissão na Manifold • HTTP " + check.status + ".",
        );
      } catch {
        add("p", "Confira a permissão de leitura na página inicial.");
      }
    }
    home();
  }
}

async function consent(request) {
  const { client, offline, redirect, state } = request;
  const meta = await auth.oauth2.publicClient({
    query: { client_id: client.id },
  });
  if (!meta.data || (meta.data.client_id && meta.data.client_id !== client.id))
    return fail();
  title("Permitir que " + client.name + " leia sua lista de desejos?");
  add(
    "p",
    "Você autoriza a identificação da conta (openid) e, na Manifold, a leitura da sua lista fictícia por 15 minutos. Você pode retirar a permissão na página inicial.",
  );
  add("p", "Recurso • " + origin + "/mcp");
  add("p", "Retorno • " + redirect);
  if (client.kind !== "chatgpt")
    add(
      "p",
      "O retorno é local. Continue apenas se iniciou o teste neste dispositivo.",
    );
  if (offline)
    add(
      "p",
      "O cliente também pede renovação (offline_access). Renovar o token não estende a permissão da Manifold.",
    );
  async function choose(accept) {
    const web = (await auth.token({ query: {} })).data?.token;
    if (!web) return fail();
    if (accept) await permission({ prepare: true }, web);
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
          await permission({ client: client.id, offline, allow: accept }, web);
        },
      },
    });
  }
  button("Autorizar leitura", () => choose(true), true);
  button("Recusar e retirar permissão", () => choose(false));
}

async function run() {
  if (location.pathname === "/callback") return finish();
  const flow =
    location.pathname !== "/" && authorization(params, origin, CLIENTS);
  const { data, error } = await auth.getSession({ query: {} });
  if (error) return fail();
  if (!data?.user) {
    title("Entre com sua conta de teste");
    add(
      "p",
      "Use o Google para confirmar sua identidade. A leitura depende de uma autorização separada.",
    );
    button(
      "Entrar com Google",
      () =>
        auth.signIn.social({ provider: "google", callbackURL: location.href }),
      true,
    );
    if (flow) return;
  } else if (location.pathname === "/login") {
    if ((await auth.oauth2.continue({ selected: true })).error) fail();
    return;
  } else if (location.pathname === "/consent") {
    return consent(flow);
  } else {
    title("Conexões da sua conta de teste");
    add(
      "p",
      "Retirar a permissão bloqueia a leitura aqui, inclusive com tokens já emitidos.",
    );
    for (const client of CLIENTS)
      button("Retirar acesso de " + client.name, async () => {
        await permission({ client: client.id, offline: false, allow: false });
        title("Permissão retirada");
        home();
      });
    button("Sair do Neon", async () => {
      await auth.signOut({});
      location.replace("/");
    });
  }
  if (local)
    for (const offline of [false, true])
      button(
        offline ? "Testar renovação e revogação" : "Testar OAuth do MCP",
        async () => {
          location.assign(
            await startRequest({ ...config, offline }, sessionStorage),
          );
        },
        !offline,
      );
}
run().catch(fail);
