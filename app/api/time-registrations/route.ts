import { json, readTopdesk, resolveOperator, upstreamError } from "../../../lib/topdesk-server";
import { authorizeQuery, accessUnavailable } from "../../../lib/auth";
import { limitedJson } from "../../../lib/http";

type Entry = { id: string; timeSpent?: number; entryDate?: string; creationDate?: string; parent?: { id?: string } };

function validDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  let access;
  try { access = await authorizeQuery(request); } catch { return accessUnavailable(); }
  if (access instanceof Response) return access;
  const { operator: user, signal, release } = access;
  try {
    const params = new URL(request.url).searchParams;
    const config = resolveOperator(user);
    if (config instanceof Response) return config;
    const start = params.get("start") || "";
    const end = params.get("end") || "";
    if (!validDay(start) || !validDay(end) || start > end) return json({ error: "Período inválido." }, 400);
    if ((Date.parse(end) - Date.parse(start)) / 86400000 + 1 > 366) return json({ error: "Consulte no máximo 366 dias por vez." }, 400);

    const from = new Date(start + "T00:00:00-03:00");
    const until = new Date(end + "T00:00:00-03:00");
    until.setUTCDate(until.getUTCDate() + 1);

    const endpoint = new URL("/tas/api/incidents/timeregistrations", config.base);
    let url = new URL(endpoint);
    const query = `operator.id=='${config.id}';entryDate=ge=${from.toISOString()};entryDate=lt=${until.toISOString()}`;
    url.searchParams.set("query", query);
    url.searchParams.set("fields", "id,timeSpent,entryDate,creationDate,operator.id,parent.id");
    url.searchParams.set("sort", "entryDate:asc,id:asc");
    url.searchParams.set("pageSize", "1000");
    url.searchParams.set("pageStart", "0");
    const result: Entry[] = [];
    const visited = new Set<string>();

    try {
      for (;;) {
        if (visited.size >= 10) return json({ error: "Limite de 10 páginas atingido. Reduza o período." }, 422);
        if (visited.has(url.href) || url.origin !== endpoint.origin || url.pathname !== endpoint.pathname || url.username || url.password) {
          throw new Error("Paginação inválida");
        }
        visited.add(url.href);
        const response = await readTopdesk(url, config.headers, signal);
        if (!response.ok) return upstreamError(response.status, "os apontamentos");
        if (response.status === 204) break;
        const body = await limitedJson<{ results: Entry[]; next?: string }>(response, 2 * 1024 * 1024);
        if (!Array.isArray(body.results)) throw new Error("Formato inesperado");
        if (result.length + body.results.length > 10000) {
          return json({ error: "O volume de apontamentos ultrapassou o limite da consulta. Reduza o período." }, 422);
        }
        result.push(...body.results);
        if (!body.next) break;
        if (typeof body.next !== "string") throw new Error("Paginação inválida");
        url = new URL(body.next, url);
        // Pagination may change the cursor, never the authorized scope or field limits.
        url.searchParams.set("query", query);
        url.searchParams.set("fields", "id,timeSpent,entryDate,creationDate,operator.id,parent.id");
        url.searchParams.set("pageSize", "1000");
        url.searchParams.set("sort", "entryDate:asc,id:asc");
      }

      return json({ configured: true, syncedAt: new Date().toISOString(), items: result.map(i => ({
        id: i.id, incidentId: i.parent?.id || "", entryDate: i.entryDate || null, creationDate: i.creationDate || null,
        seconds: typeof i.timeSpent === "number" && Number.isFinite(i.timeSpent) ? i.timeSpent : null,
      })) });
    } catch {
      return json({ error: "Não foi possível ler os apontamentos do TopDesk. Verifique a conexão e tente novamente." }, 502);
    }
  } finally { await release(); }
}
