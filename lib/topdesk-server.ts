import { env } from "cloudflare:workers";
import { json } from "./http";
export { json } from "./http";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function resolveOperator(login: string) {
  const settings = env as Cloudflare.Env;
  const { TOPDESK_BASE_URL: baseUrl, TOPDESK_API_USER: apiUser, TOPDESK_API_TOKEN: token, TOPDESK_OPERATOR_MAP: operatorMap } = settings;
  if (!baseUrl || !apiUser || !token || !operatorMap) {
    return json({ configured: false, items: [] });
  }

  try {
    const base = new URL(baseUrl);
    if (base.protocol !== "https:" || base.username || base.password) {
      return json({ error: "Revise TOPDESK_BASE_URL no servidor." }, 503);
    }
    const map = JSON.parse(operatorMap);
    if (!map || typeof map !== "object" || Array.isArray(map)) {
      return json({ error: "Revise TOPDESK_OPERATOR_MAP no servidor." }, 503);
    }
    const id = Object.hasOwn(map, login) ? map[login] : undefined;
    if (typeof id !== "string" || !uuid.test(id)) {
      return json({ error: "Operador sem ID válido no mapa configurado no servidor." }, 400);
    }
    const headers = { Authorization: "Basic " + btoa(apiUser + ":" + token), Accept: "application/json" };
    return { base, id, headers };
  } catch {
    return json({ error: "Configuração do TopDesk inválida. Revise a URL e o mapa de operadores." }, 503);
  }
}

export function readTopdesk(url: URL, headers: HeadersInit, signal: AbortSignal) {
  signal.throwIfAborted();
  return fetch(url, { method: "GET", headers, redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
}

export function upstreamError(status: number, resource: string) {
  const hint = status === 401 ? "Verifique o usuário da API e a senha de aplicativo."
    : status === 403 ? "Verifique a permissão de leitura da conta da API."
    : "Verifique a disponibilidade e a URL do ambiente.";
  return json({ error: `TopDesk retornou HTTP ${status} ao consultar ${resource}. ${hint}` }, 502);
}
