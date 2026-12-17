import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleX,
  Heart,
  Link2,
  LoaderCircle,
  LogOut,
  RefreshCw,
  ShieldCheck,
  SquareTerminal,
  UserRound,
  Unplug,
} from "lucide";
import { el, icon, gallery } from "./gallery.js";

const main = document.querySelector("main");
gallery();

function image(src) {
  const img = el("img");
  img.src = "/" + src;
  img.alt = "";
  return img;
}
function appIcon(kind) {
  const mark = {
    chatgpt: "openai.svg",
    codex: "codex.svg",
    manifold: "brand.png",
    google: "google.svg",
  }[kind];
  return el(
    "span",
    "app-icon " + kind,
    mark ? image(mark) : icon(SquareTerminal, 29),
  );
}

function connection(kind) {
  return el(
    "div",
    "connection",
    appIcon("manifold"),
    el("span", "bridge", icon(Link2, 18)),
    appIcon(kind),
  );
}
function symbol(shape, tone = "") {
  return el("div", "symbol " + tone, icon(shape, 29));
}

function show(emblem, title, description, ...children) {
  document.title = title + " · Manifold";
  const heading = el("h1", null, title);
  const section = el("section", "screen", emblem, heading);
  if (description) section.append(el("p", "lead", description));
  section.append(...children);
  const restoreFocus = main.contains(document.activeElement);
  main.replaceChildren(section);
  if (restoreFocus) main.focus({ preventScroll: true });
}

function button(text, action, style = "secondary", start = null, end = null) {
  const btn = el("button", "action " + style);
  if (start) btn.append(start);
  btn.append(el("span", null, text));
  if (end) btn.append(end);
  btn.type = "button";
  btn.onclick = async () => {
    const group = main.querySelectorAll("button");
    for (const item of group) item.disabled = true;
    btn.setAttribute("aria-busy", "true");
    const loader = icon(LoaderCircle);
    loader.classList.add("spinner");
    btn.append(loader);
    try {
      if ((await action())?.error) fail();
    } catch {
      fail();
    } finally {
      loader.remove();
      btn.removeAttribute("aria-busy");
      for (const item of group) item.disabled = false;
    }
  };
  return btn;
}

function row(shape, title, text) {
  return el(
    "li",
    "permission",
    el("span", "badge", icon(shape, 21)),
    el("div", null, el("strong", null, title), el("p", null, text)),
  );
}
function home() {
  const link = el(
    "a",
    "action secondary",
    icon(ArrowLeft, 17),
    "Voltar ao início",
  );
  link.href = "/";
  return link;
}
function techDetails(redirect, offline) {
  const items = el("dl");
  for (const [name, value] of [
    ["Recurso", location.origin + "/mcp"],
    ["Retorno", redirect],
    ["Escopos", offline ? "openid offline_access" : "openid"],
  ])
    items.append(el("dt", null, name), el("dd", null, value));
  return el(
    "details",
    "technical",
    el("summary", null, "Detalhes da conexão", icon(ChevronDown, 16)),
    items,
  );
}

export function consentView({ client, offline, redirect }, choose) {
  const permissions = el(
    "ul",
    "permissions",
    row(
      UserRound,
      "Identificar sua conta",
      "Seu e-mail não será compartilhado.",
    ),
    row(
      Heart,
      "Ler sua lista de desejos",
      "Até 50 jogos, sem compras ou alterações.",
    ),
  );
  if (offline)
    permissions.append(
      row(
        RefreshCw,
        "Renovar a conexão",
        "A renovação não estende o prazo de leitura.",
      ),
    );
  const isLocal = client.kind !== "chatgpt";
  const details = el(
    "div",
    "meta",
    techDetails(redirect, offline),
    el("span", "return", new URL(redirect).host),
  );
  const actions = el(
    "div",
    "actions",
    button("Recusar", () => choose(false)),
    button(
      "Autorizar leitura",
      () => choose(true),
      "primary",
      null,
      icon(ArrowRight, 19),
    ),
  );
  const note = el(
    "p",
    "note",
    isLocal ? "Continue apenas se iniciou o teste neste dispositivo. " : "",
    "Recusar também retira o acesso anterior deste aplicativo.",
  );
  show(
    connection(client.kind),
    "Conectar " +
      (client.kind === "local" ? "ao cliente de teste" : "ao " + client.name) +
      "?",
    el(
      "span",
      null,
      client.kind === "local"
        ? client.name + " solicita acesso à lista por "
        : "O acesso à sua lista expira em ",
      el("strong", null, "15 minutos"),
      ".",
    ),
    permissions,
    details,
    actions,
    note,
  );
}

function tests(start) {
  const group = el("div", "test-links", el("span", "label", "Testes locais"));
  group.append(
    button(
      "Testar OAuth do MCP",
      () => start(false),
      "item",
      icon(SquareTerminal, 19),
      icon(ArrowRight, 17),
    ),
    button(
      "Testar renovação e revogação",
      () => start(true),
      "item",
      icon(RefreshCw, 19),
      icon(ArrowRight, 17),
    ),
  );
  return group;
}

export function login(client, signIn, start) {
  const google = button(
    "Entrar com Google",
    signIn,
    "google-login",
    image("google.svg"),
  );
  show(
    client ? connection(client.kind) : appIcon("manifold"),
    "Entrar na Manifold",
    client
      ? "Confirme sua identidade antes de decidir se o " +
          client.name +
          " pode ler sua lista de desejos."
      : "Use sua conta de teste para gerenciar as conexões da sua lista de desejos.",
    google,
    el(
      "p",
      "note",
      "Entrar não autoriza a leitura. Você decide na próxima etapa.",
    ),
  );
  if (start) main.firstChild.append(tests(start));
}

export function account(clients, revoke, signOut, start) {
  const list = el("div", "clients");
  for (const client of clients) {
    const remove = button("Retirar acesso", () => revoke(client), "compact");
    remove.setAttribute("aria-label", "Retirar acesso de " + client.name);
    list.append(
      el(
        "div",
        "client",
        appIcon(client.kind),
        el("strong", null, client.name),
        remove,
      ),
    );
  }
  show(
    symbol(ShieldCheck),
    "Suas conexões",
    "Retire a permissão de um aplicativo para bloquear novas consultas à sua lista.",
    list,
  );
  if (start) main.firstChild.append(tests(start));
  main.firstChild.append(
    button("Sair da conta", signOut, "quiet", icon(LogOut, 17)),
  );
}

export function revoked() {
  show(
    symbol(Unplug),
    "Permissão retirada",
    "O aplicativo perdeu o acesso à sua lista de desejos.",
    home(),
  );
}
export function denied() {
  show(
    symbol(CircleX),
    "Acesso recusado",
    "O aplicativo não recebeu acesso à sua lista de desejos.",
    home(),
  );
}
export function fail() {
  show(
    symbol(CircleAlert, "warning"),
    "Não foi possível concluir",
    "O link pode ter expirado. Volte ao início e tente novamente com sua conta de teste.",
    home(),
  );
}
export function loading() {
  show(
    symbol(LoaderCircle, "loading"),
    "Verificando o acesso",
    "Aguarde enquanto conferimos a autorização.",
  );
}

export function resultView(games, checks) {
  const successful =
    Array.isArray(games) && !checks.some((check) => check.failed);
  const content = [];
  if (games) {
    const list = el("ul", "games");
    if (!games.length) list.append(el("li", null, "Sua lista está vazia."));
    for (const game of games) {
      const cover = game.startsWith("Órbita ")
        ? image("orbita.webp")
        : game.startsWith("Farol ")
          ? image("farol.webp")
          : icon(Heart);
      list.append(
        el("li", null, cover, el("strong", null, game), icon(Heart, 17)),
      );
    }
    content.push(list);
  }
  if (checks.length) {
    const list = el("ul", "checks");
    for (const { label, detail, failed } of checks) {
      const item = el(
        "li",
        failed ? "warning" : "",
        icon(failed ? CircleAlert : Check, 16),
        el("span", null, label),
      );
      if (detail) item.append(el("code", null, detail));
      list.append(item);
    }
    content.push(list);
  }
  show(
    symbol(
      successful ? CircleCheck : CircleAlert,
      successful ? "success" : "warning",
    ),
    successful ? "Leitura concluída" : "Teste incompleto",
    games
      ? "Jogos encontrados na sua lista de desejos."
      : "Não foi possível consultar a lista de desejos.",
    ...content,
    home(),
  );
}
