import { env } from "cloudflare:workers";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { json } from "./http";
import type { SecurityCommand } from "./security-state";

type PortalUser = { passwordHash: string; operators: string[] };
type AuthConfig = { users: Record<string, PortalUser>; secret: string; origin: string; secure: boolean };
type Session = { sub: string; id: string; exp: number; version: string };
const loginPattern = /^[a-zA-Z0-9][a-zA-Z0-9._@-]{0,99}$/;
export const SESSION_SECONDS = 8 * 3600;

export function authConfig(): AuthConfig {
  const { PORTAL_USERS, PORTAL_SESSION_SECRET, PORTAL_ORIGIN, PORTAL_SECURITY } = env as Cloudflare.Env;
  if (!PORTAL_USERS || !PORTAL_SESSION_SECRET || !/^[a-f0-9]{64,}$/.test(PORTAL_SESSION_SECRET) || !PORTAL_ORIGIN || !PORTAL_SECURITY) throw new Error("Configuração de acesso ausente");
  const origin = new URL(PORTAL_ORIGIN);
  const local = origin.hostname === "127.0.0.1" || origin.hostname === "localhost" || origin.hostname === "[::1]";
  if (origin.origin !== PORTAL_ORIGIN || origin.username || origin.password || (origin.protocol !== "https:" && !(local && origin.protocol === "http:"))) throw new Error("Origem inválida");
  const users = JSON.parse(PORTAL_USERS) as Record<string, PortalUser>;
  if (!users || Array.isArray(users) || typeof users !== "object" || Object.keys(users).length < 1 || Object.keys(users).length > 64) throw new Error("Usuários inválidos");
  for (const [login, user] of Object.entries(users)) {
    if (!loginPattern.test(login) || !user || !/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(user.passwordHash) || !Array.isArray(user.operators) || !user.operators.length || user.operators.length > 64 || user.operators.some(op => typeof op !== "string" || !loginPattern.test(op))) throw new Error("Usuário inválido");
  }
  return { users, secret: PORTAL_SESSION_SECRET, origin: origin.origin, secure: origin.protocol === "https:" };
}

export function checkOrigin(request: Request, config: AuthConfig, mutation = false) {
  if (new URL(request.url).origin !== config.origin || request.headers.get("Sec-Fetch-Site") === "cross-site" || (mutation && request.headers.get("Origin") !== config.origin)) {
    return json({ error: "Origem não autorizada." }, 403);
  }
}

export async function securityCommand(command: SecurityCommand) {
  const namespace = (env as Cloudflare.Env).PORTAL_SECURITY;
  if (!namespace) throw new Error("Controle de acesso indisponível");
  const response = await namespace.get(namespace.idFromName("portal-security-v1")).fetch("https://security.internal/", {
    method: "POST", body: JSON.stringify(command), headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Controle de acesso indisponível");
  return await response.json() as { ok: boolean; retryAfter?: number };
}

export async function reserve(scope: "login" | "query", subject: string) {
  const id = randomUUID();
  const result = await securityCommand({ action: "reserve", scope, subject, id });
  if (!result.ok) return json({ error: "Limite de consultas atingido. Aguarde antes de tentar novamente." }, 429, { "Retry-After": String(result.retryAfter ?? 60) });
  return async () => { await securityCommand({ action: "release", subject, id }).catch(() => {}); };
}

function version(user: PortalUser) {
  return createHash("sha256").update(JSON.stringify(user)).digest("hex");
}
function signature(payload: string, config: AuthConfig) {
  return createHmac("sha256", config.secret).update(config.origin + ":" + payload).digest("base64url");
}
function cookieName(config: AuthConfig) { return config.secure ? "__Host-foco_session" : "foco_session"; }
export function sessionCookie(token: string, config: AuthConfig, maxAge = SESSION_SECONDS) {
  return `${cookieName(config)}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${config.secure ? "; Secure" : ""}`;
}
export async function createSession(login: string, config: AuthConfig) {
  const session: Session = { sub: login, id: randomUUID(), exp: Date.now() + SESSION_SECONDS * 1000, version: version(config.users[login]) };
  const stored = await securityCommand({ action: "session-create", subject: login, id: session.id, expires: session.exp });
  if (!stored.ok) throw new Error("Sessão indisponível");
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return sessionCookie(`${payload}.${signature(payload, config)}`, config);
}

export async function authenticate(request: Request) {
  const config = authConfig();
  const originError = checkOrigin(request, config);
  if (originError) return originError;
  const cookie = request.headers.get("Cookie") ?? "";
  if (cookie.length > 8192) return json({ error: "Sessão inválida." }, 401);
  const token = cookie.split(";").map(s => s.trim()).find(s => s.startsWith(cookieName(config) + "="))?.slice(cookieName(config).length + 1);
  if (!token || token.length > 2048) return json({ error: "Entre para acessar o portal." }, 401);
  const [payload, supplied, extra] = token.split(".");
  const expected = signature(payload, config);
  if (!supplied || extra || !/^[a-zA-Z0-9_-]{43}$/.test(supplied) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return json({ error: "Sessão inválida." }, 401);
  let session: Session;
  try {
    session = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!session || typeof session !== "object" || typeof session.sub !== "string") return json({ error: "Sessão inválida." }, 401);
  } catch { return json({ error: "Sessão inválida." }, 401); }
  const user = Object.hasOwn(config.users, session.sub) ? config.users[session.sub] : undefined;
  if (!user || typeof session.id !== "string" || !Number.isFinite(session.exp) || session.exp <= Date.now() || session.exp > Date.now() + SESSION_SECONDS * 1000 || session.version !== version(user)) return json({ error: "Sessão expirada. Entre novamente." }, 401);
  const stored = await securityCommand({ action: "session-check", subject: session.sub, id: session.id });
  if (!stored.ok) return json({ error: "Sessão encerrada. Entre novamente." }, 401);
  return { config, session, user };
}

export async function authorizeQuery(request: Request) {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const operator = (new URL(request.url).searchParams.get("user") ?? auth.user.operators[0]).trim();
  if (!auth.user.operators.includes(operator)) return json({ error: "Você não tem permissão para consultar este operador." }, 403);
  request.signal.throwIfAborted();
  const release = await reserve("query", auth.session.sub);
  if (release instanceof Response) return release;
  return { operator, release, signal: AbortSignal.any([request.signal, AbortSignal.timeout(45000)]) };
}

export function accessUnavailable() { return json({ error: "Acesso indisponível. Configure a autenticação e o controle de consultas no servidor." }, 503); }
