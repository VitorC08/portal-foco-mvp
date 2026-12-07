'use client';
import { useState } from 'react';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { useApi } from '../hooks/use-api';
import { completionDay, formatMinutes } from '../lib/hours';
import { summaryScopeDescription, type DailySummary, type SummaryScope } from '../lib/daily-summary';

function yesterday() {
  const day = completionDay(new Date().toISOString())!;
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export default function DailySummaryPanel({ user, operators, onUserChange }: { user: string; operators: string[]; onUserChange: (user: string) => void }) {
  const [date, setDate] = useState(yesterday);
  const [scope, setScope] = useState<SummaryScope>('operator');
  const [submission, setSubmission] = useState<{ date: string; user: string; scope: SummaryScope; attempt: number } | null>(null);
  const path = submission && submission.date === date && submission.user === user && submission.scope === scope && user ? '/api/daily-summary?' + new URLSearchParams({ user, date, scope, attempt: String(submission.attempt) }) : null;
  const { data, loading, error } = useApi<DailySummary>(path);
  const evidence = data?.groups?.flatMap(group => group.incidents.flatMap(incident => incident.evidence)) ?? [];
  return <section className="panel daily-summary">
    <div className="panelhead"><div><h2>Resumo do dia</h2><p>Consulte o trabalho registrado pelo usuário em uma data.</p></div><CalendarDays size={22}/></div>
    <form className="filters daily-summary-filters" onSubmit={event => { event.preventDefault(); setSubmission(previous => ({ date, user, scope, attempt: (previous?.attempt ?? 0) + 1 })); }}>
      <label>Usuário<select aria-label="Usuário do resumo" value={user} onChange={event => onUserChange(event.target.value)}>{operators.map(operator => <option key={operator} value={operator}>{operator}</option>)}</select></label>
      <label>Data do resumo<input aria-label="Data do resumo" type="date" required value={date} onChange={event => setDate(event.target.value)}/></label>
      <label>Abrangência<select aria-label="Abrangência do resumo" aria-describedby="summary-scope-description" value={scope} onChange={event => setScope(event.target.value as SummaryScope)}><option value="operator">Meus chamados e apontamentos</option><option value="all">Consulta ampliada · inclui transferidos</option></select></label>
      <button type="submit" className="primary" disabled={!user || !date || loading}>{loading && <RefreshCw size={16} className="spin"/>}{loading ? 'Gerando resumo…' : 'Gerar resumo'}</button>
    </form>
    <p id="summary-scope-description" className="hours-warning">{summaryScopeDescription[scope]}</p>
    <p className="cardnote daily-summary-note">Considera ações e apontamentos do usuário no dia, em horário de Brasília. As descrições dos chamados servem como contexto; as atividades abaixo reproduzem os registros do dia, agrupados por categoria.</p>
    {loading && <div className="empty" role="status"><RefreshCw className="spin"/><b>Consultando ações e apontamentos no Topdesk…</b></div>}
    {error && <p className="error" role="alert">{error}</p>}
    {!loading && !error && data && !data.configured && <p className="error" role="alert">Configure a integração Topdesk no servidor para gerar o resumo.</p>}
    {!loading && !error && data?.configured && <div aria-live="polite">
      <div className="hours-summary"><div><small>Data do resumo · {data.user}</small><strong>{new Date(data.date + 'T12:00:00Z').toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</strong></div><div><small>Chamados considerados</small><strong>{data.count}</strong></div></div>
      {data.count > 0 && <p className="daily-summary-note">Foram identificados {data.count} chamado(s) com {evidence.filter(item => item.kind === 'action').length} ação(ões) e {evidence.filter(item => item.kind === 'time').length} apontamento(s) do usuário nesta data. Os registros estão organizados por categoria abaixo.</p>}
      {data.warnings.map(warning => <p key={warning} className="hours-warning">{warning}</p>)}
      {!data.count && <div className="empty"><CalendarDays size={28}/><b>Nenhuma atuação encontrada neste recorte</b><span>Não foram encontradas ações ou apontamentos vinculados a chamados para este usuário e data dentro da abrangência selecionada e dos dados acessíveis à integração.</span></div>}
      {data.groups.map(group => <section key={group.category} className="daily-summary-group"><h3>{group.category} <span className="count">{group.incidents.length} chamado(s)</span></h3>
        {group.incidents.map(incident => <article key={incident.id} className="daily-summary-incident"><h4><span className="ticketid">{incident.number}</span> · {incident.title}</h4>
          <ul>{incident.evidence.map(evidence => <li key={evidence.kind + evidence.id}><small>{new Date(evidence.date).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })} · {evidence.kind === 'action' ? 'Ação registrada' : 'Apontamento'}{evidence.kind === 'time' ? ` · ${evidence.seconds === null ? 'Tempo não informado' : formatMinutes(evidence.seconds / 60)}` : ''}</small><p>{evidence.text || 'Sem descrição da atividade neste registro. Não é possível afirmar quais ações ou resultados ocorreram.'}</p></li>)}</ul>
        </article>)}
      </section>)}
    </div>}
    {!path && <div className="empty"><CalendarDays size={28}/><b>Selecione a data e clique em Gerar resumo</b><span>A data inicial é ontem, no horário de Brasília.</span></div>}
  </section>;
}
