export type SecurityData = {
  counters: Record<string, { count: number; expires: number }>;
  leases: Record<string, { scope: string; subject: string; expires: number }>;
  sessions: Record<string, { subject: string; expires: number }>;
};
export type SecurityCommand = {
  action: "reserve" | "release" | "session-create" | "session-check" | "session-delete";
  scope?: "login" | "query";
  subject: string;
  id: string;
  expires?: number;
};

export function emptySecurityData(): SecurityData {
  return { counters: {}, leases: {}, sessions: {} };
}

// A single Durable Object serializes these transitions across Worker instances.
export function securityTransition(data: SecurityData, cmd: SecurityCommand, now: number) {
  for (const [key, value] of Object.entries(data.counters)) if (value.expires <= now) delete data.counters[key];
  for (const [key, value] of Object.entries(data.leases)) if (value.expires <= now) delete data.leases[key];
  for (const [key, value] of Object.entries(data.sessions)) if (value.expires <= now) delete data.sessions[key];

  if (cmd.action === "session-check") return { ok: data.sessions[cmd.id]?.subject === cmd.subject };
  if (cmd.action === "session-delete") {
    if (data.sessions[cmd.id]?.subject === cmd.subject) delete data.sessions[cmd.id];
    return { ok: true };
  }
  if (cmd.action === "session-create") {
    const own = Object.entries(data.sessions).filter(([, s]) => s.subject === cmd.subject).sort((a, b) => a[1].expires - b[1].expires);
    while (own.length >= 5) delete data.sessions[own.shift()![0]];
    data.sessions[cmd.id] = { subject: cmd.subject, expires: Math.min(cmd.expires ?? now, now + 8 * 3600000) };
    return { ok: true };
  }
  if (cmd.action === "release") {
    if (data.leases[cmd.id]?.subject === cmd.subject) delete data.leases[cmd.id];
    return { ok: true };
  }
  const scope = cmd.scope;
  if (scope !== "login" && scope !== "query") return { ok: false };
  const windowMs = scope === "login" ? 15 * 60000 : 60000;
  const policies = [
    { key: `${scope}:global`, limit: scope === "login" ? 30 : 120 },
    { key: `${scope}:account:${cmd.subject}`, limit: scope === "login" ? 5 : 30 },
  ];
  const blocked = policies.map(p => ({ ...p, counter: data.counters[p.key] })).find(p => p.counter && p.counter.count >= p.limit);
  if (blocked) return { ok: false, retryAfter: Math.ceil((blocked.counter.expires - now) / 1000) };
  const active = Object.values(data.leases).filter(l => l.scope === scope);
  if (active.length >= (scope === "login" ? 2 : 8) || active.filter(l => l.subject === cmd.subject).length >= (scope === "login" ? 1 : 3)) {
    return { ok: false, retryAfter: 5 };
  }
  for (const policy of policies) {
    const counter = data.counters[policy.key] ?? { count: 0, expires: now + windowMs };
    counter.count++;
    data.counters[policy.key] = counter;
  }
  data.leases[cmd.id] = { scope, subject: cmd.subject, expires: now + 65000 };
  return { ok: true };
}
