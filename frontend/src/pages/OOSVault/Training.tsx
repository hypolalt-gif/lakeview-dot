import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, FileText, GraduationCap, Shield, Users, CheckCircle2, Info } from 'lucide-react';
import { api, formatDateTime, formatDateOnly } from '../../lib/api';
import { AlertBanner, LoadingBlock, StatCard, StatusBadge } from '../../components/UI';

export function OSSTraining({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [ownRecords, setOwnRecords] = useState<any[]>([]);
  const [ownSessions, setOwnSessions] = useState<any[]>([]);
  const [ownCerts, setOwnCerts] = useState<any[]>([]);
  const [dashboard, setDashboard] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const p = auth?.permissions;
  const isFTO = Boolean(p?.isFTO || p?.isExecutive || p?.isManagement);
  const isTrainee = Boolean(auth?.employee?.oos_role === 'Trainee Agent');

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [ownRes] = await Promise.all([
        api.get('/api/fto/my'),
      ]);
      setOwnRecords(ownRes.data.records || []);
      setOwnSessions(ownRes.data.sessions || []);
      setOwnCerts(ownRes.data.certifications || []);

      if (isFTO) {
        try {
          const dashRes = await api.get('/api/fto/dashboard');
          setDashboard(dashRes.data);
        } catch {}
      }
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load training data.');
      onMsg({ type: 'error', text: 'Failed to load training academy.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  if (loading) return <LoadingBlock label="Loading training academy…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page header with welcome and help */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><GraduationCap size={18} className="text-purple-400" /> OOS Training Academy</h2>
          <p className="text-[10px] text-slate-500 mt-1">Investigator training management powered by the Field Training Officer (FTO) system.</p>
        </div>
        <button onClick={() => setHelpOpen(!helpOpen)} className="px-3 py-1.5 rounded border border-purple-500/30 bg-purple-500/5 text-purple-400 text-[10px] font-bold hover:bg-purple-500/10 transition-all">
          {helpOpen ? 'Hide Guide' : 'How to Use This Page'}
        </button>
      </div>

      {helpOpen && (
        <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <Info size={14} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Training Academy Guide</h3>
          </div>
          <div className="space-y-3 text-[11px] text-slate-400">
            <p><strong className="text-purple-300">What this page is for:</strong> Manage OOS field training. Trainees view their own records, sessions, and certifications. FTOs and investigators manage trainees, schedule sessions, record evaluations, and award certifications.</p>
            <p><strong className="text-purple-300">Who can access:</strong> OOS investigators, FTOs, management, and Executive Board. OOS Trainees see only their own training data through the separate Trainee Training Area.</p>
            <p><strong className="text-purple-300">For trainees:</strong> View your training records, session history, and certifications. Your progression is tracked automatically based on session results and certifications.</p>
            <p><strong className="text-purple-300">For FTOs / trainers:</strong> Use the dashboard to see all trainees. Create trainees, assign FTOs, log training sessions with evaluations, award certifications, and mark training complete (Pass/Fail). Passing trainees may be promoted from Probationary to Junior Operator.</p>
            <p><strong className="text-purple-300">Restrictions:</strong> OOS Trainees cannot access the main OOS Vault, Investigation Board, Evidence Vault, or Simulation Center. Training data here is separate from confidential OOS investigations.</p>
          </div>
        </div>
      )}

      {isFTO && dashboard && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <StatCard label="Trainees" value={dashboard.statistics.totalTrainees} icon={Users} accent="slate" />
          <StatCard label="Active" value={dashboard.statistics.activeTrainees} icon={Clock} accent="orange" />
          <StatCard label="Passed" value={dashboard.statistics.passedCount} icon={CheckCircle2} accent="emerald" />
          <StatCard label="Failed" value={dashboard.statistics.failedCount} icon={AlertTriangle} accent="rose" />
        </div>
      )}

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <FileText size={14} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">My Training Records</h3>
          </div>
          <span className="text-[10px] text-slate-500">{ownRecords.length} record(s)</span>
        </div>
        {ownRecords.length === 0 ? (
          <div className="text-center py-6 text-slate-500 text-xs">
            <p>No training records found.</p>
            <p className="text-[9px] text-slate-600 mt-1">{isTrainee ? 'Contact an FTO supervisor to enroll in field training.' : 'No training records are associated with this account.'}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {ownRecords.map((r) => (
              <div key={r.record_id} className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <div className="flex flex-wrap justify-between items-start gap-1.5 mb-1">
                  <span className="font-mono text-xs text-purple-300">{r.record_id}</span>
                  <span className="px-2 py-0.5 rounded border border-purple-500/20 bg-purple-500/5 text-[9px] text-purple-400 font-bold">{r.stage}</span>
                  <span className="px-2 py-0.5 rounded border border-purple-500/20 bg-purple-500/5 text-[9px] text-slate-400 font-bold">{r.status}</span>
                </div>
                <p className="text-[10px] text-slate-300">{r.notes || 'No notes recorded.'}</p>
                <p className="text-[9px] text-slate-500 mt-1">
                  Pass/Fail: <span className="font-mono">{r.pass_fail || 'Pending'}</span> •
                  Started: {formatDateTime(r.started_at)} {r.completed_at ? `• Completed: {formatDateTime(r.completed_at)}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Clock size={14} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Training Sessions</h3>
          </div>
          <span className="text-[10px] text-slate-500">{ownSessions.length} session(s)</span>
        </div>
        {ownSessions.length === 0 ? (
          <div className="text-center py-6 text-slate-500 text-xs">
            <p>No training sessions logged.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {ownSessions.map((s) => (
              <div key={s.session_id} className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <div className="flex flex-wrap justify-between items-start gap-1.5 mb-1">
                  <h4 className="font-bold text-xs text-white">{s.topic}</h4>
                  <span className="px-2 py-0.5 rounded border border-purple-500/20 bg-purple-500/5 text-[9px] text-slate-400 font-bold">{s.result}</span>
                </div>
                <p className="text-[9px] text-slate-500 mt-1">
                  Date: {formatDateOnly(s.session_date)} • Duration: {s.duration_minutes} min
                  {s.score != null ? ` • Score: ${s.score}%` : ''}
                  {s.evaluation_notes ? ` • Notes: ${s.evaluation_notes}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Shield size={14} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Certifications</h3>
          </div>
          <span className="text-[10px] text-slate-500">{ownCerts.length} certification(s)</span>
        </div>
        {ownCerts.length === 0 ? (
          <div className="text-center py-6 text-slate-500 text-xs">
            <p>No certifications awarded.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {ownCerts.map((c) => (
              <div key={c.id} className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <div className="flex justify-between items-start mb-1">
                  <h4 className="font-bold text-xs text-white">{c.certification_name}</h4>
                  <StatusBadge status={c.status} />
                </div>
                <p className="text-[9px] text-slate-500 mt-1">
                  Issued by: {c.issued_by_name || 'Unknown'} • {formatDateTime(c.issued_at)}
                  {c.expires_at ? ` • Expires: {formatDateOnly(c.expires_at)}` : ''}
                </p>
                {c.notes && (
                  <p className="text-[9px] text-slate-400 mt-1">{c.notes}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {isFTO && !dashboard && (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
          <p className="text-[9px] text-slate-500">FTO management dashboard is available for authorized training administrators.</p>
        </div>
      )}
    </div>
  );
}
