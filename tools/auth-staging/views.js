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
} from "lucide";
import { el, icon, gallery } from "./gallery.js";

const main = document.querySelector("main");
gallery();

function image(src) {
  const img = el("img");
  img.src = MOUNT + "/" + src;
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
function techDetails(redirect, scope) {
  const items = el("dl");
  for (const [name, value] of [
    [
      "Recurso",
      location.origin + (REAL_WISHLIST ? MOUNT + "/wishlist" : MOUNT || "/mcp"),
    ],
    ["Retorno", redirect],
    ["Escopos", scope],
  ])
    items.append(el("dt", null, name), el("dd", null, value));
  return el(
    "details",
    "technical",
    el("summary", null, "Detalhes da conexão", icon(ChevronDown, 16)),
    items,
  );
}

export function consentView({ client, offline, redirect, scope }, choose) {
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
      REAL_WISHLIST
        ? "Ler sua lista de desejos real da Manifold"
        : "Ler sua lista de desejos",
      REAL_WISHLIST
        ? "Compartilhar até 50 títulos públicos com " +
            client.name +
            ", sem compras ou alterações."
        : "Até 50 jogos, sem compras ou alterações.",
    ),
  );
  if (offline)
    permissions.append(
      row(
        RefreshCw,
        "Manter a conexão ativa",
        "O aplicativo pode renovar o acesso automaticamente.",
      ),
    );
  const isLocal = client.kind !== "chatgpt";
  const details = el(
    "div",
    "meta",
    techDetails(redirect, scope),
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
    isLocal
      ? "Continue apenas se iniciou o teste neste dispositivo."
      : "Recusar mantém suas conexões atuais.",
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
        ? client.name + " solicita acesso de leitura. "
        : "",
      "Você pode retirar o acesso a qualquer momento em ",
      el("strong", null, "Aplicativos conectados"),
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

export function account(manage, signOut, start) {
  show(
    symbol(ShieldCheck),
    "Minha conta",
    "Consulte os aplicativos que podem ler sua lista de desejos e gerencie as permissões de cada um.",
    button(
      "Aplicativos conectados",
      manage,
      "item",
      icon(Link2),
      icon(ArrowRight, 18),
    ),
  );
  if (start) main.firstChild.append(tests(start));
  main.firstChild.append(
    button("Sair da conta", signOut, "quiet", icon(LogOut, 17)),
  );
}

export function denied() {
  show(
    symbol(CircleX),
    "Acesso recusado",
    "Nenhuma nova permissão foi concedida. Suas conexões atuais foram mantidas.",
    home(),
  );
}
export function unavailable() {
  show(
    symbol(CircleAlert, "warning"),
    "Conta indisponível para este teste",
    "Entre na loja com uma conta de teste habilitada e inicie a conexão novamente.",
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

export function resultView(games, checks, readAgain) {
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
  if (readAgain)
    content.push(
      button(
        "Consultar novamente",
        readAgain,
        "item",
        icon(RefreshCw),
        icon(ArrowRight, 18),
      ),
    );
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
