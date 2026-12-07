import { useEffect, useState } from 'react';
import { Clock, FileText, GraduationCap, Shield, ShieldCheck, Users, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import { api, formatDateTime, formatDateOnly } from '../../lib/api';
import { AlertBanner, LoadingBlock, StatusBadge } from '../../components/UI';

export function OOSTraineeArea({ onMsg }: { onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [trainee, setTrainee] = useState<any>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [certifications, setCertifications] = useState<any[]>([]);
  const [ftoAssignment, setFtoAssignment] = useState<any>(null);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/training-area');
      const data = res.data;
      setTrainee(data.trainee);
      setRecords(data.records || []);
      setSessions(data.sessions || []);
      setCertifications(data.certifications || []);
      setFtoAssignment(data.fto_assignment || null);
      setAnnouncements(data.announcements || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load training area.');
      onMsg({ type: 'error', text: 'Failed to load trainee training area.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);

  if (loading) return <LoadingBlock label="Loading OOS Trainee Training Area…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  const oosCert = certifications.find(c => c.certification_name === 'OOS Investigator');
  const completedSessions = sessions.filter(s => s.result === 'Pass').length;

  const progressionSteps = [
    { step: 1, title: 'Enrollment', description: 'Assigned to an FTO trainer and enrolled in field training.', completed: records.length > 0 },
    { step: 2, title: 'Training Sessions', description: 'Complete scheduled training sessions with your assigned FTO.', completed: completedSessions > 0 },
    { step: 3, title: 'Certification', description: 'Earn the OOS Investigator certification from your trainer.', completed: Boolean(oosCert) },
    { step: 4, title: 'Promotion', description: 'OOS Lead Agent or Executive Board approves promotion to active investigator.', completed: Boolean(oosCert) && completedSessions > 0 && trainee?.training_status === 'Completed' },
  ];

  const canPromote = Boolean(oosCert) && completedSessions > 0 && trainee?.training_status === 'Completed';

  return (
    <div className="space-y-6">
      {/* Page header with welcome and help */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2"><GraduationCap size={20} className="text-purple-400" /> OOS Trainee Training Area</h2>
          <p className="text-xs text-slate-500 mt-1">Limited training environment for OOS Trainees. You cannot access the main OOS investigator Vault, Simulation Center, or confidential investigations from here.</p>
        </div>
        <button onClick={() => setHelpOpen(!helpOpen)} className="px-3 py-1.5 rounded border border-purple-500/30 bg-purple-500/5 text-purple-400 text-[10px] font-bold hover:bg-purple-500/10 transition-all">
          {helpOpen ? 'Hide Guide' : 'How to Use This Area'}
        </button>
      </div>

      {helpOpen && (
        <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <Info size={14} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Trainee Training Guide</h3>
          </div>
          <div className="space-y-3 text-[11px] text-slate-400">
            <p><strong className="text-purple-300">What this area is for:</strong> This is your onboarding and training workspace as an OOS Trainee Agent. It shows your training records, scheduled sessions, certifications, assigned trainer, and progression toward active investigator status.</p>
            <p><strong className="text-purple-300">Who can access this:</strong> Only OOS Trainees, OOS Lead Agents, and Executive Board members. You cannot access the main OOS Vault, Investigation Board, Evidence Vault, Simulation Center, or disciplinary systems from this area.</p>
            <p><strong className="text-purple-300">How to begin:</strong> If you have no training records, contact an FTO supervisor to be enrolled in field training. Your assigned trainer will appear below once enrolled.</p>
            <p><strong className="text-purple-300">Training sessions:</strong> Your FTO schedules and logs sessions. Each session shows the topic, date, duration, score, and result. Passed sessions count toward your progression.</p>
            <p><strong className="text-purple-300">Certifications:</strong> Your trainer awards certifications when you meet requirements. The OOS Investigator certification is required for promotion.</p>
            <p><strong className="text-purple-300">Promotion:</strong> After completing all steps, an OOS Lead Agent or Executive Board member must approve your promotion through the Master Database.</p>
            <p><strong className="text-purple-300">Restrictions:</strong> You cannot access confidential investigations, evidence, reports, disciplinary reviews, or the Simulation Center. Attempting to access those systems will be denied.</p>
          </div>
        </div>
      )}

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      {/* Trainee Profile */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full border border-purple-500/30 bg-purple-500/5 flex items-center justify-center shadow-[0_0_15px_rgba(128,0,128,0.2)]">
              <Users size={20} className="text-purple-400" />
            </div>
            <div>
              <div className="font-bold text-sm text-white">{trainee?.display_name || 'Trainee'}</div>
              <div className="text-[10px] text-purple-400 font-bold uppercase tracking-wider">OOS Trainee Agent</div>
              <div className="text-[10px] text-slate-500 mt-1">{trainee?.employee_id || '—'} • {trainee?.rank || '—'} • {trainee?.division || '—'}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <span className="px-2 py-1 rounded border border-purple-500/20 bg-purple-500/5 text-[10px] text-purple-400 font-bold">Trainee</span>
            <StatusBadge status={trainee?.status || 'Active'} />
            <span className={`px-2 py-1 rounded border text-[10px] font-bold ${trainee?.training_status === 'Completed' ? 'bg-emerald-50/50 text-emerald-400 border-emerald-500/50' : 'bg-slate-800/50 text-slate-500 border-slate-700/50'}`}>
              {trainee?.training_status || 'Not Started'}
            </span>
          </div>
        </div>
      </div>

      {/* Onboarding & Progression */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck size={14} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Training Progression</h3>
          </div>
          <span className="text-[10px] text-slate-500">Track advancement to active investigator</span>
        </div>
        <div className="space-y-3">
          {progressionSteps.map((step) => (
            <div key={step.step} className="flex items-center gap-3">
              <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-all ${step.completed ? 'bg-emerald-500 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]' : 'border border-slate-700 bg-[#050508]/50 text-slate-500'}`}>
                {step.completed ? <CheckCircle2 size={11} /> : <span className="text-[10px] font-bold">{step.step}</span>}
              </div>
              <div className="flex-1">
                <div className="text-xs font-bold text-white">{step.title}</div>
                <div className="text-[10px] text-slate-500">{step.description}</div>
              </div>
              <span className={`text-[10px] font-bold ${step.completed ? 'text-emerald-400' : 'text-slate-500'}`}>
                {step.completed ? 'Complete' : 'Pending'}
              </span>
            </div>
          ))}
          {!canPromote && (
            <div className="mt-4 p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
              <p className="text-[10px] text-slate-500 mb-1">To be promoted to active OOS Investigator:</p>
              <ul className="text-[10px] text-slate-500 space-y-1 list-disc pl-4">
                <li>Complete all required training sessions</li>
                <li>Earn the OOS Investigator certification</li>
                <li>Receive sponsorship and promotion approval from an OOS Lead Agent</li>
              </ul>
            </div>
          )}
          {canPromote && (
            <div className="mt-4 p-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5">
              <p className="text-[10px] text-emerald-400 font-bold mb-1">You meet the training requirements for promotion.</p>
              <p className="text-[10px] text-slate-500">An OOS Lead Agent or Executive Board member must approve your promotion through the Master Database.</p>
            </div>
          )}
        </div>
      </div>

      {/* Training Records */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <FileText size={16} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Training Records</h3>
          </div>
          <span className="text-[10px] text-slate-500">{records.length} record(s)</span>
        </div>
        {records.length === 0 ? (
          <div className="text-center py-8 text-slate-500 text-xs">
            <div className="mb-2">No training records found.</div>
            <p className="text-[10px] text-slate-600 mt-1">You have not been enrolled in field training yet. Contact an FTO supervisor to begin.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {records.map((r) => (
              <div key={r.record_id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <div className="flex flex-wrap justify-between items-start gap-2 mb-1">
                  <span className="font-mono text-xs text-purple-300">{r.record_id}</span>
                  <span className="px-2 py-0.5 rounded border border-purple-500/20 bg-purple-500/5 text-[10px] text-purple-400 font-bold">{r.stage}</span>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${r.pass_fail === 'Pass' ? 'bg-emerald-50/50 text-emerald-400 border-emerald-500/50' : r.pass_fail === 'Fail' ? 'bg-rose-50/50 text-rose-400 border-rose-500/50' : 'bg-slate-800/50 text-slate-500 border-slate-700/50'}`}>
                    {r.pass_fail || 'Pending'}
                  </span>
                </div>
                <p className="text-sm text-slate-300">{r.notes || 'No notes recorded.'}</p>
                <p className="text-[10px] text-slate-500 mt-2">
                  Status: <span className="font-mono">{r.status}</span> • Started: {formatDateTime(r.started_at)} {r.completed_at ? `• Completed: {formatDateTime(r.completed_at)}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Training Sessions */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Clock size={16} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Training Sessions</h3>
          </div>
          <span className="text-[10px] text-slate-500">{sessions.length} session(s)</span>
        </div>
        {sessions.length === 0 ? (
          <div className="text-center py-8 text-slate-500 text-xs">
            <div className="mb-2">No training sessions logged.</div>
            <p className="text-[10px] text-slate-600 mt-1">Your FTO will schedule and log sessions here as you complete them.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((s) => (
              <div key={s.session_id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <div className="flex justify-between items-start mb-1">
                  <h4 className="font-bold text-sm text-white">{s.topic}</h4>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${s.result === 'Pass' ? 'bg-emerald-50/50 text-emerald-400 border-emerald-500/50' : 'bg-slate-800/50 text-slate-500 border-slate-700/50'}`}>
                    {s.result}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Date: {formatDateOnly(s.session_date)} • Duration: {s.duration_minutes} min
                  {s.score != null ? ` • Score: ${s.score}%` : ''}
                  {s.evaluation_notes ? ` • Notes: ${s.evaluation_notes}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Certifications */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Shield size={16} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Certifications</h3>
          </div>
          <span className="text-[10px] text-slate-500">{certifications.length} certification(s)</span>
        </div>
        {certifications.length === 0 ? (
          <div className="text-center py-8 text-slate-500 text-xs">
            <div className="mb-2">No certifications awarded.</div>
            <p className="text-[10px] text-slate-600 mt-1">Certifications are awarded by your FTO trainer as you complete training requirements.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {certifications.map((c) => (
              <div key={c.id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <div className="flex justify-between items-start mb-1">
                  <h4 className="font-bold text-sm text-white">{c.certification_name}</h4>
                  <StatusBadge status={c.status} />
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Issued by: {c.issued_by_name || 'Unknown'} • {formatDateTime(c.issued_at)}
                  {c.expires_at ? ` • Expires: {formatDateOnly(c.expires_at)}` : ''}
                </p>
                {c.notes && <p className="text-[10px] text-slate-400 mt-1">{c.notes}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Assigned Trainer */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2"><Users size={14} className="text-purple-400" /> Assigned Trainer</h3>
        </div>
        {ftoAssignment ? (
          <div className="p-4 rounded-lg border border-purple-500/10 bg-[#050508]/30">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full border border-purple-500/20 bg-purple-500/5 flex items-center justify-center">
                <Users size={16} className="text-purple-400" />
              </div>
              <div>
                <div className="font-bold text-sm text-white">{ftoAssignment.fto_name || 'FTO Instructor'}</div>
                <div className="text-[10px] text-slate-500">Field Training Officer</div>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center py-6 text-slate-500 text-xs">
            <div className="mb-2">No trainer currently assigned.</div>
            <p className="text-[10px] text-slate-600 mt-1">An FTO supervisor will be assigned to your training when you are enrolled.</p>
          </div>
        )}
      </div>

      {/* Training Announcements */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2"><AlertTriangle size={14} className="text-purple-400" /> Training Announcements</h3>
        </div>
        {announcements.length === 0 ? (
          <div className="text-center py-6 text-slate-500 text-xs">
            <div className="mb-2">No announcements at this time.</div>
          </div>
        ) : (
          <div className="space-y-3">
            {announcements.map((a) => (
              <div key={a.id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <div className="font-bold text-sm text-white mb-1">{a.title}</div>
                <p className="text-[10px] text-slate-400 mb-1">{a.content}</p>
                <p className="text-[10px] text-slate-500 font-mono">{formatDateTime(a.created_at)}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* About */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="space-y-3">
          <h3 className="font-bold text-xs text-white uppercase tracking-tighter mb-3">About This Area</h3>
          <p className="text-[10px] text-slate-500 leading-relaxed">
            This is the OOS Trainee Training Area — a limited, supervised environment for trainees onboarding to the Office of Operator Standards. You do not have access to the main OOS investigator systems (investigations, evidence, disciplinary reviews, or personnel directory) until you are promoted to active investigator status.
          </p>
          <p className="text-[10px] text-slate-500 leading-relaxed">
            Promotion is handled by OOS Lead Agents and the Executive Board through the Master Database. Once promoted, your access will be updated automatically and you will gain access to the main OOS Vault.
          </p>
        </div>
      </div>
    </div>
  );
}
