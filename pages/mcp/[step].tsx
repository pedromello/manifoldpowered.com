import type { GetServerSideProps } from "next";
import Head from "next/head";
import { useEffect, useRef, useState, useCallback } from "react";
import { googleClient, GoogleMark, neonUrl } from "components/GoogleLogin";
import { parseRequest, checkRedirect, purpose, mcpPath } from "lib/mcp-policy";
import {
  ArrowRight,
  CircleAlert,
  Heart,
  Link2,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { useI18n } from "lib/i18n";
import ConnectionArt from "components/account/ConnectionArt";
import css from "components/account/McpAuthorization.module.css";

type Props = { step: "login" | "consent" };
type Proceed = () => Promise<void>;
type Screen =
  | { kind: "login" | "reconnect" | "link"; client: string; proceed: Proceed }
  | {
      kind: "consent";
      client: string;
      offline: boolean;
      local: boolean;
      proceed: Proceed;
      decline: Proceed;
    }
  | { kind: "error" };
type Auth = Awaited<ReturnType<typeof googleClient>>;

export const getServerSideProps: GetServerSideProps<Props> = async ({
  params,
  res,
}) => {
  const step = params?.step;
  if (
    (step !== "login" && step !== "consent") ||
    !neonUrl ||
    process.env.MCP_DISABLE_PRIVATE === "1"
  )
    return { notFound: true };
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  return { props: { step } };
};

async function begin(step: Props["step"], show: (s: Screen) => void) {
  const query = new URLSearchParams(location.search);
  const issuer = neonUrl!.replace(/\/$/, "");
  const flow = parseRequest(query, location.origin + mcpPath);
  const { client, offline } = flow;
  const auth: Auth = await googleClient();
  const current = await auth.getSession({ query: {} });
  if (current.error) throw new Error();
  const session = current.data?.session?.id;
  const login = async () => {
    const result = await auth.signIn.social({
      provider: "google",
      callbackURL: location.href,
    });
    if (result.error) throw new Error();
  };
  if (!session) {
    show({ kind: "login", client: client.name, proceed: login });
    return;
  }
  if (step === "login") {
    const result = await auth.oauth2.continue({ selected: true });
    if (result.error) throw new Error();
    return;
  }
  const params = new URLSearchParams();
  for (const key of new Set([...query.getAll("ba_param"), "ba_param", "sig"])) {
    if (
      ["code", "token", "neon_auth_session_verifier", "access_token"].includes(
        key,
      )
    )
      throw new Error();
    for (const value of query.getAll(key)) params.append(key, value);
  }
  async function permission(action: "check" | "approve") {
    const jwt = (await auth.token({ query: {} })).data?.token;
    if (!jwt) throw new Error();
    const response = await fetch(mcpPath + "/consent", {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + jwt,
      },
      body: JSON.stringify({
        action,
        purpose,
        session,
        request: params.toString(),
      }),
    });
    if (response.status !== 403 && !response.ok) throw new Error();
    const { status } = await response.json();
    return status;
  }
  async function decide(accept: boolean) {
    if (accept) {
      const status = await permission("check");
      if (status === "new_session") {
        show({
          kind: "reconnect",
          client: client.name,
          proceed: async () => {
            if ((await auth.signOut({})).error) throw new Error();
            location.reload();
          },
        });
        return;
      }
      if (status !== "ready") {
        show({
          kind: "link",
          client: client.name,
          proceed: async () => location.assign("/login"),
        });
        return;
      }
    }
    // Neon checks the signed authorization query. Validate the entire callback
    // before the SDK navigates. No code or verifier is sent to the grants API.
    const result = await auth.oauth2.consent({
      accept,
      fetchOptions: {
        onSuccess: async ({ data }) => {
          if (!data.redirect) throw new Error();
          checkRedirect(data.url, issuer, flow, accept);
          if (accept && (await permission("approve")) !== "ready")
            throw new Error();
        },
      },
    });
    if (result.error) throw new Error();
  }
  show({
    kind: "consent",
    client: client.name,
    offline,
    local: client.kind === "codex",
    proceed: () => decide(true),
    decline: () => decide(false),
  });
}

// Keep copy and interaction states separate from the provider's signed flow.
function screenCopy(screen: Screen, pt: boolean) {
  const msg = (br: string, en: string) => (pt ? br : en);
  switch (screen.kind) {
    case "login":
      return {
        title: msg("Entrar na Manifold", "Sign in to Manifold"),
        summary: msg(
          `Use a conta Google vinculada à Manifold para conectar o ${screen.client}.`,
          `Use the Google account linked to Manifold to connect ${screen.client}.`,
        ),
        action: msg("Entrar com Google", "Sign in with Google"),
      };
    case "consent":
      return {
        title: msg(
          `Conectar ao ${screen.client}?`,
          `Connect ${screen.client}?`,
        ),
        summary: msg(
          "Você pode revogar o acesso em ",
          "You can revoke access in ",
        ),
        action: msg("Autorizar leitura", "Allow read access"),
      };
    case "link":
      return {
        title: msg("Entre na Manifold", "Sign in to Manifold"),
        summary: msg(
          `Entre na loja com o Google. Depois, volte ao ${screen.client} e tente de novo.`,
          `Sign in to the store with Google. Then try again in ${screen.client}.`,
        ),
        action: msg("Ir para a loja", "Go to the store"),
      };
    case "reconnect":
      return {
        title: msg(
          `Reconectar o ${screen.client}?`,
          `Reconnect ${screen.client}?`,
        ),
        summary: msg(
          "Entre de novo com o Google para permitir o acesso.",
          "Sign in again with Google to allow access.",
        ),
        action: msg("Entrar novamente", "Sign in again"),
      };
    case "error":
      return {
        title: msg("Não foi possível conectar", "Unable to connect"),
        summary: msg(
          "Volte ao aplicativo e inicie uma nova conexão.",
          "Go back to the app and start a new connection.",
        ),
      };
  }
}

export default function McpAuthorization({ step }: Props) {
  const { locale } = useI18n();
  const pt = locale === "pt-BR";
  const [screen, setScreen] = useState<Screen | null>(null);
  const [pending, setPending] = useState<"proceed" | "decline" | null>(null);
  const started = useRef(false);
  const submitting = useRef(false);
  const show = useCallback((next: Screen) => {
    submitting.current = false;
    setPending(null);
    setScreen(next);
  }, []);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void begin(step, show).catch(() => show({ kind: "error" }));
  }, [step, show]);
  function submit(action: "proceed" | "decline", run: Proceed) {
    if (submitting.current) return;
    submitting.current = true;
    setPending(action);
    void run().catch(() => show({ kind: "error" }));
  }
  const copy = screen && screenCopy(screen, pt);
  const busy = (
    <LoaderCircle className={css.spinner} size={18} aria-hidden="true" />
  );
  const proceedLabel =
    screen?.kind === "consent"
      ? pt
        ? "Autorizando…"
        : "Allowing access…"
      : pt
        ? "Continuando…"
        : "Continuing…";
  return (
    <>
      <Head>
        <title>
          {pt ? "Conectar aplicativo | Manifold" : "Connect app | Manifold"}
        </title>
        <meta name="robots" content="noindex,nofollow" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="theme-color" content="#0e0d13" />
      </Head>
      <div className={css.page} lang={locale}>
        <ConnectionArt pt={pt} />
        <main className={css.workspace}>
          {!screen || !copy ? (
            <p className={css.loading} role="status">
              {busy}
              {pt ? "Verificando conexão…" : "Checking connection…"}
            </p>
          ) : (
            <section
              key={screen.kind}
              className={css.card}
              aria-labelledby="connection-heading"
            >
              {screen.kind === "error" ? (
                <CircleAlert
                  size={44}
                  className={css.alert}
                  aria-hidden="true"
                />
              ) : (
                <div className={css.connection} aria-hidden="true">
                  <span className={css.manifold} />
                  <span className={css.bridge}>
                    <Link2 size={18} />
                  </span>
                  <span
                    className={
                      screen.client === "Codex" ? css.codex : css.chatgpt
                    }
                  />
                </div>
              )}
              <div role={screen.kind === "error" ? "alert" : "status"}>
                <h1 id="connection-heading">{copy.title}</h1>
                <p className={css.summary}>
                  {copy.summary}
                  {screen.kind === "consent" && (
                    <>
                      <strong>
                        {pt ? "Aplicativos conectados" : "Connected apps"}
                      </strong>
                      .
                    </>
                  )}
                </p>
              </div>
              {screen.kind === "consent" && (
                <ul className={css.permissions}>
                  <li>
                    <span>
                      <Heart size={21} aria-hidden="true" />
                    </span>
                    <div>
                      <strong>
                        {pt ? "Ler sua lista de desejos" : "Read your wishlist"}
                      </strong>
                      <p>
                        {pt
                          ? "Apenas os títulos, sem alterar a lista."
                          : "Titles only. The app can't change your list."}
                      </p>
                    </div>
                  </li>
                  {screen.offline && (
                    <li>
                      <span>
                        <RefreshCw size={20} aria-hidden="true" />
                      </span>
                      <div>
                        <strong>
                          {pt ? "Manter a conexão ativa" : "Stay connected"}
                        </strong>
                        <p>
                          {pt
                            ? "O app pode renovar o acesso automaticamente."
                            : "The app can renew access automatically."}
                        </p>
                      </div>
                    </li>
                  )}
                </ul>
              )}
              {screen.kind !== "error" && (
                <div className={css.actions} aria-live="polite">
                  {screen.kind === "consent" && (
                    <button
                      className={css.secondary}
                      type="button"
                      disabled={!!pending}
                      onClick={() => submit("decline", screen.decline)}
                    >
                      {pending === "decline" ? (
                        <>
                          {busy}
                          {pt ? "Recusando…" : "Declining…"}
                        </>
                      ) : pt ? (
                        "Recusar"
                      ) : (
                        "Decline"
                      )}
                    </button>
                  )}
                  <button
                    className={
                      screen.kind === "login" ? css.google : css.primary
                    }
                    type="button"
                    disabled={!!pending}
                    onClick={() => submit("proceed", screen.proceed)}
                  >
                    {pending === "proceed" ? (
                      <>
                        {busy}
                        {proceedLabel}
                      </>
                    ) : screen.kind === "login" ? (
                      <>
                        <GoogleMark />
                        {copy.action}
                      </>
                    ) : (
                      <>
                        {copy.action}
                        <ArrowRight size={17} aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>
              )}
              {screen.kind === "login" && (
                <p className={css.safety}>
                  {pt
                    ? "Você decide na próxima etapa se autoriza a leitura."
                    : "You decide whether to allow read access in the next step."}
                </p>
              )}
              {screen.kind === "consent" && (
                <p className={css.safety}>
                  {screen.local
                    ? pt
                      ? "Só autorize se você iniciou a conexão neste dispositivo."
                      : "Only approve a connection you started on this device."
                    : pt
                      ? "Só autorize se você iniciou esta conexão."
                      : "Only allow access if you started this connection."}
                </p>
              )}
            </section>
          )}
        </main>
      </div>
    </>
  );
}
