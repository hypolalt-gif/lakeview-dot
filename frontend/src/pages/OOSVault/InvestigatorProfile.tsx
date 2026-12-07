import { useEffect, useState } from 'react';
import { Shield, FileText, Users, Clock, GraduationCap, Activity, ArrowRight, ChevronRight } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, SectionHeader, LoadingBlock, EmptyState } from '../../components/UI';

function StatPanel({ label, value, icon: Icon, accent = 'slate' }: { label: string; value: number | string; icon: React.ComponentType<{ size?: number; className?: string }>; accent?: string }) {
  const accentClasses: Record<string, string> = {
    purple: 'text-purple-400 border-purple-500/20 bg-purple-500/5',
    emerald: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5',
    blue: 'text-blue-400 border-blue-500/20 bg-blue-500/5',
    rose: 'text-rose-400 border-rose-500/20 bg-rose-500/5',
    slate: 'text-slate-400 border-slate-500/20 bg-slate-500/5'
  };
  return (
    <div className={`p-3 rounded-lg border ${accentClasses[accent]}`}>
      <div className="flex items-center gap-2 mb-1">
        <Icon size={12} className="shrink-0" />
        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
      </div>
      <div className="text-sm font-bold text-white">{value}</div>
    </div>
  );
}

export function InvestigatorProfile({ auth: _auth, refreshSignal, employeeId }: { auth: any; refreshSignal: number; employeeId: string }) {
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'history' | 'training' | 'workload'>('overview');

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/api/oos/personnel/${employeeId}/profile`);
      setProfile(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load investigator profile.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal, employeeId]);

  if (loading) return <LoadingBlock label="Loading investigator profile…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }
  if (!profile) return <EmptyState title="No Profile" subtitle="Investigator record not found." />;

  const e = profile.employee;
  const divOOSRole = (profile.divisions || []).find((d: any) => d.division_code === 'OOS')?.role_in_division || 'Member';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2"><Shield size={20} className="text-purple-400" /> Investigator Profile</h2>
          <p className="text-xs text-slate-500 mt-1">{e.display_name} • {e.employee_id}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => window.print()}
            className="px-3 py-2 border border-purple-500/20 hover:bg-purple-500/5 text-purple-400 text-xs font-bold rounded flex items-center gap-2"
          >
            <ArrowRight size={13} className="shrink-0" /> Print Profile
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="col-span-1 md:col-span-2">
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-full bg-purple-500/10 flex items-center justify-center text-purple-400 text-2xl font-bold shrink-0">
                {e.display_name?.charAt(0) || '?'}
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xl font-black text-white">{e.display_name}</span>
                  <span className="px-2 py-0.5 rounded bg-purple-500/10 text-purple-300 text-[10px] font-bold">{e.status}</span>
                </div>
                <div className="text-sm text-slate-400 font-mono mb-1">{e.employee_id}</div>
                <div className="flex gap-2 mb-3">
                  <span className="px-2 py-1 rounded bg-[#050508]/30 border border-purple-500/10 text-purple-300 text-xs font-bold">{e.rank}</span>
                  <span className="px-2 py-1 rounded bg-[#050508]/30 border border-purple-500/10 text-emerald-300 text-xs font-bold">{e.oos_role || 'Agent'}</span>
                  <span className="px-2 py-1 rounded bg-[#050508]/30 border border-purple-500/10 text-blue-300 text-xs font-bold">{e.division}</span>
                </div>
                {e.callsign && <div className="text-xs text-slate-500">Callsign: {e.callsign}</div>}
                {e.roblox_username && <div className="text-xs text-slate-500">Roblox: {e.roblox_username}</div>}
                {e.discord_id && <div className="text-xs text-slate-500">Discord: {e.discord_id}</div>}
              </div>
            </div>
          </div>
          <div className="col-span-1 md:col-span-1">
            <StatPanel label="Join Date" value={e.join_date ? new Date(e.join_date).toLocaleDateString() : '—'} icon={Clock} accent="slate" />
            <StatPanel label="Supervisor" value={e.supervisor_name || 'None assigned'} icon={Users} accent="blue" />
            <StatPanel label="Training Status" value={e.training_status} icon={GraduationCap} accent="emerald" />
            <StatPanel label="Division Role" value={divOOSRole} icon={Shield} accent="purple" />
          </div>
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
        <div className="flex gap-1 mb-3">
          <button onClick={() => setTab('overview')} className={`px-4 py-1.5 text-xs font-bold rounded-t-lg transition-all ${tab === 'overview' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-purple-400'}`}>Overview</button>
          <button onClick={() => setTab('history')} className={`px-4 py-1.5 text-xs font-bold rounded-t-lg transition-all ${tab === 'history' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-purple-400'}`}>History</button>
          <button onClick={() => setTab('training')} className={`px-4 py-1.5 text-xs font-bold rounded-t-lg transition-all ${tab === 'training' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-purple-400'}`}>Training</button>
          <button onClick={() => setTab('workload')} className={`px-4 py-1.5 text-xs font-bold rounded-t-lg transition-all ${tab === 'workload' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-purple-400'}`}>Workload</button>
        </div>

        {tab === 'overview' && (
          <div className="space-y-4">
            <div className="bg-[#050508]/20 rounded-lg border border-purple-500/5 p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Division Assignments</div>
              <div className="space-y-2">
                {(profile.divisions || []).length === 0 ? (
                  <div className="text-xs text-slate-500">No division assignments recorded.</div>
                ) : (
                  <>
                    {(profile.divisions || []).map((d: any) => (
                      <div key={String(d.id)} className="flex items-center justify-between p-2 bg-[#050508]/10 rounded border border-purple-500/5">
                        <span className="text-sm text-slate-300">{d.division_code}</span>
                        <span className="text-xs font-bold text-purple-300">{d.role_in_division}</span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
            <div className="bg-[#050508]/20 rounded-lg border border-purple-500/5 p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Certifications</div>
              <div className="space-y-2">
                {(profile.certifications || []).length === 0 ? (
                  <div className="text-xs text-slate-500">No certifications recorded.</div>
                ) : (
                  <>
                    {(profile.certifications || []).map((c: any) => (
                      <div key={String(c.id)} className="flex items-center justify-between p-2 bg-[#050508]/10 rounded border border-purple-500/5">
                        <div>
                          <div className="text-sm text-slate-300">{c.certification_name}</div>
                          <div className="text-[9px] text-slate-500">Issued {c.issued_at ? new Date(c.issued_at).toLocaleDateString() : '—'}</div>
                        </div>
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${c.status === 'Active' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'}`}>{c.status}</span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-4">
            <SectionHeader title="Personnel History Timeline" subtitle="Rank, division, and status changes" icon={Activity} />
            <div className="space-y-3">
              {(profile.timeline || []).length === 0 ? (
                <EmptyState title="No History" subtitle="No personnel history records found." />
              ) : (
                <>
                  {(profile.timeline || []).map((h: any) => (
                    <div key={String(h.id || h.history_id)} className="flex gap-3 p-3 bg-[#050508]/20 rounded-lg border border-purple-500/5">
                      <div className="w-7 h-7 rounded-full bg-purple-500/10 flex items-center justify-center text-purple-400 text-xs font-bold shrink-0">
                        <ChevronRight size={10} />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs font-bold text-slate-300 capitalize">{String(h.type).replace('_', ' ')}</span>
                          <span className="text-[9px] text-slate-500">{new Date(h.date).toLocaleDateString()}</span>
                        </div>
                        <div className="text-sm text-slate-200">{h.new_value || h.new_rank || h.new_division || 'Updated'}</div>
                        {h.changed_by_name && <div className="text-[9px] text-slate-500 mt-0.5">By {h.changed_by_name}</div>}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        )}

        {tab === 'training' && (
          <div className="space-y-4">
            <SectionHeader title="Training & Certification Records" subtitle="Training Academy integration" icon={GraduationCap} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#050508]/20 rounded-lg border border-purple-500/5 p-4">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Training Records</div>
                <div className="space-y-2">
                  {(profile.training_records || []).length === 0 ? (
                    <div className="text-xs text-slate-500">No training records.</div>
                  ) : (
                    <>
                      {(profile.training_records || []).map((r: any) => (
                        <div key={String(r.id)} className="p-2 bg-[#050508]/10 rounded border border-purple-500/5">
                          <div className="text-xs font-bold text-slate-300">{r.stage}</div>
                          <div className="text-xs text-slate-400">Status: {r.status} • {r.pass_fail}</div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
              <div className="bg-[#050508]/20 rounded-lg border border-purple-500/5 p-4">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Certifications</div>
                <div className="space-y-2">
                  {(profile.certifications || []).length === 0 ? (
                    <div className="text-xs text-slate-500">No certifications.</div>
                  ) : (
                    <>
                      {(profile.certifications || []).map((c: any) => (
                        <div key={String(c.id)} className="p-2 bg-[#050508]/10 rounded border border-purple-500/5">
                          <div className="text-xs font-bold text-slate-300">{c.certification_name}</div>
                          <div className="text-xs text-slate-400">{c.status}</div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'workload' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <StatPanel label="Assigned Cases" value={profile.case_assignments?.length || 0} icon={FileText} accent="blue" />
            <StatPanel label="Open Assignments" value={(profile.case_assignments || []).filter((c: any) => c.status !== 'Completed' && c.status !== 'Dismissed').length} icon={Shield} accent="emerald" />
            <StatPanel label="Completed Cases" value={(profile.case_assignments || []).filter((c: any) => c.status === 'Completed').length} icon={Activity} accent="emerald" />
            <StatPanel label="Workload Score" value={profile.task_stats?.reduce((sum: number, t: any) => sum + Number(t.c), 0) || 0} icon={Clock} accent="purple" />
          </div>
        )}
      </div>
    </div>
  );
}
