import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  LoaderCircle,
  SquareTerminal,
  X,
} from "lucide-react";
import ConfirmAction from "./ConfirmAction";
import account from "./Account.module.css";
import css from "./ConnectedApps.module.css";

export type Connection = {
  id: string;
  kind: "chatgpt" | "codex" | "local";
  automatic: boolean;
  connectedAt: number;
  lastUsedAt: number | null;
};
type Props = {
  locale: "pt-BR" | "en";
  load: () => Promise<Connection[]>;
  disconnect: (id: string) => Promise<void>;
  back?: string;
};

const names = {
  chatgpt: "ChatGPT",
  codex: "Codex",
  local: "Manifold staging PKCE",
};

function AppMark({ kind }: { kind: Connection["kind"] }) {
  return (
    <span aria-hidden="true" className={css.mark} data-kind={kind}>
      {kind === "local" && <SquareTerminal size={24} />}
    </span>
  );
}

export default function ConnectedApps({
  locale,
  load,
  disconnect,
  back,
}: Props) {
  const [apps, setApps] = useState<Connection[] | null>(null);
  const [selected, setSelected] = useState<Connection | null>(null);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const [removed, setRemoved] = useState("");

  const request = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const msg = (pt: string, en: string) => (locale === "pt-BR" ? pt : en);
  const formatDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const formatTime = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
  function lastRead(at: number | null) {
    if (at === null) return msg("Nunca acessou", "Never");
    const day =
      new Date(at).toDateString() === new Date().toDateString()
        ? msg("Hoje", "Today")
        : formatDate.format(at);
    return (
      <time dateTime={new Date(at).toISOString()}>
        {day}
        {msg(" às ", " at ")}
        {formatTime.format(at)}
      </time>
    );
  }
  const reload = useCallback(async () => {
    const id = ++request.current;
    setError(false);
    try {
      const entries = await load();
      if (id === request.current) setApps(entries);
    } catch {
      if (id === request.current) {
        setError(true);
        setApps(null);
      }
    }
  }, [load]);
  useEffect(() => {
    if (selected) return;
    void reload();
    const refresh = () => {
      void reload();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [reload, selected]);
  useEffect(() => {
    if (removed) heading.current?.focus();
  }, [removed]);

  function cancel() {
    if (pending) return;
    setSelected(null);
    setError(false);
  }
  async function confirm() {
    if (!selected || pending) return;
    request.current++;
    setPending(true);
    setError(false);
    try {
      await disconnect(selected.id);
      setApps((current) =>
        (current ?? []).filter((app) => app.id !== selected.id),
      );
      setRemoved(names[selected.kind]);
      setSelected(null);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  const disconnectText = msg("Desconectar", "Disconnect");
  const title = msg("Aplicativos conectados", "Connected apps");
  const lastLabel = msg("Último acesso", "Last access");
  const renewalLabel = msg("Renovação", "Renewal");
  return (
    <section className={account.panel} aria-label={title}>
      {back && (
        <a href={back} className={account.back}>
          <ArrowLeft size={16} />
          {msg("Minha conta", "My account")}
        </a>
      )}
      <div className={account.masthead}>
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {apps?.length !== 0 && (
            <p>
              {msg(
                "Os aplicativos podem ver sua lista de desejos. Eles não podem alterá-la nem fazer compras.",
                "Apps can view your wishlist. They can’t edit it or make purchases.",
              )}
            </p>
          )}
        </div>
        <span className={css.link} aria-hidden="true" />
      </div>

      {removed && (
        <div role="status" className={account.notice}>
          <Check size={17} />
          {removed}
          {msg(" desconectado.", " disconnected.")}
          <button
            type="button"
            aria-label={msg("Fechar aviso", "Dismiss")}
            onClick={() => setRemoved("")}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {apps === null ? (
        error ? (
          <div className={account.empty} role="alert">
            <strong>
              {msg(
                "Não foi possível carregar os aplicativos.",
                "We couldn’t load your apps.",
              )}
            </strong>
            <button
              className={account.secondary}
              type="button"
              onClick={() => void reload()}
            >
              {msg("Tentar novamente", "Try again")}
            </button>
          </div>
        ) : (
          <div className={account.empty} role="status">
            <LoaderCircle className={css.spinner} size={21} />
            {msg("Carregando conexões…", "Loading connections…")}
          </div>
        )
      ) : apps.length === 0 ? (
        <div className={account.empty}>
          <strong>
            {msg("Nenhum aplicativo conectado", "No connected apps")}
          </strong>
          <p>
            {msg(
              "Quando você autorizar um aplicativo a ler sua lista, ele aparecerá aqui.",
              "Apps will appear here after you authorize them to read your wishlist.",
            )}
          </p>
        </div>
      ) : (
        <>
          <div aria-hidden="true" className={css.columns}>
            <span>{msg("Aplicativo", "App")}</span>
            <span>{lastLabel}</span>
            <span>{renewalLabel}</span>
          </div>
          <ul className={css.list} role="list">
            {apps.map((app) => (
              <li className={css.row} key={app.id}>
                <div className={css.application}>
                  <AppMark kind={app.kind} />
                  <div>
                    <strong>{names[app.kind]}</strong>
                    <time
                      dateTime={new Date(app.connectedAt).toISOString()}
                      title={
                        formatDate.format(app.connectedAt) +
                        " · " +
                        formatTime.format(app.connectedAt)
                      }
                    >
                      {msg("Desde ", "Since ")}
                      {formatDate.format(app.connectedAt)}
                    </time>
                  </div>
                </div>
                <div className={css.value}>
                  <span>{lastLabel}</span>
                  <span>{lastRead(app.lastUsedAt)}</span>
                </div>
                <div className={css.value}>
                  <span>{renewalLabel}</span>
                  <span>
                    {app.automatic
                      ? msg("Automática", "Automatic")
                      : msg("Não solicitada", "Not requested")}
                  </span>
                </div>
                <button
                  className={account.secondary}
                  type="button"
                  aria-label={disconnectText + " " + names[app.kind]}
                  onClick={() => {
                    setRemoved("");
                    setError(false);
                    setSelected(app);
                  }}
                >
                  {disconnectText}
                </button>
              </li>
            ))}
          </ul>
          {apps.some((app) => app.automatic) && (
            <details className={account.help}>
              <summary>
                {msg(
                  "Como funciona a renovação automática?",
                  "How does automatic renewal work?",
                )}
                <ChevronDown size={16} />
              </summary>
              <p>
                {msg(
                  "O app pode renovar o acesso sem pedir sua autorização a cada consulta. Se a conexão expirar, ele poderá pedir que você autorize de novo.",
                  "The app can renew its access without asking each time it reads your wishlist. If the connection expires, you may need to approve it again.",
                )}
              </p>
            </details>
          )}
        </>
      )}
      {selected && (
        <ConfirmAction
          title={
            msg("Desconectar o ", "Disconnect ") + names[selected.kind] + "?"
          }
          mark={<AppMark kind={selected.kind} />}
          pending={pending}
          cancelLabel={msg("Cancelar", "Cancel")}
          confirmLabel={
            pending ? msg("Desconectando…", "Disconnecting…") : disconnectText
          }
          onCancel={cancel}
          onConfirm={() => void confirm()}
          error={
            error
              ? msg(
                  "Não foi possível confirmar a desconexão. Tente novamente ou atualize a página.",
                  "We couldn’t confirm disconnection. Try again or reload the page.",
                )
              : undefined
          }
        >
          {msg(
            "O app perde o acesso à sua lista na hora. Seus jogos continuam salvos.",
            "The app loses access to your wishlist immediately. Your saved games stay on the list.",
          )}
        </ConfirmAction>
      )}
    </section>
  );
}
