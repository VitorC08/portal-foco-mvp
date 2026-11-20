import { authConfig, authenticate, checkOrigin, createSession, accessUnavailable, reserve, securityCommand, sessionCookie } from "../../../lib/auth";
import { json, limitedJson } from "../../../lib/http";
import { verifyPassword } from "../../../lib/password";

export async function GET(request: Request) {
  try {
    const auth = await authenticate(request);
    if (auth instanceof Response) return auth;
    return json({ login: auth.session.sub, operators: auth.user.operators });
  } catch { return accessUnavailable(); }
}

export async function POST(request: Request) {
  let release: (() => Promise<void>) | undefined;
  try {
    const config = authConfig();
    const originError = checkOrigin(request, config, true);
    if (originError) return originError;
    if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return json({ error: "Formato inválido." }, 415);
    let body: { login?: unknown; password?: unknown };
    try { body = await limitedJson(request, 4096); } catch { return json({ error: "Dados de acesso inválidos." }, 400); }
    if (!body || typeof body.login !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._@-]{0,99}$/.test(body.login) || typeof body.password !== "string" || body.password.length > 256) return json({ error: "Login ou senha inválidos." }, 401);
    request.signal.throwIfAborted();
    const permit = await reserve("login", body.login);
    if (permit instanceof Response) return permit;
    release = permit;
    const user = Object.hasOwn(config.users, body.login) ? config.users[body.login] : undefined;
    // Unknown accounts pay the same KDF cost to avoid a password timing oracle.
    const encoded = user?.passwordHash ?? `scrypt$${"0".repeat(32)}$${"0".repeat(64)}`;
    const valid = await verifyPassword(body.password, encoded);
    if (!valid || !user) return json({ error: "Login ou senha inválidos." }, 401);
    request.signal.throwIfAborted();
    const cookie = await createSession(body.login, config);
    return json({ login: body.login, operators: user.operators }, 200, { "Set-Cookie": cookie });
  } catch { return accessUnavailable(); }
  finally { await release?.(); }
}

export async function DELETE(request: Request) {
  try {
    const auth = await authenticate(request);
    if (auth instanceof Response) return auth;
    const originError = checkOrigin(request, auth.config, true);
    if (originError) return originError;
    await securityCommand({ action: "session-delete", subject: auth.session.sub, id: auth.session.id });
    return json({ signedOut: true }, 200, { "Set-Cookie": sessionCookie("", auth.config, 0) });
  } catch { return accessUnavailable(); }
}
