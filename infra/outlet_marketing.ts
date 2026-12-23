import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { Subscriber } from "models/outlet_alert";
import type { AlertPreview } from "contracts/outlet-alerts";

type Message = Pick<
  Extract<AlertPreview, { available: true }>,
  "subject" | "title" | "description" | "outlet" | "path"
>;
const entity = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "{": "&#123;",
  "}": "&#125;",
};
function escape(value: string) {
  return value.replace(/[&<>"'{}]/g, (ch) => entity[ch as keyof typeof entity]);
}

export function renderAlert(page: Message, slot: number) {
  const origin = "https://manifoldpowered.com";
  const token = `{{{contact.manifold_alert_${slot}}}}`;
  return `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#0d0913;color:#fff;font:16px/1.5 Arial,sans-serif">
 <div style="max-width:540px;padding:32px 24px;margin:auto">
 <p style="color:#c4b5fd;font-size:13px;font-weight:bold;text-transform:uppercase">Manifold · ${escape(page.outlet)}</p>
 <h1 style="font-size:26px;line-height:1.2">${escape(page.title)}</h1>
 <p style="color:#ded9e6">${escape(page.description).replace(/\r?\n/g, "<br>")}</p>
 <p style="margin:28px 0"><a style="display:inline-block;border-radius:12px;padding:12px 18px;background:#7c3aed;color:white;font-weight:bold;text-decoration:none" href="${origin}${escape(page.path)}">Ver a seleção</a></p>
 <div style="border-top:1px solid #41384b;color:#bcb4c9;font-size:13px">
 <p>Você ativou os avisos de ${escape(page.outlet)} no Manifold.</p>
 <a style="color:#c4b5fd" href="${origin}/pt-BR/outlet-alerts/unsubscribe#${token}">Cancelar avisos desta Outlet</a> ·
 <a style="color:#c4b5fd" href="{{{RESEND_UNSUBSCRIBE_URL}}}">Cancelar todos os avisos</a>
 </div></div></body></html>`;
}

const contact = z.object({
  id: z.string().uuid(),
  email: z.string().toLowerCase(),
  unsubscribed: z.boolean(),
});
export type Contact = z.infer<typeof contact>;
const identifier = z.object({ id: z.string().uuid() });
type Request = (
  path: string,
  method?: string,
  body?: unknown,
) => Promise<unknown>;

// Separate credentials and API surface. There is deliberately no transactional fallback.
export function marketingRequest(key: string): Request {
  let next = 0;
  return async (path, method = "GET", body) => {
    if (next > Date.now()) await sleep(next - Date.now());
    next = Date.now() + 600;
    const response = await fetch("https://api.resend.com" + path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "User-Agent": "manifold-outlet-pilot/1.0",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok)
      throw new Error(`Marketing API failed (${response.status})`);
    const data = await response.json();
    // Finish the cooldown before the worker rechecks consent and commits a send.
    if (
      (path.startsWith("/segments/") || path === "/broadcasts") &&
      next > Date.now()
    )
      await sleep(next - Date.now());
    return data;
  };
}

export class OutletMarketing {
  constructor(
    private request: Request,
    private segments: [string, string],
    private from: string,
  ) {
    if (
      !from ||
      segments[0] === segments[1] ||
      !segments.every((s) => z.string().uuid().safeParse(s).success)
    )
      throw new Error("Invalid marketing configuration");
  }
  async list(slot?: number) {
    const path = slot
      ? `/segments/${this.segments[slot - 1]}/contacts`
      : "/contacts";
    const rows: Contact[] = [];
    for (;;) {
      const after = rows.at(-1)?.id;
      const response = await this.request(
        `${path}?limit=100${after ? "&after=" + after : ""}`,
      );
      const page = z
        .object({ data: z.array(contact), has_more: z.boolean() })
        .parse(response);
      rows.push(...page.data);
      if (rows.length > 1000) throw new Error("Pilot contact limit exceeded");
      if (!page.has_more) return rows;
      if (!page.data.length || rows.at(-1)?.id === after)
        throw new Error("Invalid contact cursor");
    }
  }
  async create(email: string) {
    return identifier.parse(await this.request("/contacts", "POST", { email }))
      .id;
  }
  async release(id: string) {
    const links = z
      .object({ data: z.array(identifier), has_more: z.boolean() })
      .parse(await this.request(`/contacts/${id}/segments`));
    if (links.data.length || links.has_more) return false;
    await this.request(`/contacts/${id}`, "DELETE");
    return true;
  }
  async sync(
    slot: number,
    target: Subscriber[],
    contacts: Map<string, Contact>,
    sending: boolean,
  ) {
    const segment = this.segments[slot - 1];
    const members = await this.list(slot);
    const present = new Set(members.map((c) => c.id));
    const expected = new Set(target.map((m) => m.email));
    for (const c of members) {
      if (!expected.has(c.email))
        await this.request(`/contacts/${c.id}/segments/${segment}`, "DELETE");
    }
    for (const m of target) {
      const c = contacts.get(m.email);
      if (!c || c.unsubscribed) throw new Error("Ineligible subscriber");
      if (sending)
        await this.request(`/contacts/${c.id}`, "PATCH", {
          properties: { [`manifold_alert_${slot}`]: m.token },
        });
      if (!present.has(c.id))
        await this.request(`/contacts/${c.id}/segments/${segment}`, "POST");
    }
    if (sending) {
      const actual = await this.list(slot);
      if (
        actual.length !== target.length ||
        actual.some((c) => c.unsubscribed || !expected.delete(c.email)) ||
        expected.size
      )
        throw new Error("Segment mismatch");
    }
  }
  async draft(slot: number, page: Message, job: string) {
    const result = await this.request("/broadcasts", "POST", {
      segment_id: this.segments[slot - 1],
      from: this.from,
      subject: page.subject,
      name: `Manifold ${job}`,
      html: renderAlert(page, slot),
      send: false,
    });
    return identifier.parse(result).id;
  }
  async discard(id: string) {
    await this.request(`/broadcasts/${id}`, "DELETE");
  }
  async send(id: string) {
    const result = await this.request(`/broadcasts/${id}/send`, "POST");
    if (identifier.parse(result).id !== id)
      throw new Error("Unexpected Broadcast ID");
  }
  async sent(id: string) {
    const result = await this.request(`/broadcasts/${id}`);
    return z.object({ status: z.string() }).parse(result).status === "sent";
  }
}
