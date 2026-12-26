import { DurableObject } from "cloudflare:workers";
export class Counter extends DurableObject {
  ping() { return this.ctx.storage.sql.exec("SELECT 1 AS ok").one().ok; }
}
export default { fetch() { return new Response("not found", { status: 404 }); } };
