import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import {
  selectionLinkDomainInputSchema,
  type SelectionLinkDomainsResponse,
} from "contracts/selection-link-domains";
import controller from "infra/controller";
import { ValidationError } from "infra/errors";
import { privateSelectionResponse } from "infra/selection-controller";
import {
  changeSelectionLinkDomain,
  listSelectionLinkDomains,
} from "models/selection_link_domains";

async function changeDomain(
  req: NextApiRequest,
  res: NextApiResponse<SelectionLinkDomainsResponse>,
  action: "add" | "remove",
) {
  const contentType = req.headers["content-type"]
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  const parsed = selectionLinkDomainInputSchema.safeParse(
    contentType === "application/json" ? req.body : undefined,
  );
  if (!parsed.success)
    throw new ValidationError({
      message: "Invalid selection link domain.",
      action: "Enter a hostname such as example.org.",
      context: parsed.error.issues,
    });

  const domains = await changeSelectionLinkDomain(
    parsed.data.hostname,
    action,
    req.context.user.id,
  );
  return res.status(200).json({ domains });
}

export default createRouter<
  NextApiRequest,
  NextApiResponse<SelectionLinkDomainsResponse>
>()
  .use((_req, res, next) => {
    privateSelectionResponse(res);
    return next();
  })
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest("read:home:any"), async (_req, res) =>
    res.status(200).json({ domains: await listSelectionLinkDomains() }),
  )
  .post(controller.canRequest("update:home:any"), (req, res) =>
    changeDomain(req, res, "add"),
  )
  .delete(controller.canRequest("update:home:any"), (req, res) =>
    changeDomain(req, res, "remove"),
  )
  .handler(controller.errorHandlers);
