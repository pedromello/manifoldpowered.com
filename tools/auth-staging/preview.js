import {
  account,
  consentView,
  denied,
  fail,
  login,
  resultView,
} from "./views.js";
import { openConnections, closeConnections } from "./connections.jsx";
import { allowedClients, renewalScope } from "./policy.mjs";
import { el, icon } from "./gallery.js";
import { ChevronDown } from "lucide";

// Local UI review only. No calls to authentication or to the resource server.
const [chat, codex] = allowedClients(null, true);
const local = { name: "Manifold staging PKCE", kind: "local" };
const scenes = {
  consentimento: "ChatGPT",
  codex: "Codex",
  login: "Login",
  conta: "Minha conta",
  aplicativos: "Aplicativos",
  leitura: "Leitura",
  renovacao: "Renovação",
  lista: "Lista de desejos",
  resultado: "Resultado",
  recusa: "Recusa",
  vazio: "Sem conexões",
  erro: "Link expirado",
};
const select = el("select");
select.setAttribute("aria-label", "Ver tela da simulação");
for (const [name, caption] of Object.entries(scenes))
  select.add(new Option(caption, name));
const caption = el("span");
const go = (scene) => {
  location.hash = scene;
};
select.onchange = () => go(select.value);
document
  .querySelector("header")
  .append(el("label", "picker", caption, icon(ChevronDown, 15), select));
const games = ["Órbita 1", "Farol 1"];
function sample(kind) {
  const now = Date.now();
  return {
    kind,
    id: kind,
    connectedAt: now - (kind === "chatgpt" ? 86400000 : 7200000),
    lastUsedAt: kind === "chatgpt" ? now - 120000 : null,
    automatic: true,
  };
}
const grants = new Map([
  ["chatgpt", sample("chatgpt")],
  ["codex", sample("codex")],
]);
const redirect = "https://chatgpt.com/connector_platform_oauth_redirect";
function display() {
  closeConnections();
  const scene = location.hash.slice(1);
  select.value = Object.hasOwn(scenes, scene) ? scene : "consentimento";
  caption.textContent = scenes[select.value];
  switch (select.value) {
    case "login":
      login(chat, () => go("consentimento"));
      break;
    case "conta":
      account(
        () => go("aplicativos"),
        () => go("login"),
        (offline) => go(offline ? "renovacao" : "leitura"),
      );
      break;
    case "recusa":
      denied();
      break;
    case "aplicativos":
    case "vazio":
      openConnections(
        async () => (scene === "vazio" ? [] : [...grants.values()]),
        async (id) => {
          grants.delete(id);
        },
        "#conta",
      );
      break;
    case "erro":
      fail();
      break;
    case "lista":
      resultView(games, []);
      break;
    case "resultado":
      resultView(games, [
        { label: "Mesma lista após a renovação" },
        { label: "Nova renovação bloqueada", detail: "invalid_grant" },
        { label: "Leitura após revogar a renovação", detail: "HTTP 200" },
        { label: "Leitura após retirar a permissão", detail: "HTTP 403" },
      ]);
      break;
    default: {
      const client =
        select.value === "codex"
          ? codex
          : select.value === "consentimento"
            ? chat
            : local;
      consentView(
        {
          client,
          scope: client === local ? renewalScope : "openid offline_access",
          offline: true,
          redirect:
            client === chat
              ? redirect
              : client === codex
                ? "http://127.0.0.1:51372/callback"
                : location.origin + "/callback",
        },
        (accept) => {
          if (accept && client !== local)
            grants.set(client.kind, sample(client.kind));
          go(
            !accept
              ? "recusa"
              : select.value === "renovacao"
                ? "resultado"
                : "lista",
          );
        },
      );
    }
  }
  const back = document.querySelector("main a");
  if (back) back.href = "#conta";
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", display);
display();
