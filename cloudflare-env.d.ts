declare namespace Cloudflare {
  interface Env {
    TOPDESK_BASE_URL?: string;
    TOPDESK_API_USER?: string;
    TOPDESK_API_TOKEN?: string;
    TOPDESK_OPERATOR_MAP?: string;
    PORTAL_USERS?: string;
    PORTAL_SESSION_SECRET?: string;
    PORTAL_ORIGIN?: string;
    PORTAL_SECURITY?: DurableObjectNamespace;
  }
}
