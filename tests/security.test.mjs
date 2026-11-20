import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

globalThis.__portalTestEnv = {};
const { hashPassword, verifyPassword } = await import("../lib/password.ts");
const { PortalSecurity } = await import("../worker/security.ts");
const { emptySecurityData, securityTransition } = await import("../lib/security-state.ts");
const session = await import("../app/api/session/route.ts");
const incidents = await import("../app/api/incidents/route.ts");
const times = await import("../app/api/time-registrations/route.ts");
const { limitedJson } = await import("../lib/http.ts");
const { csvCell } = await import("../lib/csv.ts");

const password = "uma senha fictícia de teste";
const hash = await hashPassword(password);
const originalFetch = globalThis.fetch;
const env = globalThis.__portalTestEnv;
let upstreamCalls;
let stored;

function storageContext() {
  let pending = Promise.resolve();
  return {
    storage: { get: async key => structuredClone(stored.get(key)), put: async (key, value) => { stored.set(key, structuredClone(value)); } },
    blockConcurrencyWhile(callback) {
      const current = pending.then(callback);
      pending = current.catch(() => {});
      return current;
    },
  };
}

beforeEach(() => {
  for (const key of Object.keys(env)) delete env[key];
  stored = new Map(); upstreamCalls = 0;
  const object = new PortalSecurity(storageContext());
  env.PORTAL_SECURITY = { idFromName: name => name, get: () => ({ fetch: (url, options) => object.fetch(new Request(url, options)) }) };
  env.PORTAL_ORIGIN = "http://127.0.0.1:5173";
  env.PORTAL_SESSION_SECRET = "a".repeat(64);
  env.PORTAL_USERS = JSON.stringify({ alice: { passwordHash: hash, operators: ["alice"] }, bob: { passwordHash: hash, operators: ["bob"] } });
  env.TOPDESK_BASE_URL = "https://topdesk.example.invalid";
  env.TOPDESK_API_USER = "dummy"; env.TOPDESK_API_TOKEN = "dummy";
  env.TOPDESK_OPERATOR_MAP = JSON.stringify({ alice: "11111111-1111-1111-1111-111111111111", bob: "22222222-2222-2222-2222-222222222222" });
  globalThis.fetch = async () => { upstreamCalls++; return Response.json([]); };
});
after(() => { globalThis.fetch = originalFetch; });

function request(path, options = {}) {
  return new Request(env.PORTAL_ORIGIN + path, options);
}
async function signIn(login = "alice", chosen = password) {
  return session.POST(request("/api/session", { method: "POST", headers: { Origin: env.PORTAL_ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ login, password: chosen }) }));
}
async function cookie() {
  const response = await signIn();
  assert.equal(response.status, 200);
  return response.headers.get("Set-Cookie").split(";")[0];
}

test("hash de senha usa salt aleatório e verifica somente a senha correta", async () => {
  assert.notEqual(await hashPassword(password), hash);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("errada", hash), false);
});

test("APIs recusam visitantes sem sessão antes de consultar o Topdesk", async () => {
  for (const [route, path] of [[incidents, "/api/incidents?user=alice"], [times, "/api/time-registrations?user=alice&start=2026-11-01&end=2026-11-20"]]) {
    assert.equal((await route.GET(request(path))).status, 401);
  }
  assert.equal(upstreamCalls, 0);
});

test("configuração incompleta ou origem HTTP remota bloqueia acesso", async () => {
  for (const key of ["PORTAL_USERS", "PORTAL_SESSION_SECRET", "PORTAL_ORIGIN", "PORTAL_SECURITY"]) {
    const saved = env[key]; delete env[key];
    assert.equal((await session.GET(new Request("http://127.0.0.1:5173/api/session"))).status, 503);
    env[key] = saved;
  }
  env.PORTAL_ORIGIN = "http://portal.example.invalid";
  assert.equal((await session.GET(request("/api/session"))).status, 503);
  assert.equal(upstreamCalls, 0);
});

test("login entrega cookie HttpOnly/SameSite e somente operadores autorizados", async () => {
  const response = await signIn();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Set-Cookie"), /HttpOnly; SameSite=Strict; Path=\/; Max-Age=28800/);
  assert.deepEqual(await response.json(), { login: "alice", operators: ["alice"] });
});

test("HTTPS usa cookie __Host com Secure", async () => {
  env.PORTAL_ORIGIN = "https://portal.example.invalid";
  const response = await signIn();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Set-Cookie"), /^__Host-foco_session=/);
  assert.match(response.headers.get("Set-Cookie"), /; Secure$/);
});

test("senha incorreta e conta inexistente recebem a mesma falha", async () => {
  const a = await signIn("alice", "errada");
  const b = await signIn("nao.existe", "errada");
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.deepEqual(await a.json(), await b.json());
});

test("login rejeita CSRF, corpo grande e tipo de conteúdo indevido", async () => {
  const base = { method: "POST", headers: { Origin: "https://attacker.invalid", "Content-Type": "application/json" }, body: "{}" };
  assert.equal((await session.POST(request("/api/session", base))).status, 403);
  assert.equal((await session.POST(request("/api/session", { ...base, headers: { Origin: env.PORTAL_ORIGIN, "Content-Type": "text/plain" } }))).status, 415);
  assert.equal((await session.POST(request("/api/session", { ...base, headers: { Origin: env.PORTAL_ORIGIN, "Content-Type": "application/json" }, body: "x".repeat(5000) }))).status, 400);
});

test("operador alheio é negado inclusive quando está no mapa Topdesk", async () => {
  const auth = await cookie();
  for (const [route, path] of [[incidents, "/api/incidents?user=bob"], [times, "/api/time-registrations?user=bob&start=2026-11-01&end=2026-11-20"]]) {
    assert.equal((await route.GET(request(path, { headers: { Cookie: auth } }))).status, 403);
  }
  assert.equal(upstreamCalls, 0);
});

test("consulta autorizada funciona e a resposta não contém credenciais", async () => {
  const auth = await cookie();
  globalThis.fetch = async (url, options) => {
    upstreamCalls++;
    assert.equal(new URL(url).searchParams.get("query"), "operator.id=='11111111-1111-1111-1111-111111111111'");
    assert.ok(options.headers.Authorization.startsWith("Basic "));
    assert.equal(options.redirect, "manual");
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json([{ id: "fake", number: "TEST", briefDescription: "Teste", creationDate: "2026-11-01", completed: false, closed: false }]);
  };
  const response = await incidents.GET(request("/api/incidents", { headers: { Cookie: auth } }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.text();
  assert.ok(body.includes("TEST")); assert.ok(!body.includes("dummy")); assert.ok(!body.includes(hash));
  assert.equal(upstreamCalls, 1);
});

test("sessão adulterada, expirada e sem registro é rejeitada", async () => {
  const auth = await cookie();
  assert.equal((await session.GET(request("/api/session", { headers: { Cookie: auth + "x" } }))).status, 401);
  const name = auth.split("=")[0];
  const signed = data => {
    const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
    const sig = createHmac("sha256", env.PORTAL_SESSION_SECRET).update(env.PORTAL_ORIGIN + ":" + payload).digest("base64url");
    return name + "=" + payload + "." + sig;
  };
  const actual = JSON.parse(Buffer.from(auth.split("=")[1].split(".")[0], "base64url"));
  for (const value of [null, { ...actual, exp: Date.now() - 1 }, { ...actual, id: "missing" }]) {
    assert.equal((await session.GET(request("/api/session", { headers: { Cookie: signed(value) } }))).status, 401);
  }
});

test("mudança de senha/permissões invalida sessões existentes", async () => {
  const auth = await cookie();
  const users = JSON.parse(env.PORTAL_USERS); users.alice.operators = ["bob"];
  env.PORTAL_USERS = JSON.stringify(users);
  assert.equal((await session.GET(request("/api/session", { headers: { Cookie: auth } }))).status, 401);
});

test("logout exige mesma origem e revoga também uma cópia do cookie", async () => {
  const auth = await cookie();
  assert.equal((await session.DELETE(request("/api/session", { method: "DELETE", headers: { Cookie: auth, Origin: "https://attacker.invalid" } }))).status, 403);
  const response = await session.DELETE(request("/api/session", { method: "DELETE", headers: { Cookie: auth, Origin: env.PORTAL_ORIGIN } }));
  assert.equal(response.status, 200); assert.match(response.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal((await session.GET(request("/api/session", { headers: { Cookie: auth } }))).status, 401);
});

test("cinco tentativas de login bloqueiam a próxima com Retry-After", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await signIn("alice", "errada")).status, 401);
  const response = await signIn();
  assert.equal(response.status, 429); assert.ok(Number(response.headers.get("Retry-After")) > 0);
});

test("36 requisições paralelas respeitam o limite de 3 consultas por conta", async () => {
  const auth = await cookie();
  const releases = [];
  globalThis.fetch = () => { upstreamCalls++; return new Promise(resolve => releases.push(() => resolve(Response.json([])))); };
  const requests = Array.from({ length: 36 }, () => incidents.GET(request("/api/incidents", { headers: { Cookie: auth } })));
  // Let admissions finish without releasing upstream work.
  for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(upstreamCalls, 3);
  for (const release of releases) release();
  const responses = await Promise.all(requests);
  assert.equal(responses.filter(r => r.status === 200).length, 3);
  assert.equal(responses.filter(r => r.status === 429).length, 33);
});

test("frequência de consultas é preservada entre chamadas e expira após a janela", () => {
  const data = emptySecurityData();
  for (let i = 0; i < 30; i++) {
    assert.equal(securityTransition(data, { action: "reserve", scope: "query", subject: "alice", id: String(i) }, 1000).ok, true);
    securityTransition(data, { action: "release", subject: "alice", id: String(i) }, 1000);
  }
  assert.equal(securityTransition(data, { action: "reserve", scope: "query", subject: "alice", id: "blocked" }, 1000).ok, false);
  assert.equal(securityTransition(data, { action: "reserve", scope: "query", subject: "alice", id: "new" }, 61001).ok, true);
});

test("limite global vale para contas diferentes e leases abandonados expiram", () => {
  const data = emptySecurityData();
  for (let i = 0; i < 8; i++) assert.equal(securityTransition(data, { action: "reserve", scope: "query", subject: "u" + i, id: String(i) }, 1000).ok, true);
  assert.equal(securityTransition(data, { action: "reserve", scope: "query", subject: "other", id: "x" }, 1000).ok, false);
  assert.equal(securityTransition(data, { action: "reserve", scope: "query", subject: "other", id: "x" }, 66001).ok, true);
});

test("uma conta chamada global não compartilha o contador agregado", () => {
  const data = emptySecurityData();
  securityTransition(data, { action: "reserve", scope: "query", subject: "global", id: "one" }, 1000);
  assert.equal(data.counters["query:global"].count, 1);
  assert.equal(data.counters["query:account:global"].count, 1);
});

test("falha do Durable Object bloqueia consultas sem fallback permissivo", async () => {
  const auth = await cookie();
  env.PORTAL_SECURITY.get = () => ({ fetch: async () => { throw new Error("offline"); } });
  assert.equal((await incidents.GET(request("/api/incidents", { headers: { Cookie: auth } }))).status, 503);
  assert.equal(upstreamCalls, 0);
});

test("períodos inválidos ou acima de 366 dias não chegam ao Topdesk", async () => {
  const auth = await cookie();
  for (const range of ["start=1900-01-01&end=9999-12-30", "start=2026-02-30&end=2026-03-01", "start=2026-12-01&end=2026-11-01"]) {
    assert.equal((await times.GET(request("/api/time-registrations?" + range, { headers: { Cookie: auth } }))).status, 400);
  }
  assert.equal(upstreamCalls, 0);
});

test("apontamentos param em 10 páginas sem devolver totais parciais", async () => {
  const auth = await cookie();
  globalThis.fetch = async () => { upstreamCalls++; return Response.json({ results: [], next: "?page=" + upstreamCalls }); };
  const response = await times.GET(request("/api/time-registrations?start=2026-11-01&end=2026-11-20", { headers: { Cookie: auth } }));
  assert.equal(response.status, 422); assert.equal(upstreamCalls, 10);
  assert.equal((await response.json()).items, undefined);
});

test("paginação não envia credenciais a outro host", async () => {
  const auth = await cookie();
  globalThis.fetch = async () => { upstreamCalls++; return Response.json({ results: [], next: "https://attacker.invalid/tas/api/incidents/timeregistrations" }); };
  assert.equal((await times.GET(request("/api/time-registrations?start=2026-11-01&end=2026-11-20", { headers: { Cookie: auth } }))).status, 502);
  assert.equal(upstreamCalls, 1);
});

test("paginação mantém o operador e o período autorizados mesmo quando next os altera", async () => {
  const auth = await cookie();
  let firstQuery;
  globalThis.fetch = async url => {
    upstreamCalls++;
    const query = new URL(url).searchParams.get("query");
    if (upstreamCalls === 1) {
      firstQuery = query;
      return Response.json({ results: [], next: "?pageStart=1000&query=operator.id=='22222222-2222-2222-2222-222222222222'&pageSize=999999" });
    }
    assert.equal(query, firstQuery);
    assert.equal(new URL(url).searchParams.get("pageSize"), "1000");
    return Response.json({ results: [] });
  };
  assert.equal((await times.GET(request("/api/time-registrations?start=2026-11-01&end=2026-11-20", { headers: { Cookie: auth } }))).status, 200);
  assert.equal(upstreamCalls, 2);
});

test("cancelamento recebido impede novas chamadas upstream", async () => {
  const auth = await cookie();
  const controller = new AbortController();
  globalThis.fetch = async () => {
    upstreamCalls++; controller.abort();
    return Response.json(Array.from({ length: 1000 }, (_, i) => ({ id: String(i) })));
  };
  const response = await incidents.GET(request("/api/incidents", { signal: controller.signal, headers: { Cookie: auth } }));
  assert.equal(response.status, 502); assert.equal(upstreamCalls, 1);
});

test("limite do corpo funciona sem Content-Length", async () => {
  let cancelled = false;
  const stream = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(2048)); }, cancel() { cancelled = true; } });
  await assert.rejects(() => limitedJson(new Response(stream), 1024));
  assert.equal(cancelled, true);
});

test("CSV neutraliza fórmulas, controles e mantém aspas/separadores na célula", () => {
  for (const value of ["=1+1", "+1", "-1", "@SUM(1)", "\t=1+1", "\r=1+1", "\n=1+1", "  =1+1", "＝1+1"]) assert.ok(csvCell(value).startsWith('"\''));
  assert.equal(csvCell('texto;"teste"'), '"texto;""teste"""');
  assert.equal(csvCell("normal"), '"normal"');
});
