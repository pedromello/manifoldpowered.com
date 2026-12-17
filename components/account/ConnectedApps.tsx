import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CircleAlert,
  Heart,
  Link2,
  LoaderCircle,
  ShieldCheck,
  SquareTerminal,
  Unplug,
  X,
} from "lucide-react";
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
  const modal = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const msg = (pt: string, en: string) => (locale === "pt-BR" ? pt : en);
  const format = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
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
    void reload();
    const refresh = () => {
      if (!modal.current?.open) void reload();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [reload]);
  useEffect(() => {
    if (selected) modal.current?.showModal();
    else {
      modal.current?.close();
      if (removed) heading.current?.focus();
    }
  }, [selected, removed]);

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
      await reload();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  const cancelText = msg("Cancelar", "Cancel");
  const disconnectText = msg("Desconectar", "Disconnect");
  const title = msg("Aplicativos conectados", "Connected apps");
  return (
    <section className={css.panel} aria-label={title}>
      {back ? (
        <a href={back} className={css.back}>
          <ArrowLeft size={16} />
          {msg("Minha conta", "My account")}
        </a>
      ) : (
        <p className={css.eyebrow}>
          <ShieldCheck size={16} />
          {msg("Minha conta", "My account")}
        </p>
      )}
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <p className={css.intro}>
        {msg(
          "Veja quem pode consultar sua lista de desejos. Você pode retirar o acesso quando quiser.",
          "See which apps can read your wishlist. You can remove access at any time.",
        )}
      </p>
      {removed && (
        <div role="status" className={css.success}>
          <Check size={18} />
          {msg("Acesso removido de ", "Access removed for ")}
          {removed}.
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
          <div className={css.empty} role="alert">
            <CircleAlert size={28} />
            <strong>
              {msg(
                "Não foi possível carregar os aplicativos.",
                "We couldn’t load your apps.",
              )}
            </strong>
            <button
              className={css.retry}
              type="button"
              onClick={() => void reload()}
            >
              {msg("Tentar novamente", "Try again")}
            </button>
          </div>
        ) : (
          <div className={css.empty} role="status">
            <LoaderCircle className={css.spinner} size={24} />
            {msg("Carregando conexões…", "Loading connections…")}
          </div>
        )
      ) : apps.length === 0 ? (
        <div className={css.empty}>
          <span>
            <Link2 size={24} />
          </span>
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
        <ul className={css.list}>
          {apps.map((app) => (
            <li key={app.id} className={css.card}>
              <div className={css.top}>
                <AppMark kind={app.kind} />
                <div className={css.name}>
                  <strong>{names[app.kind]}</strong>
                  <span>{msg("Conectado", "Connected")}</span>
                </div>
                <button
                  type="button"
                  className={css.remove}
                  aria-label={disconnectText + " " + names[app.kind]}
                  onClick={() => {
                    setRemoved("");
                    setError(false);
                    setSelected(app);
                  }}
                >
                  {disconnectText}
                </button>
              </div>
              <div className={css.access}>
                <Heart size={16} />
                {msg("Lista de desejos", "Wishlist")}
                <span>{msg("Somente leitura", "Read only")}</span>
              </div>
              <details className={css.detail}>
                <summary>
                  {msg("Detalhes do acesso", "Access details")}
                  <ChevronDown size={16} />
                </summary>
                <dl>
                  <dt>{msg("Conectado em", "Connected on")}</dt>
                  <dd>{format.format(app.connectedAt)}</dd>
                  <dt>{msg("Última leitura", "Last read")}</dt>
                  <dd>
                    {app.lastUsedAt
                      ? format.format(app.lastUsedAt)
                      : msg("Nenhuma leitura", "Never")}
                  </dd>
                  <dt>{msg("Renovação automática", "Automatic renewal")}</dt>
                  <dd>
                    {app.automatic
                      ? msg("Autorizada", "Allowed")
                      : msg("Não solicitada", "Not requested")}
                  </dd>
                </dl>
              </details>
            </li>
          ))}
        </ul>
      )}
      {apps && apps.length > 0 && (
        <p className={css.hint}>
          <ShieldCheck size={18} />
          {msg(
            "Os aplicativos não podem fazer compras, alterar a lista ou gerenciar sua conta.",
            "Apps cannot make purchases, change your list or manage your account.",
          )}
        </p>
      )}
      <dialog
        className={css.dialog}
        ref={modal}
        aria-labelledby="remove-title"
        aria-describedby="remove-copy"
        onCancel={(event) => {
          event.preventDefault();
          cancel();
        }}
      >
        {selected && (
          <>
            <div className={css.confirmIcon}>
              <AppMark kind={selected.kind} />
              <Unplug size={19} />
            </div>
            <h2 id="remove-title">
              {disconnectText + " " + names[selected.kind]}?
            </h2>
            <p id="remove-copy">
              {msg(
                "O aplicativo perde imediatamente o acesso à sua lista de desejos. Seus jogos continuam salvos. Para conectar de novo, você precisará autorizar o acesso.",
                "The app immediately loses access to your wishlist. Your games stay saved. You’ll need to authorize access again to reconnect.",
              )}
            </p>
            {error && (
              <p className={css.failure} role="alert">
                {msg(
                  "Não foi possível confirmar a desconexão. Tente novamente ou atualize a página.",
                  "We couldn’t confirm disconnection. Try again or reload the page.",
                )}
              </p>
            )}
            <div className={css.actions}>
              <button type="button" disabled={pending} onClick={cancel}>
                {cancelText}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => void confirm()}
              >
                {pending ? msg("Removendo…", "Removing…") : disconnectText}
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
