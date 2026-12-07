import { authorizeQuery, accessUnavailable } from "../../../lib/auth";
import { limitedJson } from "../../../lib/http";
import { json, readTopdesk, resolveOperator } from "../../../lib/topdesk-server";
import { evidenceOnDay, groupDailyIncidents, summaryDayStart, summaryText, validSummaryDay, type DailyIncident } from "../../../lib/daily-summary";

type Incident = { id: string; number?: string; briefDescription?: string; category?: { name?: string } };
type Entry = { id: string; entryDate?: string; operator?: { id?: string }; parent?: { id?: string }; notes?: string; timeSpent?: number };
type Action = { id: string; entryDate?: string; operator?: { id?: string }; plainText?: string; memoText?: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
class SummaryError extends Error { constructor(message: string, public status = 502) { super(message); } }

export async function GET(request: Request) {
  let access;
  try { access = await authorizeQuery(request); } catch { return accessUnavailable(); }
  if (access instanceof Response) return access;
  const { operator: user, signal, release } = access;
  const controller = new AbortController();
  const workSignal = AbortSignal.any([signal, controller.signal]);
  try {
    const params = new URL(request.url).searchParams;
    const day = params.get("date") ?? "";
    if (!validSummaryDay(day)) return json({ error: "Selecione uma data válida." }, 400);
    const scope = params.get("scope") ?? "operator";
    if (scope !== "operator" && scope !== "all") return json({ error: "Abrangência do resumo inválida." }, 400);
    const config = resolveOperator(user);
    if (config instanceof Response) return config;
    const followingDay = new Date(day + "T12:00:00Z");
    followingDay.setUTCDate(followingDay.getUTCDate() + 1);
    const from = summaryDayStart(day), until = summaryDayStart(followingDay.toISOString().slice(0, 10));
    const warnings: string[] = [];
    const incidents = new Map<string, DailyIncident>();
    const entries: Entry[] = [];
    const get = async (url: URL) => {
      const response = await readTopdesk(url, config.headers, workSignal);
      if (!response.ok) throw new SummaryError(`Topdesk retornou HTTP ${response.status} ao consultar os registros do resumo. Verifique o acesso de leitura e tente novamente.`);
      return response;
    };
    const put = (i: Incident) => {
      if (!uuid.test(i.id)) throw new SummaryError("Topdesk retornou um chamado sem identificador válido.");
      if (!incidents.has(i.id)) incidents.set(i.id, { id: i.id, number: i.number || i.id, title: summaryText(i.briefDescription) || "Descrição não informada", category: summaryText(i.category?.name) || "Sem categoria", evidence: [] });
    };
    const fields = "id,number,briefDescription,category";
    // Restrict default discovery to the authorized operator, before pagination/limits.
    // Time entries below also discover reassigned calls. The explicit expanded scope
    // preserves discovery of action-only calls that have since been reassigned.
    // No upper modificationDate bound: a later update must not hide an earlier action.
    const candidatesUrl = new URL("/tas/api/incidents", config.base);
    const candidateQuery = `${scope === "operator" ? `operator.id=='${config.id}';` : ""}modificationDate=ge=${from}`;
    candidatesUrl.search = new URLSearchParams({ query: candidateQuery, fields, all: "true", dateFormat: "iso8601", sort: "id:asc", pageSize: "100" }).toString();
    for (let offset = 0; ;) {
      candidatesUrl.searchParams.set("pageStart", String(offset));
      const response = await get(candidatesUrl);
      const batch = response.status === 204 ? [] : await limitedJson<Incident[]>(response, 2 * 1024 * 1024);
      if (!Array.isArray(batch)) throw new SummaryError("Formato inesperado na lista de chamados.");
      if (offset + batch.length > 1000) throw new SummaryError(scope === "all"
        ? "A consulta ampliada encontrou mais de 1.000 chamados modificados desde a data escolhida, de todos os responsáveis acessíveis à integração. Use a abrangência Meus chamados e apontamentos para restringir pelo seu usuário. Nenhum resumo parcial foi gerado."
        : "Mais de 1.000 chamados do responsável selecionado foram modificados desde a data escolhida. Isso não significa 1.000 atendimentos no dia. Não foi possível verificar todas as ações; nenhum resumo parcial foi gerado.", 422);
      for (const i of batch) put(i);
      if (response.status !== 206 && batch.length < 100) break;
      if (!batch.length) throw new SummaryError("Paginação de chamados incompleta.");
      offset += batch.length;
    }
    const endpoint = new URL("/tas/api/incidents/timeregistrations", config.base);
    let url = new URL(endpoint);
    url.searchParams.set("pageStart", "0");
    const visited = new Set<string>();
    for (;;) {
      if (url.origin !== endpoint.origin || url.pathname !== endpoint.pathname || url.username || url.password) throw new SummaryError("Paginação de apontamentos inválida.");
      if (visited.size >= 10) throw new SummaryError("Limite de apontamentos atingido. Nenhum resumo parcial foi gerado.", 422);
      url.searchParams.set("query", `operator.id=='${config.id}';entryDate=ge=${from};entryDate=lt=${until}`);
      url.searchParams.set("fields", "id,entryDate,operator.id,parent.id,notes,timeSpent");
      url.searchParams.set("sort", "entryDate:asc,id:asc");
      url.searchParams.set("pageSize", "1000");
      if (visited.has(url.href)) throw new SummaryError("Paginação de apontamentos repetida.");
      visited.add(url.href);
      const response = await get(url);
      if (response.status === 204) break;
      const body = await limitedJson<{ results: Entry[]; next?: string }>(response, 2 * 1024 * 1024);
      if (!Array.isArray(body.results)) throw new SummaryError("Formato inesperado nos apontamentos.");
      entries.push(...body.results);
      if (entries.length > 10000) throw new SummaryError("Limite de apontamentos atingido. Nenhum resumo parcial foi gerado.", 422);
      if (!body.next) {
        if (body.results.length < 1000) break;
        url.searchParams.set("pageStart", String(Number(url.searchParams.get("pageStart") || "0") + body.results.length));
        continue;
      }
      if (typeof body.next !== "string") throw new SummaryError("Paginação de apontamentos inválida.");
      url = new URL(body.next, url);
    }
    const seenEntries = new Set<string>();
    let unlinked = 0;
    for (const entry of entries) {
      if (!evidenceOnDay(entry.entryDate, entry.operator?.id, day, config.id) || seenEntries.has(entry.id)) continue;
      if (!entry.id) throw new SummaryError("Apontamento sem identificador.");
      seenEntries.add(entry.id);
      const id = entry.parent?.id;
      if (!id || !uuid.test(id)) { unlinked++; continue; }
      if (!incidents.has(id)) {
        const response = await get(new URL(`/tas/api/incidents/id/${id}?fields=${fields}`, config.base));
        const incident = await limitedJson<Incident>(response, 2 * 1024 * 1024);
        if (incident.id !== id) throw new SummaryError("Vínculo do apontamento não pôde ser confirmado.");
        put(incident);
      }
      incidents.get(id)!.evidence.push({ id: entry.id, kind: "time", date: entry.entryDate, text: summaryText(entry.notes), seconds: typeof entry.timeSpent === "number" && Number.isFinite(entry.timeSpent) ? entry.timeSpent : null });
    }
    if (unlinked) warnings.push(`${unlinked} apontamento(s) do dia sem vínculo válido com chamado foram desconsiderados.`);

    const candidates = [...incidents.values()];
    let cursor = 0;
    // Bound fan-out and share the authenticated request's deadline/cancellation.
    await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, async () => {
      for (;;) {
        const incident = candidates[cursor++];
        if (!incident) return;
        const seen = new Set<string>();
        for (let offset = 0; ;) {
          if (offset >= 10000) throw new SummaryError("Limite de ações por chamado atingido. Nenhum resumo parcial foi gerado.", 422);
          const response = await get(new URL(`/tas/api/incidents/id/${incident.id}/actions?start=${offset}&page_size=100`, config.base));
          const actions = response.status === 204 ? [] : await limitedJson<Action[]>(response, 2 * 1024 * 1024);
          if (!Array.isArray(actions)) throw new SummaryError("Formato inesperado nas ações.");
          for (const action of actions) {
            if (!evidenceOnDay(action.entryDate, action.operator?.id, day, config.id) || seen.has(action.id)) continue;
            if (!action.id) throw new SummaryError("Ação sem identificador.");
            seen.add(action.id);
            incident.evidence.push({ id: action.id, kind: "action", date: action.entryDate, text: summaryText(action.plainText) || summaryText(action.memoText), seconds: null });
          }
          if (response.status !== 206 && actions.length < 100) break;
          if (!actions.length) throw new SummaryError("Paginação de ações incompleta.");
          offset += actions.length;
        }
      }
    }));
    const groups = groupDailyIncidents(candidates);
    const considered = groups.flatMap(g => g.incidents);
    const withoutText = considered.filter(i => !i.evidence.some(e => e.text)).length;
    if (withoutText) warnings.push(`${withoutText} chamado(s) têm evidência de atuação, mas não possuem texto suficiente nos registros do dia para descrever o trabalho.`);
    return json({ configured: true, date: day, user, scope, count: considered.length, groups, warnings });
  } catch (error) {
    controller.abort();
    return json({ error: error instanceof SummaryError ? error.message : "Não foi possível consultar todos os registros do dia. A consulta pode ter excedido o tempo de espera. Tente novamente; nenhum resumo parcial foi gerado." }, error instanceof SummaryError ? error.status : 502);
  } finally { await release(); }
}
