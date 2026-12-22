import type { FormEvent } from "react";
import { useEffect, useState, useRef } from "react";
import GoogleLogin, { googleClient, neonUrl } from "components/GoogleLogin";
import { useRouter } from "next/router";
import Link from "next/link";
import { ArrowRight, Loader2, Mail } from "lucide-react";

import AuthLayout from "components/AuthLayout";
import { acceptProductEventContext } from "lib/product-events-client";
import { useI18n } from "lib/i18n";
import {
  desktopAttempt,
  desktopCallback,
  type DesktopAttempt,
} from "contracts/desktop/google";

type Step = "login" | "code" | "link" | "username";
function destination(value: unknown) {
  return typeof value === "string" &&
    /^\/(?![\/\\])/.test(value) &&
    !/[\r\n\t]/.test(value)
    ? value
    : "/store";
}

export default function LoginPage() {
  const router = useRouter();
  const desktop = router.pathname === "/desktop/google";
  const attempt = useRef<DesktopAttempt | null>(null);
  const googleKey = desktop ? "manifold.desktop.google" : "manifold.google";
  const { t, translateError } = useI18n();
  const [step, setStep] = useState<Step>("login");
  const [login, setLogin] = useState("");
  const [code, setCode] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [googleBusy, setGoogleBusy] = useState(false);
  const credential = useRef("");
  const started = useRef(false);
  const [username, setUsername] = useState("");
  const googleFailure = t(
    "Could not sign in with Google. Try again or use your email.",
  );

  async function startGoogle() {
    setErrorMessage("");
    setGoogleBusy(true);
    try {
      const client = await googleClient();
      const state = crypto.randomUUID();
      sessionStorage.setItem(googleKey, state);
      const url = new URL(location.href);
      if (desktop) {
        const request = desktopAttempt.parse(attempt.current);
        sessionStorage.setItem(
          googleKey + ".request",
          JSON.stringify({ state, request, expires: Date.now() + 300_000 }),
        );
        url.search = "";
        url.hash = "";
      }
      url.searchParams.delete("neon_auth_session_verifier");
      url.searchParams.set("google", state);
      const result = await client.signIn.social({
        provider: "google",
        callbackURL: url.href,
        errorCallbackURL:
          location.origin +
          location.pathname +
          "?google=cancelled" +
          (desktop ? "&attempt=" + state : ""),
      });
      if (result.error) throw new Error();
    } catch {
      setErrorMessage(googleFailure);
      setGoogleBusy(false);
    }
  }

  async function exchangeGoogle(
    details: { username?: string; code?: string } = {},
  ) {
    const request = desktop ? desktopAttempt.parse(attempt.current) : null;
    const response = await fetch("/api/v1/sessions/google", {
      method: "POST",
      credentials: desktop ? "omit" : "same-origin",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + credential.current,
      },
      body: JSON.stringify(
        request
          ? {
              ...details,
              desktop: { state: request.state, challenge: request.challenge },
            }
          : details,
      ),
    });
    if (response.status === 202) {
      const result = await response.json();
      setLogin(result.email || "");
      setStep(result.step);
      return;
    }
    if (response.status === 409) {
      setErrorMessage(t("This username is taken. Choose another one."));
      return;
    }
    if (response.status === 401 && details.code) {
      setErrorMessage(t("Invalid code. Please try again."));
      return;
    }
    if (!response.ok) throw new Error();
    credential.current = "";
    if (request) {
      const { code } = await response.json();
      if (!code) throw new Error();
      location.replace(desktopCallback(request, code));
      return;
    }
    acceptProductEventContext(response);
    await router.replace(destination(router.query.callbackUrl));
  }

  useEffect(() => {
    const reset = () => setGoogleBusy(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  useEffect(() => {
    if (!router.isReady) return;
    if (neonUrl && router.query.google) {
      if (started.current) return;
      started.current = true;
      const clean = new URL(location.href);
      clean.searchParams.delete("google");
      clean.searchParams.delete("neon_auth_session_verifier");
      void (async () => {
        let phase = "state";
        try {
          const state = sessionStorage.getItem(googleKey);
          sessionStorage.removeItem(googleKey);
          if (desktop) {
            const saved = JSON.parse(
              sessionStorage.getItem(googleKey + ".request") || "null",
            );
            sessionStorage.removeItem(googleKey + ".request");
            const cancelled = router.query.google === "cancelled";
            if (
              !state ||
              state !== saved?.state ||
              state !==
                (cancelled ? router.query.attempt : router.query.google) ||
              !(saved.expires > Date.now())
            )
              throw new Error();
            attempt.current = desktopAttempt.parse(saved.request);
            if (cancelled) {
              location.replace(desktopCallback(attempt.current));
              return;
            }
          }
          if (!state || state !== router.query.google) throw new Error();
          phase = "session";
          const client = await googleClient();
          // Let Neon complete its one-time verifier exchange before requesting a JWT.
          const current = await client.getSession({ query: {} });
          if (!current.data?.user) throw new Error();
          history.replaceState(history.state, "", clean.href);
          phase = "token";
          const result = await client.token({ query: {} });
          if (!result.data?.token) throw new Error();
          credential.current = result.data.token;
          await client.signOut({});
          phase = "exchange";
          await exchangeGoogle();
        } catch {
          if (process.env.NODE_ENV === "development")
            console.warn("Google sign-in failed at", phase);
          history.replaceState(history.state, "", clean.href);
          setErrorMessage(googleFailure);
        } finally {
          setIsCheckingSession(false);
        }
      })();
      return;
    }
    if (desktop) {
      const parsed = desktopAttempt.safeParse(router.query);
      if (parsed.success && neonUrl) attempt.current = parsed.data;
      else setErrorMessage(googleFailure);
      setIsCheckingSession(false);
      return;
    }
    let isMounted = true;

    fetch("/api/v1/user")
      .then((response) => {
        if (!isMounted) return;

        if (response.ok) {
          const callbackUrl = router.query.callbackUrl;
          router.replace(destination(callbackUrl));
          return;
        }

        setIsCheckingSession(false);
      })
      .catch(() => {
        if (isMounted) setIsCheckingSession(false);
      });

    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);

  async function handleRequestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/v1/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ login: login.trim() }),
      });

      if (!response.ok) {
        const responseBody = await response.json().catch(() => null);
        throw new Error(
          responseBody?.message || "Could not send the login code.",
        );
      }

      setStep("code");
    } catch (error) {
      setErrorMessage(
        translateError(
          error instanceof Error ? error.message : null,
          "Could not send the login code.",
        ),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleVerifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      if (step === "link" || step === "username") {
        await exchangeGoogle(step === "link" ? { code } : { username });
        return;
      }
      const response = await fetch("/api/v1/otp/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ login: login.trim(), code: code.trim() }),
      });

      if (!response.ok) {
        const responseBody = await response.json().catch(() => null);
        throw new Error(
          responseBody?.message || "Invalid code. Please try again.",
        );
      }

      const callbackUrl = router.query.callbackUrl;
      acceptProductEventContext(response);
      router.push(destination(callbackUrl));
    } catch (error) {
      if (step !== "code") {
        setErrorMessage(googleFailure);
        return;
      }
      setErrorMessage(
        translateError(
          error instanceof Error ? error.message : null,
          "Invalid code. Please try again.",
        ),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleUseDifferentAccount() {
    credential.current = "";
    setUsername("");
    setLogin("");
    setStep("login");
    setCode("");
    setErrorMessage("");
  }

  if (isCheckingSession) {
    return (
      <AuthLayout
        portal={!!neonUrl}
        title={t("Login | Manifold")}
        description={t("Log in to Manifold.")}
      >
        <div
          className="flex min-h-64 items-center justify-center"
          role="status"
        >
          <h1 className="sr-only">{t("Log in to Manifold")}</h1>
          <span className="sr-only">{t("Loading...")}</span>
          <Loader2 aria-hidden="true" className="animate-spin text-white/60" />
        </div>
      </AuthLayout>
    );
  }

  if (desktop && step === "login") {
    return (
      <AuthLayout portal title="Manifold Desktop">
        <div className="flex flex-col gap-5">
          <h1 className="text-3xl font-black">
            {t("Sign in to Manifold Desktop")}
          </h1>
          {errorMessage && <p role="alert">{errorMessage}</p>}
          {attempt.current && (
            <>
              <p className="text-sm text-white/70">
                {t(
                  "Continue only if you started this sign-in in the desktop app on this computer.",
                )}
              </p>
              <GoogleLogin
                busy={googleBusy}
                disabled={googleBusy}
                showEmail={false}
                onClick={startGoogle}
              />
              <button
                type="button"
                onClick={() =>
                  location.replace(desktopCallback(attempt.current))
                }
              >
                {t("Cancel sign-in")}
              </button>
            </>
          )}
        </div>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout
      portal={!!neonUrl}
      title={t("Login | Manifold")}
      description={t("Log in to Manifold.")}
    >
      <form
        key={step}
        className="flex flex-col gap-5"
        onSubmit={step === "login" ? handleRequestCode : handleVerifyCode}
      >
        <div>
          {!neonUrl && (
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-violet-300">
              {step === "login" ? t("Welcome back") : t("Check your inbox")}
            </p>
          )}
          <h1 className="mt-2 text-3xl leading-tight font-black tracking-[-0.025em]">
            {step === "username"
              ? t("Choose your username")
              : step === "link"
                ? t("Link your Google account")
                : step === "login"
                  ? t("Log in to Manifold")
                  : t("Enter your code")}
          </h1>
          <p className="mt-2 text-sm leading-6 text-white/70">
            {step === "username"
              ? t("Choose a name for your new Manifold account.")
              : step === "link"
                ? t(
                    "Enter the code sent to {login} to link Google to your existing account.",
                    { login },
                  )
                : step === "login" && neonUrl
                  ? t("Sign in to access your games and library.")
                  : step === "login"
                    ? t(
                        "No password needed. We will email you a one-time code.",
                      )
                    : t("We sent a six-digit code for {login}.", { login })}
          </p>
        </div>

        {step === "login" && neonUrl && (
          <GoogleLogin
            busy={googleBusy}
            disabled={isSubmitting || googleBusy}
            onClick={startGoogle}
          />
        )}
        {step === "username" ? (
          <label className="flex flex-col gap-2 text-sm">
            {t("Username")}
            <input
              className="h-12 rounded-xl border border-white/25 bg-white/5 px-4"
              autoComplete="username"
              required
              pattern="[a-zA-Z0-9]{3,30}"
              maxLength={30}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <small>
              {t(
                "Username must be 3 to 30 alphanumeric characters with no spaces.",
              )}
            </small>
          </label>
        ) : step === "login" ? (
          <label className="flex flex-col gap-2 text-sm font-semibold text-white/70">
            {t("Username or email")}
            <div className="relative">
              <Mail
                size={17}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/30"
              />
              <input
                autoComplete="username"
                required
                type="text"
                value={login}
                onChange={(event) => setLogin(event.target.value)}
                className="h-11 w-full rounded-lg border border-white/35 bg-white/[0.035] pl-10 pr-4 text-base text-white outline-none placeholder:text-white/55 sm:text-sm focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/20"
                placeholder={t("you@example.com")}
              />
            </div>
          </label>
        ) : (
          <label className="flex flex-col gap-2 text-sm font-semibold text-white/70">
            {t("Six-digit code")}
            <input
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
              minLength={6}
              pattern="[0-9]{6}"
              required
              type="text"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="h-12 w-full rounded-lg border border-white/35 bg-white/[0.035] px-4 text-center text-xl font-bold tracking-[0.35em] text-white outline-none placeholder:text-white/55 focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/20"
              placeholder="000000"
            />
          </label>
        )}

        {errorMessage && (
          <p
            className="rounded-lg border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200"
            role="alert"
          >
            {errorMessage}
          </p>
        )}

        <button
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 text-sm font-bold transition-colors hover:from-fuchsia-700 hover:to-violet-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300 disabled:cursor-progress disabled:opacity-60"
          disabled={isSubmitting || googleBusy}
          type="submit"
        >
          {isSubmitting && <Loader2 size={16} className="animate-spin" />}
          {isSubmitting
            ? step === "login"
              ? t("Sending code...")
              : t("Verifying...")
            : step === "username"
              ? t("Create an account")
              : step === "link"
                ? t("Link and sign in")
                : step === "login"
                  ? t("Send login code")
                  : t("Log in")}
          {!isSubmitting && <ArrowRight size={16} />}
        </button>

        {step !== "login" && (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleUseDifferentAccount}
            className="h-10 rounded-lg border border-white/10 text-sm font-semibold text-white/55 hover:border-white/20 hover:text-white"
          >
            {t("Use a different account")}
          </button>
        )}

        {!desktop && (
          <p className="border-t border-white/[0.08] pt-5 text-center text-sm text-white/65">
            {t("New to Manifold?")}{" "}
            <Link
              href="/signup"
              className="font-bold text-violet-300 hover:text-violet-200"
            >
              {t("Create an account")}
            </Link>
          </p>
        )}
      </form>
    </AuthLayout>
  );
}
