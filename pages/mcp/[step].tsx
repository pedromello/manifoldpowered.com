import type { GetServerSideProps } from "next";
import Head from "next/head";
import { useEffect, useRef, useState } from "react";
import { googleClient, neonUrl } from "components/GoogleLogin";
import { parseRequest, checkRedirect, purpose, mcpPath } from "lib/mcp-policy";
import { ArrowRight, ShieldCheck } from "lucide-react";

type Props = { step: "login" | "consent" };
type Action = { text: string; run: () => Promise<void> };
type Screen = {
  title: string;
  summary: string;
  actions?: Action[];
  client?: string;
  offline?: boolean;
  callback?: string;
};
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

const waiting: Screen = {
  title: "Verificando a conexão",
  summary: "Aguarde enquanto conferimos a solicitação.",
};
const failed: Screen = {
  title: "Não foi possível concluir",
  summary:
    "Inicie uma nova conexão no aplicativo. Se o erro persistir, confira a seção Aplicativos conectados na sua conta.",
};

async function begin(step: Props["step"], show: (s: Screen) => void) {
  const query = new URLSearchParams(location.search);
  const issuer = neonUrl!.replace(/\/$/, "");
  const flow = parseRequest(query, location.origin + mcpPath);
  const { client, offline, redirect } = flow;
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
    show({
      title: "Conectar " + client.name,
      summary:
        "Use o mesmo login do Google vinculado à sua conta Manifold. Entrar não concede acesso à lista.",
      actions: [{ text: "Entrar com Google", run: login }],
    });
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
          title: "Entre novamente para reconectar",
          summary:
            "Esta conexão foi revogada. Uma nova sessão do Google é necessária.",
          actions: [
            {
              text: "Iniciar nova sessão",
              run: async () => {
                if ((await auth.signOut({})).error) throw new Error();
                location.reload();
              },
            },
          ],
        });
        return;
      }
      if (status !== "ready") {
        show({
          title: "Confira sua conta Manifold",
          summary:
            "Entre na loja com o Google e conclua o vínculo da sua conta. Depois, inicie uma nova conexão.",
          actions: [
            {
              text: "Abrir login da loja",
              run: async () => location.assign("/login"),
            },
          ],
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
    title: "Conectar " + client.name,
    client: client.name,
    callback: new URL(redirect).host,
    offline,
    summary:
      "Permitir que " +
      client.name +
      " leia a sua lista de desejos da Manifold?",
    actions: [
      { text: "Autorizar leitura", run: () => decide(true) },
      { text: "Recusar", run: () => decide(false) },
    ],
  });
}

export default function McpAuthorization({ step }: Props) {
  const [screen, show] = useState<Screen>(waiting);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void begin(step, show).catch(() => show(failed));
  }, [step]);
  return (
    <>
      <Head>
        <title>Conexão de aplicativo | Manifold</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <main className="flex min-h-screen items-center justify-center bg-[#100d1b] px-5 py-12 text-white">
        <section
          className="w-full max-w-md rounded-3xl border border-white/10 bg-[#1a1727] p-7 shadow-2xl sm:p-9"
          aria-live="polite"
        >
          <div className="mb-7 flex items-center gap-3 font-semibold">
            <ShieldCheck className="text-violet-300" />
            Manifold
          </div>
          <h1 className="text-2xl font-bold">{screen.title}</h1>
          <p className="mt-3 leading-relaxed text-white/80">{screen.summary}</p>
          {screen.client && (
            <>
              <div className="my-6 rounded-xl bg-white/5 p-4 text-sm leading-relaxed">
                <strong>Somente leitura</strong>
                <p className="mt-2">
                  Títulos públicos da sua lista real, até 50 por página. O
                  aplicativo não poderá alterar a lista nem fazer compras.
                </p>
                {screen.offline && (
                  <p className="mt-2">
                    O aplicativo poderá renovar o acesso automaticamente.
                  </p>
                )}
                <p className="mt-2">
                  Você pode revogar o acesso em Aplicativos conectados.
                </p>
              </div>
              <p className="break-all text-sm text-white/70">
                Retorno para {screen.callback}. Continue somente se iniciou esta
                conexão.
              </p>
            </>
          )}
          {screen.actions?.map(({ text, run }, i) => (
            <button
              type="button"
              key={text}
              className={
                "mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 font-semibold focus-visible:outline-2 " +
                (i
                  ? "border border-white/20 hover:bg-white/10"
                  : "bg-violet-600 hover:bg-violet-500")
              }
              onClick={() => {
                show(waiting);
                void run().catch(() => show(failed));
              }}
            >
              {text}
              {!i && <ArrowRight size={17} />}
            </button>
          ))}
        </section>
      </main>
    </>
  );
}
