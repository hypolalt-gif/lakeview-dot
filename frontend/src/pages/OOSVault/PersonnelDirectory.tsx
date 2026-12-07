import { useEffect, useState } from 'react';
import { List, Grid, ArrowRight, Users as UsersIcon } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, StatusBadge, SearchInput, LoadingBlock, EmptyState } from '../../components/UI';

type PersonnelRow = {
  id: number;
  employee_id: string;
  display_name: string;
  discord_id: string | null;
  roblox_username: string | null;
  callsign: string | null;
  rank: string;
  division: string;
  status: string;
  oos_role: string | null;
  training_status: string;
  join_date: string;
  is_oos: number;
  is_fto: number;
  is_management: number;
  is_executive: number;
  supervisor_id: number | null;
  supervisor_name: string | null;
};

export function PersonnelDirectory({ auth: _auth, refreshSignal, onMsg: _onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [personnel, setPersonnel] = useState<PersonnelRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'table' | 'cards'>('table');
  const [search, setSearch] = useState('');
  const [filterRank, setFilterRank] = useState('');
  const [filterDivision, setFilterDivision] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterOOSRole, setFilterOOSRole] = useState('');
  const [sort, setSort] = useState('display_name');
  const [dir, setDir] = useState('asc');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const ranks = ['Probationary', 'Junior Operator', 'Operator', 'Senior Operator', 'Specialist', 'Crew Supervisor', 'Field Supervisor', 'Trial Management', 'Management', 'Executive', 'Chief of Operations', 'Deputy Director', 'Director'];
  const divisions = ['HOD', 'FTO', 'OOS', 'COD', 'DCC', 'CCD'];
  const statuses = ['Active', 'LOA', 'Suspended', 'Terminated', 'Blacklisted', 'Archived', 'Inactive'];
  const oosRoles = ['Trainee Agent', 'Agent', 'Senior Agent', 'Supervisory Agent', 'Supervisor', 'Lead Agent', 'Department Oversight'];

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/personnel/directory', {
        params: { q: search || undefined, rank: filterRank || undefined, division: filterDivision || undefined, status: filterStatus || undefined, oosRole: filterOOSRole || undefined, sort, dir, page, limit: 25 }
      });
      setPersonnel(res.data.personnel || []);
      setTotal(res.data.pagination?.total || 0);
      setTotalPages(res.data.pagination?.pages || 1);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load personnel directory.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal, search, filterRank, filterDivision, filterStatus, filterOOSRole, sort, dir, page]);

  function handlePageChange(delta: number) {
    const np = page + delta;
    if (np >= 1 && np <= totalPages) setPage(np);
  }

  const filtered = personnel;

  if (loading) return <LoadingBlock label="Loading personnel directory…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2"><UsersIcon size={20} className="text-purple-400" /> Personnel Directory</h2>
          <p className="text-xs text-slate-500 mt-1">OOS personnel records. Search, filter, and sort by rank, division, status, and OOS role.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setView('table')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${view === 'table' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-purple-400'}`}>
            <List size={13} className="shrink-0" /> Table
          </button>
          <button
            onClick={() => setView('cards')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${view === 'cards' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-purple-400'}`}>
            <Grid size={13} className="shrink-0" /> Cards
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
        <div className="flex flex-wrap gap-3 items-end">
          <SearchInput
            placeholder="Search name, employee ID, or Discord ID…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            onClear={() => { setSearch(''); setPage(1); }}
          />
          <select value={filterRank} onChange={(e) => { setFilterRank(e.target.value); setPage(1); }} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
            <option value="">All Ranks</option>
            {ranks.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
          <select value={filterDivision} onChange={(e) => { setFilterDivision(e.target.value); setPage(1); }} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
            <option value="">All Divisions</option>
            {divisions.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <select value={filterStatus} onChange={(e) => { setFilterStatus(e.target.value); setPage(1); }} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
            <option value="">All Statuses</option>
            {statuses.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={filterOOSRole} onChange={(e) => { setFilterOOSRole(e.target.value); setPage(1); }} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
            <option value="">All OOS Roles</option>
            {oosRoles.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
      </div>

      {view === 'table' ? (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="p-3 cursor-pointer hover:bg-purple-500/5" onClick={() => { setSort('display_name'); setDir(dir === 'asc' ? 'desc' : 'asc'); }}>
                    Investigator <ArrowRight size={10} className="shrink-0 ml-1" />
                  </th>
                  <th className="p-3 font-mono">Employee ID</th>
                  <th className="p-3 font-mono">Discord ID</th>
                  <th className="p-3">Rank</th>
                  <th className="p-3">Division</th>
                  <th className="p-3">OOS Role</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Training</th>
                  <th className="p-3">Supervisor</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={9} className="p-6 text-center text-slate-500 text-xs">No personnel matching filters.</td></tr>
                ) : (
                  filtered.map((m) => (
                    <tr key={String(m.id)} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                      <td className="p-3 text-slate-300">{m.display_name}</td>
                      <td className="p-3 font-mono text-slate-400">{m.employee_id || '—'}</td>
                      <td className="p-3 font-mono text-slate-500">{m.discord_id || '—'}</td>
                      <td className="p-3 text-purple-300 text-xs">{m.rank}</td>
                      <td className="p-3 text-slate-400 text-xs">{m.division}</td>
                      <td className="p-3 text-slate-400 text-xs">{m.oos_role || '—'}</td>
                      <td className="p-3"><StatusBadge status={m.status} /></td>
                      <td className="p-3 text-slate-400 text-xs">{m.training_status}</td>
                      <td className="p-3 text-slate-400 text-xs">{m.supervisor_name || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="bg-[#0a0a0f] border-t border-purple-500/10 px-4 py-3 flex items-center justify-between text-xs text-slate-400">
            <div>Showing {filtered.length} of {total} personnel</div>
            <div className="flex items-center gap-2">
              <button onClick={() => handlePageChange(-1)} disabled={page === 1} className="px-2 py-1 rounded hover:bg-purple-500/5 disabled:opacity-30">Prev</button>
              <span className="px-2">Page {page} of {totalPages}</span>
              <button onClick={() => handlePageChange(1)} disabled={page >= totalPages} className="px-2 py-1 rounded hover:bg-purple-500/5 disabled:opacity-30">Next</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.length === 0 ? (
            <div className="col-span-full"><EmptyState title="No Personnel" subtitle="No personnel matching filters." /></div>
          ) : (
            <>
              {filtered.map((m) => (
                <div key={String(m.id)} className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4 hover:border-purple-500/30 transition-colors cursor-pointer">
                  <div className="flex items-center justify-between mb-3">
                    <div className="w-10 h-10 rounded-full bg-purple-500/10 flex items-center justify-center text-purple-400 text-sm font-bold">
                      {m.display_name?.charAt(0) || '?'}
                    </div>
                    <span className={`text-[9px] font-bold uppercase tracking-wider ${m.status === 'Active' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {m.status}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-white mb-1">{m.display_name}</div>
                  <div className="text-xs font-mono text-slate-400 mb-1">{m.employee_id || '—'}</div>
                  <div className="text-xs text-slate-500 mb-2">{m.rank} • {m.division}</div>
                  <div className="text-xs text-slate-400 mb-3">
                    {m.oos_role ? <span className="text-purple-300">{m.oos_role}</span> : <span>—</span>}
                  </div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">Training</div>
                  <div className="text-xs text-slate-400 mb-3">{m.training_status}</div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">Supervisor</div>
                  <div className="text-xs text-slate-400">{m.supervisor_name || '—'}</div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
