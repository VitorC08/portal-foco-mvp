import handler from "vinext/server/fetch-handler";
import { authConfig, checkOrigin, accessUnavailable } from "../lib/auth";
import { securityHeaders } from "../lib/http";
export { PortalSecurity } from "./security";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    try {
      const config = authConfig();
      const originError = checkOrigin(request, config);
      if (originError) return originError;
      const response = await handler.fetch(request, env, ctx);
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);
      if (config.secure) headers.set("Strict-Transport-Security", "max-age=31536000");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch { return accessUnavailable(); }
  },
};
export default worker;
