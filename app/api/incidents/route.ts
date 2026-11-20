import { json, readTopdesk, resolveOperator, upstreamError } from "../../../lib/topdesk-server";
import { authorizeQuery, accessUnavailable } from "../../../lib/auth";
import { limitedJson } from "../../../lib/http";

type Incident = {
  id: string;
  number: string;
  briefDescription: string;
  category?: { name?: string };
  creationDate: string;
  completedDate?: string;
  closedDate?: string;
  completed: boolean;
  closed: boolean;
  timeSpent?: number;
};

export async function GET(request: Request) {
  let access;
  try { access = await authorizeQuery(request); } catch { return accessUnavailable(); }
  if (access instanceof Response) return access;
  const { operator: user, signal, release } = access;
  try {
    const params = new URL(request.url).searchParams;
    const config = resolveOperator(user);
    if (config instanceof Response) return config;

    const checking = params.get("check") === "1";
    const url = new URL("/tas/api/incidents", config.base);
    url.searchParams.set("query", `operator.id=='${config.id}'`);
    url.searchParams.set("pageSize", checking ? "1" : "1000");
    url.searchParams.set("sort", "id:asc");
    url.searchParams.set("dateFormat", "iso8601");
    url.searchParams.set("fields", "id,number,briefDescription,category,creationDate,completedDate,closedDate,completed,closed,timeSpent");
    const items: Incident[] = [];

    try {
      for (let offset = 0; offset <= 10000; offset += 1000) {
        url.searchParams.set("pageStart", String(offset));
        const response = await readTopdesk(url, config.headers, signal);
        if (!response.ok) return upstreamError(response.status, "os chamados");
        const batch: Incident[] = response.status === 204 ? [] : await limitedJson(response, 2 * 1024 * 1024);
        if (!Array.isArray(batch)) throw new Error("Formato inesperado");
        if (checking) return json({ configured: true, connected: true });
        if (items.length + batch.length > 10000) {
          return json({ error: "O histórico excedeu 10.000 chamados. Os totais parciais não são exibidos." }, 422);
        }
        items.push(...batch);
        if (batch.length < 1000) break;
      }
      return json({ configured: true, syncedAt: new Date().toISOString(), items: items.map(i => ({
        id: i.id, number: i.number, title: i.briefDescription, category: i.category?.name || "Sem categoria",
        created: i.creationDate, finished: i.completedDate || i.closedDate || null,
        status: i.closed ? "closed" : i.completed ? "completed" : "open", operator: user,
        timeSpentMinutes: typeof i.timeSpent === "number" && Number.isFinite(i.timeSpent) && i.timeSpent >= 0 ? i.timeSpent : null,
      })) });
    } catch {
      return json({ error: "Não foi possível ler o histórico do TopDesk. Verifique a conexão e tente novamente." }, 502);
    }
  } finally { await release(); }
}
