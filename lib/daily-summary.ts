import { completionDay } from "./hours";

export type DailyEvidence = { id: string; kind: "action" | "time"; date: string; text: string; seconds: number | null };
export type DailyIncident = { id: string; number: string; title: string; category: string; evidence: DailyEvidence[] };
export type SummaryScope = "operator" | "all";
export const summaryScopeDescription: Record<SummaryScope, string> = {
  operator: "Busca ações nos chamados sob sua responsabilidade atual e nos chamados encontrados pelos seus apontamentos do dia, inclusive transferidos. Ações em chamados transferidos sem apontamento de tempo podem ficar fora deste recorte; para procurá-las, use a consulta ampliada.",
  all: "Procura suas ações também em chamados de outros responsáveis, incluindo transferidos sem apontamento de tempo. A consulta ampliada pode atingir o limite de volume ou tempo da integração.",
};
export type DailySummary = { configured: boolean; date: string; user: string; scope: SummaryScope; count: number; groups: { category: string; incidents: DailyIncident[] }[]; warnings: string[] };

export function validSummaryDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Resolve civil midnight using the IANA timezone, including historical DST rules.
export function summaryDayStart(day: string) {
  const target = Date.parse(day + "T00:00:00Z");
  let low = target - 36 * 3600000, high = target + 36 * 3600000;
  // First instant in this civil day also handles a skipped midnight at DST start.
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (completionDay(new Date(middle).toISOString())! < day) low = middle + 1;
    else high = middle;
  }
  return new Date(low).toISOString();
}

export function summaryText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim();
}

export function evidenceOnDay(date: unknown, operator: unknown, day: string, operatorId: string): date is string {
  return typeof operator === "string" && operator.toLowerCase() === operatorId.toLowerCase()
    && typeof date === "string" && /T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(date) && completionDay(date) === day;
}

export function groupDailyIncidents(incidents: DailyIncident[]) {
  const groups = new Map<string, DailyIncident[]>();
  for (const incident of incidents) {
    if (!incident.evidence.length) continue;
    incident.evidence.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const group = groups.get(incident.category) ?? [];
    group.push(incident);
    groups.set(incident.category, group);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, "pt-BR")).map(([category, items]) => ({ category, incidents: items.sort((a, b) => a.number.localeCompare(b.number)) }));
}
