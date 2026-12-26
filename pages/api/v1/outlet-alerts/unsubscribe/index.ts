import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import controller from "infra/controller";
import {
  privateSelectionResponse,
  selectionInput,
} from "infra/selection-controller";

import { unsubscribe } from "models/outlet_alert";

export default createRouter<NextApiRequest, NextApiResponse>()
  .post(async (req, res) => {
    privateSelectionResponse(res);
    const { token } = selectionInput(
      z.object({ token: z.string().uuid() }).strict(),
      req.body,
    );
    await unsubscribe(token);
    return res.status(204).end();
  })
  .handler(controller.errorHandlers);
