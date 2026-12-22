import { createHash, randomBytes } from "node:crypto";
import { prisma } from "infra/database";
import type { desktopExchange, desktopProof } from "contracts/desktop/google";
import type { z } from "zod";

// All three inputs are fixed-width base64url. The database never sees the
// browser code or the verifier held by the native app.
function digest(code: string, state: string, challenge: string) {
  return createHash("sha256")
    .update([code, state, challenge].join("."))
    .digest("hex");
}

export async function issueDesktopCode(
  userId: string,
  proof: z.infer<typeof desktopProof>,
) {
  const code = randomBytes(32).toString("base64url");
  await prisma.desktopLoginGrant.deleteMany({
    where: { expires_at: { lte: new Date() } },
  });
  await prisma.desktopLoginGrant.create({
    data: {
      digest: digest(code, proof.state, proof.challenge),
      user_id: userId,
      expires_at: new Date(Date.now() + 60_000),
    },
  });
  return code;
}

export async function redeemDesktopCode({
  code,
  state,
  verifier,
}: z.infer<typeof desktopExchange>) {
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  // DELETE ... RETURNING is the one-time claim, even across server instances.
  try {
    const grant = await prisma.desktopLoginGrant.delete({
      where: {
        digest: digest(code, state, challenge),
        expires_at: { gt: new Date() },
      },
    });
    return grant.user_id;
  } catch (error) {
    if ((error as { code?: string }).code === "P2025") return null;
    throw error;
  }
}
