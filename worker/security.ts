import { DurableObject } from "cloudflare:workers";
import { emptySecurityData, securityTransition, type SecurityCommand, type SecurityData } from "../lib/security-state";

export class PortalSecurity extends DurableObject {
  async fetch(request: Request) {
    const command = await request.json() as SecurityCommand;
    return this.ctx.blockConcurrencyWhile(async () => {
      const data = await this.ctx.storage.get<SecurityData>("security") ?? emptySecurityData();
      const result = securityTransition(data, command, Date.now());
      await this.ctx.storage.put("security", data);
      return Response.json(result);
    });
  }
}
