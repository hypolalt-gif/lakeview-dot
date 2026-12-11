import React, { useEffect, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Download, FileText, Filter, MessageSquare,
  RefreshCw, Search, Shield, Tag, Ticket, UserCheck
} from 'lucide-react';
import { api, API_URL, AuthState, formatDateTime } from '../lib/api';
import { AlertBanner, LoadingBlock, Modal, SimpleBarChart, StatCard, StatusBadge } from '../components/UI';

export function TicketDashboard({ auth, refreshSignal }: { auth: AuthState; refreshSignal: number }) {
  const [subTab, setSubTab] = useState<'queue' | 'analytics' | 'categories'>('queue');
  const [tickets, setTickets] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [filters, setFilters] = useState({ q: '', status: '', type: '', priority: '' });
  const [selected, setSelected] = useState<any>(null);
  const [noteInput, setNoteInput] = useState('');
  const [transcriptView, setTranscriptView] = useState<any>(null);

  async function loadAll() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.q) qs.set('q', filters.q);
      if (filters.status) qs.set('status', filters.status);
      if (filters.type) qs.set('type', filters.type);
      if (filters.priority) qs.set('priority', filters.priority);

      const [tRes, cRes] = await Promise.all([
        api.get(`/api/tickets?${qs.toString()}`).then(r => r.data),
        api.get('/api/tickets/categories').then(r => r.data)
      ]);
      setTickets(tRes);
      setCategories(cRes);

      if (auth.permissions?.isManagement || auth.permissions?.isExecutive) {
        const aRes = await api.get(`/api/tickets/analytics?${qs.toString()}`).then(r => r.data);
        setAnalytics(aRes);
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to load tickets' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadAll(); }, [refreshSignal]);

  async function openTicket(ticketId: string) {
    try {
      const res = await api.get(`/api/tickets/${ticketId}`);
      setSelected(res.data);
      setTranscriptView(null);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Could not load ticket' });
    }
  }

  async function runTicketAction(ticketId: string, action: 'claim' | 'unclaim' | 'close' | 'reopen') {
    try {
      const body = action === 'close' ? { reason: window.prompt('Closure reason:') || 'Resolved by staff' } : {};
      await api.patch(`/api/tickets/${ticketId}/${action}`, body);
      setMsg({ type: 'success', text: `Ticket ${ticketId} updated (${action}).` });
      await openTicket(ticketId);
      loadAll();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Action failed' });
    }
  }

  async function changePriority(ticketId: string, priority: string) {
    try {
      await api.patch(`/api/tickets/${ticketId}`, { priority });
      setMsg({ type: 'success', text: `Priority updated to ${priority}.` });
      await openTicket(ticketId);
      loadAll();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update priority' });
    }
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !noteInput.trim()) return;
    try {
      await api.post(`/api/tickets/${selected.ticket_id}/notes`, { content: noteInput });
      setNoteInput('');
      await openTicket(selected.ticket_id);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to add note' });
    }
  }

  async function generateOrViewTranscript(ticketId: string) {
    try {
      const res = await api.get(`/api/tickets/${ticketId}/transcript`);
      setTranscriptView(res.data);
    } catch {
      await api.post(`/api/tickets/${ticketId}/transcript`, { messages: [] });
      const res = await api.get(`/api/tickets/${ticketId}/transcript`);
      setTranscriptView(res.data);
    }
  }

  async function downloadTranscript(ticketId: string, format: 'html' | 'txt') {
    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/api/tickets/${ticketId}/transcript?format=${format}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) return setMsg({ type: 'error', text: 'Generate transcript first before downloading.' });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ticketId}-transcript.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight flex items-center gap-2">
            <Ticket className="text-amber-600" size={20} /> Support Ticket Management
          </h2>
          <p className="text-xs text-slate-500">AI-triaged Discord & Portal support tickets, transcripts, staff controls, and analytics.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          <button onClick={() => setSubTab('queue')} className={`px-3.5 py-2 rounded ${subTab === 'queue' ? 'bg-[#0f2744] text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>Tickets Queue</button>
          {(auth.permissions?.isManagement || auth.permissions?.isExecutive) && (
            <>
              <button onClick={() => setSubTab('analytics')} className={`px-3.5 py-2 rounded ${subTab === 'analytics' ? 'bg-[#0f2744] text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>Analytics</button>
              <button onClick={() => setSubTab('categories')} className={`px-3.5 py-2 rounded ${subTab === 'categories' ? 'bg-[#0f2744] text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>Categories (8)</button>
            </>
          )}
        </div>
      </div>

      {msg && <AlertBanner type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

      {subTab === 'queue' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 flex flex-wrap gap-2 items-center text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input value={filters.q} onChange={e => setFilters({ ...filters, q: e.target.value })} onKeyDown={e => e.key === 'Enter' && loadAll()} placeholder="Search ticket ID, username, subject..." className="w-full pl-8 pr-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <select value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="">All Statuses</option><option value="open">Open</option><option value="claimed">Claimed</option><option value="closed">Closed</option>
            </select>
            <select value={filters.priority} onChange={e => setFilters({ ...filters, priority: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="">All Priorities</option><option>Urgent</option><option>High</option><option>Normal</option><option>Low</option>
            </select>
            <select value={filters.type} onChange={e => setFilters({ ...filters, type: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="">All Categories</option>
              {categories.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
            <button onClick={loadAll} className="px-4 py-2 bg-[#0f2744] text-white font-bold rounded flex items-center gap-1"><Filter size={13} /> Apply</button>
          </div>

          {loading ? <LoadingBlock /> : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase">
                    <tr><th className="p-3">Ticket ID</th><th className="p-3">Category</th><th className="p-3">Creator</th><th className="p-3">Priority</th><th className="p-3">Status</th><th className="p-3">Created</th><th className="p-3">Action</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {tickets.length === 0 ? (
                      <tr><td colSpan={7} className="p-6 text-center text-slate-400">No tickets match the current filter.</td></tr>
                    ) : tickets.map(t => (
                      <tr key={t.ticket_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3 font-mono font-bold">{t.ticket_id}</td>
                        <td className="p-3 capitalize">{t.type}</td>
                        <td className="p-3">{t.discord_username}</td>
                        <td className="p-3"><StatusBadge status={t.priority} /></td>
                        <td className="p-3"><StatusBadge status={t.status} /></td>
                        <td className="p-3">{formatDateTime(t.created_at)}</td>
                        <td className="p-3"><button onClick={() => openTicket(t.ticket_id)} className="px-3 py-1 bg-[#0f2744] text-white rounded font-bold">Inspect</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Total Tickets" value={analytics.totals.total} icon={Ticket} />
            <StatCard label="Open / Active" value={analytics.totals.open} accent="orange" icon={AlertTriangle} />
            <StatCard label="Urgent Tickets" value={analytics.totals.urgent} accent="rose" icon={Shield} />
            <StatCard label="Avg Resolution" value={`${analytics.totals.avgResolutionMinutes}m`} accent="emerald" icon={CheckCircle2} />
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            <SimpleBarChart title="Tickets by Category" data={analytics.byCategory.map((c: any) => ({ label: c.name, value: c.count }))} />
            <SimpleBarChart title="Tickets Handled by Staff" data={analytics.byStaff.map((s: any) => ({ label: s.discordId, value: s.count }))} />
          </div>
        </div>
      )}

      {subTab === 'categories' && (
        <div className="grid md:grid-cols-2 gap-4">
          {categories.map(c => (
            <div key={c.code} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs space-y-2">
              <div className="flex justify-between items-center">
                <span className="font-bold text-sm">{c.name} <span className="font-mono text-slate-400">({c.code})</span></span>
                <StatusBadge status={c.restricted_to_oos ? 'OOS Restricted' : c.default_priority} />
              </div>
              <p className="text-slate-500">{c.description}</p>
              <div className="flex items-center justify-between pt-1">
                <span className="font-mono text-[11px] text-slate-400">Button: {c.button_id}</span>
                <button
                  onClick={async () => {
                    const nextPri = window.prompt(`Default priority for ${c.name} (Low/Normal/High/Urgent):`, c.default_priority);
                    if (nextPri) {
                      await api.put(`/api/tickets/categories/${c.code}`, { defaultPriority: nextPri });
                      loadAll();
                    }
                  }}
                  className="px-2.5 py-1 bg-slate-900 text-white rounded font-bold"
                >
                  Configure
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Ticket Detail Modal */}
      <Modal open={Boolean(selected)} title={`Ticket ${selected?.ticket_id || ''}`} onClose={() => setSelected(null)} maxWidth="max-w-3xl">
        {selected && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h4 className="font-bold text-base">{selected.subject}</h4>
                <p className="text-slate-500">Opened by {selected.discord_username} ({selected.discord_id}) • {formatDateTime(selected.created_at)}</p>
              </div>
              <div className="flex gap-2 items-center">
                <StatusBadge status={selected.priority} />
                <StatusBadge status={selected.status} />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-950 p-3 rounded border border-slate-200 dark:border-slate-800">
              <div><strong>Roblox User:</strong> {selected.roblox_user || '—'}</div>
              <div><strong>Roblox ID:</strong> {selected.roblox_id || '—'}</div>
              <div><strong>DOT Badge/CDL:</strong> {selected.dot_badge || '—'}</div>
            </div>

            <div className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-1.5">
              <p className="font-bold uppercase text-slate-500">Issue & AI Triage Explanation</p>
              <p>{selected.issue_desc || 'No issue description provided.'}</p>
              {selected.ai_summary && <p className="text-slate-500"><strong>AI Summary:</strong> {selected.ai_summary}</p>}
              {selected.triage_reason && <p className="text-amber-700 dark:text-amber-400"><strong>Classification Reason:</strong> {selected.triage_reason}</p>}
            </div>

            {(auth.permissions?.isManagement || auth.permissions?.isExecutive || auth.permissions?.isOOS) && (
              <div className="flex flex-wrap gap-2 items-center">
                {selected.status === 'open' && <button onClick={() => runTicketAction(selected.ticket_id, 'claim')} className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded flex items-center gap-1"><UserCheck size={13} /> Claim</button>}
                {selected.status === 'claimed' && <button onClick={() => runTicketAction(selected.ticket_id, 'unclaim')} className="px-3 py-1.5 bg-slate-600 text-white font-bold rounded">Unclaim</button>}
                {selected.status !== 'closed' ? (
                  <button onClick={() => runTicketAction(selected.ticket_id, 'close')} className="px-3 py-1.5 bg-rose-600 text-white font-bold rounded">Close Ticket</button>
                ) : (
                  <button onClick={() => runTicketAction(selected.ticket_id, 'reopen')} className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded flex items-center gap-1"><RefreshCw size={13} /> Reopen</button>
                )}
                <select value={selected.priority} onChange={e => changePriority(selected.ticket_id, e.target.value)} className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold">
                  <option>Low</option><option>Normal</option><option>High</option><option>Urgent</option>
                </select>
                <button onClick={() => generateOrViewTranscript(selected.ticket_id)} className="px-3 py-1.5 bg-[#0f2744] text-white font-bold rounded flex items-center gap-1"><FileText size={13} /> Transcript</button>
                <button onClick={() => downloadTranscript(selected.ticket_id, 'html')} className="px-3 py-1.5 bg-amber-600 text-white font-bold rounded flex items-center gap-1"><Download size={13} /> HTML</button>
                <button onClick={() => downloadTranscript(selected.ticket_id, 'txt')} className="px-3 py-1.5 bg-slate-800 text-white font-bold rounded flex items-center gap-1"><Download size={13} /> TXT</button>
              </div>
            )}

            {transcriptView && (
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 max-h-48 overflow-y-auto font-mono whitespace-pre-wrap">
                {transcriptView.text_content}
              </div>
            )}

            {/* Internal Staff Notes */}
            {(auth.permissions?.isManagement || auth.permissions?.isExecutive || auth.permissions?.isOOS) && (
              <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <p className="font-bold uppercase text-slate-500 flex items-center gap-1"><MessageSquare size={13} /> Internal Staff Notes</p>
                <form onSubmit={addNote} className="flex gap-2">
                  <input value={noteInput} onChange={e => setNoteInput(e.target.value)} placeholder="Add confidential staff note..." className="flex-1 p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <button type="submit" className="px-4 py-2 bg-[#0f2744] text-white font-bold rounded">Add Note</button>
                </form>
                {(selected.notes || []).map((n: any) => (
                  <div key={n.note_id} className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                    <div className="flex justify-between font-bold"><span>{n.author_name}</span><span className="text-slate-400">{formatDateTime(n.created_at)}</span></div>
                    <p className="mt-0.5">{n.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
