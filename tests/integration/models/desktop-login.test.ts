import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "infra/database";
import { issueDesktopCode, redeemDesktopCode } from "models/desktop-login";

const userId = randomUUID();
const state = randomBytes(32).toString("base64url");
const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");

afterAll(async () => {
  await prisma.$disconnect();
});

afterEach(async () => {
  await prisma.desktopLoginGrant.deleteMany({ where: { user_id: userId } });
});

test("only one concurrent exchange can claim a desktop sign-in", async () => {
  const code = await issueDesktopCode(userId, { state, challenge });
  const claim = { code, state, verifier };
  expect(await redeemDesktopCode({ ...claim, verifier: state })).toBeNull();
  const results = await Promise.all([
    redeemDesktopCode(claim),
    redeemDesktopCode(claim),
  ]);
  expect(results).toHaveLength(2);
  expect(results).toEqual(expect.arrayContaining([userId, null]));
});

test("expired grants cannot be exchanged and are pruned on issuance", async () => {
  const code = await issueDesktopCode(userId, { state, challenge });
  const where = { user_id: userId };
  await prisma.desktopLoginGrant.updateMany({
    where,
    data: { expires_at: new Date(0) },
  });
  expect(await redeemDesktopCode({ code, state, verifier })).toBeNull();
  await issueDesktopCode(userId, { state, challenge });
  expect(await prisma.desktopLoginGrant.count({ where })).toBe(1);
});
