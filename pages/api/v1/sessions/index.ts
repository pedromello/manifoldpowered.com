import { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import controller from "infra/controller";
import authentication from "models/authentication";
import session from "models/session";
import authorization from "models/authorization";
import { ForbiddenError, RateLimitError } from "infra/errors";
import authRateLimit from "infra/auth_rate_limit";
import {
  loginEventContext,
  logoutEventContext,
} from "infra/product_event_context";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .post(controller.canRequest("create:session"), postHandler)
  .delete(deleteHandler)
  .handler(controller.errorHandlers);

async function postHandler(req: NextApiRequest, res: NextApiResponse) {
  const userAuthDto = req.body;

  const limit = authRateLimit.consume(req, String(userAuthDto?.email ?? ""));
  if (!limit.allowed) {
    res.setHeader("Retry-After", String(limit.retryAfterSeconds));
    throw new RateLimitError({
      message: "Too many authentication attempts",
    });
  }

  const authUser = await authentication.getUser(
    userAuthDto.email,
    userAuthDto.password,
  );

  if (!authorization.can(authUser, "create:session")) {
    throw new ForbiddenError({
      message: "You do not have permission to login",
      action: "Contact support if you believe this is an error",
    });
  }

  const newSession = await session.create(authUser.id);
  authRateLimit.reset(userAuthDto.email);

  controller.setSessionCookie(res, newSession.token);
  await loginEventContext(req, res, authUser.id);

  const secureOutputValues = authorization.filterOutput(
    authUser,
    "read:session",
    newSession,
  );

  return res.status(201).json(secureOutputValues);
}

async function deleteHandler(req: NextApiRequest, res: NextApiResponse) {
  const sessionToken = req.cookies.session_id;
  const userTryingToLogout = req.context?.user;

  const validSession = await session.findOneValidByToken(sessionToken);
  const expiredSession = await session.expireById(validSession.id);
  controller.clearSessionCookie(res);
  logoutEventContext(req, res);

  const secureOutputValues = authorization.filterOutput(
    userTryingToLogout,
    "read:session",
    expiredSession,
  );

  return res.status(200).json(secureOutputValues);
}
