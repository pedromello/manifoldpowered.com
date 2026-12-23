import { z } from "zod";

const opaque = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const desktopProof = z
  .object({ state: opaque, challenge: opaque })
  .strict();
export const desktopAttempt = desktopProof.extend({
  port: z
    .string()
    .regex(/^[1-9]\d{3,4}$/)
    .refine((value) => Number(value) >= 1024 && Number(value) <= 65535),
});
export type DesktopAttempt = z.infer<typeof desktopAttempt>;
export const desktopExchange = z
  .object({ code: opaque, state: opaque, verifier: opaque })
  .strict();

export function desktopCallback(attempt: DesktopAttempt, code?: string) {
  const { port, state } = desktopAttempt.parse(attempt);
  const target = new URL(`http://127.0.0.1:${port}/callback`);
  target.searchParams.set("state", state);
  if (code === undefined) target.searchParams.set("error", "access_denied");
  else target.searchParams.set("code", opaque.parse(code));
  return target.href;
}
