import React, { useState, useEffect } from 'react';
import {
  ArrowRight, CheckCircle2, Clock, Construction, FileText, Shield,
  Truck, Users, Search, KeyRound, LogIn
} from 'lucide-react';
import { api, type AuthState, DISCORD_INVITE_LINK, formatDateOnly, startDiscordLogin } from '../lib/api';
import { AlertBanner, Modal, StatCard, StatusBadge, PageIntro, GuidancePanel } from '../components/UI';

export type PublicPageKey = 'home' | 'about' | 'divisions' | 'announcements' | 'roadwork' | 'recruitment' | 'handbook' | 'contact' | 'login';

interface PublicPortalProps {
  page: PublicPageKey;
  onNavigate: (p: PublicPageKey) => void;
  onLoginSuccess: (data: AuthState) => void;
  refreshTrigger: number;
  authError: string | null;
}

export function PublicPortal({ page, onNavigate, onLoginSuccess, refreshTrigger, authError }: PublicPortalProps) {
  const [overview, setOverview] = useState<any>(null);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [roadworks, setRoadworks] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [cmsContent, setCmsContent] = useState<Record<string, any>>({});

  function getCms(key: string, fallback: string) {
    const item = cmsContent[key];
    return item && item.is_published ? item.content_value : fallback;
  }

  // Public Complaint Modal + Tracker
  const [complaintOpen, setComplaintOpen] = useState(false);
  const [cmpForm, setCmpForm] = useState({ name: '', category: 'Employee Misconduct', subject: '', description: '', evidenceLinks: '' });
  const [cmpSubmitting, setCmpSubmitting] = useState(false);
  const [cmpResult, setCmpResult] = useState<{ complaintId: string; caseId: string } | null>(null);
  const [trackCode, setTrackCode] = useState('');
  const [trackResult, setTrackResult] = useState<any>(null);
  const [trackErr, setTrackErr] = useState('');

  // Public Application Form + Tracker
  const [selectedCat, setSelectedCat] = useState<any>(null);
  const [appDiscordUsername, setAppDiscordUsername] = useState('');
  const [appDiscordId, setAppDiscordId] = useState('');
  const [appAnswers, setAppAnswers] = useState<Record<string, string>>({});
  const [appSubmittedId, setAppSubmittedId] = useState('');
  const [appErr, setAppErr] = useState('');
  const [appTrackId, setAppTrackId] = useState('');
  const [appTrackResult, setAppTrackResult] = useState<any>(null);

  // Login & First-time setup states
  const [setupStatus, setSetupStatus] = useState<{ needsInitialSetup: boolean; discordOAuthConfigured: boolean } | null>(null);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [botCode, setBotCode] = useState('');
  const [setupForm, setSetupForm] = useState({ username: 'hypol17', displayName: 'hypol17', password: '', discordId: '', setupKey: '' });
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  useEffect(() => {
    if (!authError) return;
    const messages: Record<string, string> = {
      bot_code: 'That Discord login code is invalid or expired. Request a fresh code with /login.',
      oauth_state: 'Discord sign-in could not be verified. Please try again.',
      discord_oauth: 'Discord sign-in failed. Check the OAuth configuration or try another sign-in method.'
    };
    setLoginError(messages[authError] || 'Sign-in failed. Please try again.');
  }, [authError]);

  useEffect(() => {
    api.get('/api/public/overview').then(r => setOverview(r.data)).catch(() => {});
    api.get('/api/announcements').then(r => setAnnouncements(r.data)).catch(() => {});
    api.get('/api/roadwork/public').then(r => setRoadworks(r.data)).catch(() => {});
    api.get('/api/applications/categories').then(r => {
      setCategories(r.data);
      if (r.data.length && !selectedCat) setSelectedCat(r.data[0]);
    }).catch(() => {});
    api.get('/api/auth/setup-status').then(r => setSetupStatus(r.data)).catch(() => {});
    api.get('/api/public/cms/content/home.hero.title').then(r => {
      if (r.data) setCmsContent(prev => ({ ...prev, 'home.hero.title': r.data }));
    }).catch(() => {});
    api.get('/api/public/cms/content/home.hero.badge').then(r => {
      if (r.data) setCmsContent(prev => ({ ...prev, 'home.hero.badge': r.data }));
    }).catch(() => {});
    api.get('/api/public/cms/content/home.hero.subtitle').then(r => {
      if (r.data) setCmsContent(prev => ({ ...prev, 'home.hero.subtitle': r.data }));
    }).catch(() => {});
    api.get('/api/public/cms/content/about.director_message').then(r => {
      if (r.data) setCmsContent(prev => ({ ...prev, 'about.director_message': r.data }));
    }).catch(() => {});
    api.get('/api/public/cms/content/about.director_name').then(r => {
      if (r.data) setCmsContent(prev => ({ ...prev, 'about.director_name': r.data }));
    }).catch(() => {});
    api.get('/api/public/cms/content/leadership.director').then(r => {
      if (r.data) setCmsContent(prev => ({ ...prev, 'leadership.director': r.data }));
    }).catch(() => {});
    api.get('/api/public/cms/content/leadership.trial_manager').then(r => {
      if (r.data) setCmsContent(prev => ({ ...prev, 'leadership.trial_manager': r.data }));
    }).catch(() => {});
    api.get('/api/public/cms/content/leadership.field_supervisor').then(r => {
      if (r.data) setCmsContent(prev => ({ ...prev, 'leadership.field_supervisor': r.data }));
    }).catch(() => {});
  }, [refreshTrigger]);

  const roleCountsMap: Record<string, number> = {};
  (overview?.roleCounts || []).forEach((r: any) => { roleCountsMap[r.role_name] = r.count; });
  const getCount = (name: string) => roleCountsMap[name] !== undefined ? roleCountsMap[name] : 0;

  async function submitComplaint(e: React.FormEvent) {
    e.preventDefault();
    setCmpSubmitting(true);
    try {
      const res = await api.post('/api/complaints', {
        ...cmpForm,
        evidenceLinks: cmpForm.evidenceLinks ? cmpForm.evidenceLinks.split('\n').map(s => s.trim()).filter(Boolean) : []
      });
      setCmpResult(res.data);
      setCmpForm({ name: '', category: 'Employee Misconduct', subject: '', description: '', evidenceLinks: '' });
    } catch (err: any) {
      alert(err.response?.data?.error || 'Failed to submit complaint');
    } finally {
      setCmpSubmitting(false);
    }
  }

  async function lookupComplaint(e: React.FormEvent) {
    e.preventDefault();
    setTrackErr(''); setTrackResult(null);
    try {
      const res = await api.get(`/api/complaints/track/${encodeURIComponent(trackCode.trim())}`);
      setTrackResult(res.data);
    } catch (err: any) {
      setTrackErr(err.response?.data?.error || 'Complaint ID not found.');
    }
  }

  async function submitApplication(e: React.FormEvent) {
    e.preventDefault();
    setAppErr(''); setAppSubmittedId('');
    try {
      const res = await api.post('/api/applications', {
        discordUsername: appDiscordUsername,
        discordId: appDiscordId || null,
        categoryId: selectedCat?.id,
        applicationType: selectedCat?.name || 'Department Operator Application',
        answers: appAnswers
      });
      setAppSubmittedId(res.data.applicationId);
      setAppAnswers({});
    } catch (err: any) {
      setAppErr(err.response?.data?.error || 'Failed to submit application.');
    }
  }

  async function lookupApplication(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.get(`/api/applications/track/${encodeURIComponent(appTrackId.trim())}`);
      setAppTrackResult(res.data);
    } catch {
      setAppTrackResult({ error: 'Application ID not found.' });
    }
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(''); setLoginBusy(true);
    try {
      const res = await api.post('/api/auth/login', { username: loginUsername, password: loginPassword });
      localStorage.setItem('token', res.data.token);
      onLoginSuccess(res.data);
    } catch (err: any) {
      setLoginError(err.response?.data?.error || 'Login failed');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleBotCodeLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(''); setLoginBusy(true);
    try {
      const res = await api.post('/api/auth/exchange-code', { code: botCode });
      localStorage.setItem('token', res.data.token);
      onLoginSuccess(res.data);
    } catch (err: any) {
      setLoginError(err.response?.data?.error || 'Code verification failed');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleInitialDirectorSetup(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(''); setLoginBusy(true);
    try {
      const res = await api.post('/api/auth/setup-director', setupForm);
      localStorage.setItem('token', res.data.token);
      onLoginSuccess(res.data);
    } catch (err: any) {
      setLoginError(err.response?.data?.error || 'Setup failed');
    } finally {
      setLoginBusy(false);
    }
  }

  return (
    <div className="flex-1 flex flex-col">
      {/* Complaint Modal */}
      <Modal open={complaintOpen} title="Office of Standards — File or Track a Complaint" onClose={() => { setComplaintOpen(false); setCmpResult(null); }}>
        {cmpResult ? (
          <div className="text-center py-4 space-y-3">
            <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
            <h4 className="font-bold text-lg">Complaint Logged with OOS</h4>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Save these tracking numbers: Complaint ID <strong className="font-mono">{cmpResult.complaintId}</strong> | Case ID <strong className="font-mono">{cmpResult.caseId}</strong>
            </p>
            <button onClick={() => setCmpResult(null)} className="px-4 py-2 bg-slate-900 text-white rounded text-sm font-semibold">Submit Another</button>
          </div>
        ) : (
          <div className="space-y-6">
            <form onSubmit={submitComplaint} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Your Name / Discord (Optional)</label>
                  <input value={cmpForm.name} onChange={e => setCmpForm({ ...cmpForm, name: e.target.value })} placeholder="Anonymous" className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Category</label>
                  <select value={cmpForm.category} onChange={e => setCmpForm({ ...cmpForm, category: e.target.value })} className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option>Employee Misconduct</option>
                    <option>Abuse of Authority</option>
                    <option>Unprofessional Conduct</option>
                    <option>Policy Violation</option>
                    <option>Operational Issue</option>
                    <option>Other</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Subject Employee or Incident</label>
                <input required value={cmpForm.subject} onChange={e => setCmpForm({ ...cmpForm, subject: e.target.value })} placeholder="Employee name, callsign, or topic" className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Incident Description</label>
                <textarea required rows={3} value={cmpForm.description} onChange={e => setCmpForm({ ...cmpForm, description: e.target.value })} className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Evidence Links (One per line, optional)</label>
                <textarea rows={2} value={cmpForm.evidenceLinks} onChange={e => setCmpForm({ ...cmpForm, evidenceLinks: e.target.value })} placeholder="https://..." className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <button type="submit" disabled={cmpSubmitting} className="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm rounded">
                {cmpSubmitting ? 'Submitting...' : 'Submit Complaint to OOS'}
              </button>
            </form>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <p className="text-xs font-bold uppercase text-slate-500 mb-2">Track Existing Complaint</p>
              <form onSubmit={lookupComplaint} className="flex gap-2">
                <input value={trackCode} onChange={e => setTrackCode(e.target.value)} placeholder="CMP-..." className="flex-1 px-3 py-1.5 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <button type="submit" className="px-4 py-1.5 bg-slate-800 text-white text-xs font-bold rounded">Track</button>
              </form>
              {trackErr && <p className="text-xs text-rose-600 mt-2">{trackErr}</p>}
              {trackResult && (
                <div className="mt-2 p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between"><span className="font-mono font-bold">{trackResult.complaint_id}</span><StatusBadge status={trackResult.case_status || trackResult.status} /></div>
                  <p>Case: {trackResult.case_id} • Category: {trackResult.category}</p>
                  {trackResult.outcome && <p>Outcome: {trackResult.outcome}</p>}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* ==================== HOME PAGE ==================== */}
      {page === 'home' && (
        <>
          <PageIntro
            title="Lakeview Department of Transportation"
            subtitle="Official Operations Portal"
            who="Public visitors, job applicants, and department personnel"
            what="Department overview, live metrics, active roadwork, recent announcements, and quick links to apply, report issues, or track complaints."
            next="Use the top navigation to explore divisions, announcements, roadwork, or recruitment. Employees can log in to access the Operations Portal."
          />
          <GuidancePanel
            title="Home Page Guide"
            sections={[
              {
                heading: 'Quick Actions',
                items: [
                  { label: 'Apply to Join DOT', description: 'Opens the recruitment application form for new employee applicants.' },
                  { label: 'Active Roadwork', description: 'Shows current road closures, construction zones, and lane advisories.' },
                  { label: 'File / Track Complaint', description: 'Submit a new complaint to OOS or check the status of an existing one using your tracking code.' },
                ]
              },
              {
                heading: 'Live Metrics',
                items: [
                  { label: 'Active Personnel', description: 'Current count of active-duty employees.' },
                  { label: 'On Duty Now', description: 'Employees currently clocked in and on duty.' },
                  { label: 'Active Roadwork', description: 'Number of approved roadwork advisories currently active.' },
                ]
              }
            ]}
            open={false}
          />
          <section className="bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
            <div className="max-w-7xl mx-auto px-6 py-12 lg:py-16 grid lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-7 space-y-5">
                <span className="inline-flex items-center gap-2 bg-orange-100 dark:bg-orange-950 text-orange-800 dark:text-orange-300 font-bold px-3 py-1 rounded text-xs uppercase tracking-wider">
                  {getCms('home.hero.badge', 'Lakeview City Roleplay • Official Operations Portal')}
                </span>
                <h1 className="text-4xl lg:text-5xl font-black text-slate-900 dark:text-white tracking-tight leading-tight">
                  {getCms('home.hero.title', 'Lakeview Department of Transportation')}
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                  {getCms('home.hero.subtitle', 'Centralized operations portal for roadway maintenance, traffic incident response, Field Training Bureau operations, fleet coordination, and public safety across Lakeview City.')}
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  <button onClick={() => onNavigate('recruitment')} className="bg-orange-600 hover:bg-orange-700 text-white font-bold px-6 py-2.5 rounded text-sm flex items-center gap-2">
                    Apply to Join DOT <ArrowRight size={16} />
                  </button>
                  <button onClick={() => onNavigate('roadwork')} className="bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-bold px-6 py-2.5 rounded text-sm">
                    Active Roadwork ({overview?.stats?.activeRoadwork ?? 0})
                  </button>
                  <button onClick={() => setComplaintOpen(true)} className="border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 font-bold px-5 py-2.5 rounded text-sm">
                    File / Track Complaint
                  </button>
                </div>
              </div>
              <div className="lg:col-span-5">
                <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shadow-md bg-white dark:bg-slate-950">
                  <img src="/banner.png" alt="Lakeview DOT" className="w-full h-60 object-cover" />
                </div>
              </div>
            </div>
          </section>

          {/* Department Live Metrics */}
          <section className="max-w-7xl mx-auto px-6 py-8 w-full">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <StatCard label="Active Personnel" value={overview?.stats?.activeEmployees ?? '—'} icon={Users} accent="slate" />
              <StatCard label="On Duty Now" value={overview?.stats?.onDutyNow ?? '—'} icon={Clock} accent="emerald" />
              <StatCard label="Active Roadwork" value={overview?.stats?.activeRoadwork ?? '—'} icon={Construction} accent="orange" />
              <StatCard label="Service Fleet" value={overview?.stats?.fleetCount ?? '—'} icon={Truck} accent="blue" />
              <StatCard label="Logged Hours" value={`${overview?.stats?.totalHours ?? 0}h`} icon={FileText} accent="slate" />
            </div>
          </section>

          {/* Chain of Command & Live Rank Counts */}
          <section className="max-w-7xl mx-auto px-6 py-8 w-full grid lg:grid-cols-2 gap-8">
            <div className="space-y-4">
              <div className="bg-slate-900 text-white p-6 rounded-lg border-l-4 border-orange-500">
                <h2 className="text-xs font-bold uppercase tracking-widest text-orange-400 mb-4">Executive & Department Leadership</h2>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between border-b border-slate-800 pb-2"><span className="font-bold">Director</span><span className="text-slate-300">{getCms('leadership.director', 'hypol17')}</span></div>
                  <div className="flex justify-between border-b border-slate-800 pb-2"><span className="font-bold">Trial Manager</span><span className="text-slate-300">{getCms('leadership.trial_manager', 'Liam')}</span></div>
                  <div className="flex justify-between"><span className="font-bold">Field Supervisory</span><span className="text-slate-300">{getCms('leadership.field_supervisor', 'Maxx')}</span></div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-4">Divisions Overview</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  {(overview?.divisions || []).map((d: any) => (
                    <button key={d.code} onClick={() => onNavigate('divisions')} className="text-left p-3 rounded border border-slate-200 dark:border-slate-800 hover:border-orange-500 transition flex items-center gap-3">
                      {d.logo_path && <img src={d.logo_path} alt={d.code} className="w-9 h-9 object-contain" />}
                      <div>
                        <div className="font-bold text-sm">{d.code}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[160px]">{d.name}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
              <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-4">Live Discord Personnel Distribution</h3>
              <div className="space-y-2.5">
                {['Executive', 'Management', 'Field Supervisor', 'Crew Supervisor', 'Specialist', 'Senior Operator', 'Operator', 'Junior Operator', 'Probationary'].map((r) => (
                  <div key={r} className="flex items-center justify-between px-3 py-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm">
                    <span className="font-semibold">{r}</span>
                    <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800">{getCount(r)} Members</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Announcements & Fleet */}
          <section className="max-w-7xl mx-auto px-6 py-8 w-full grid lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold">Latest Department Announcements</h2>
                <button onClick={() => onNavigate('announcements')} className="text-xs font-bold text-orange-600 hover:underline">View All</button>
              </div>
              {announcements.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-sm text-slate-500">No announcements published yet.</div>
              ) : announcements.slice(0, 4).map((a) => (
                <div key={a.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <span className="font-bold text-orange-600 uppercase">{a.division_code || 'Department-Wide'}</span>
                    <span>{formatDateOnly(a.created_at)}</span>
                  </div>
                  <h3 className="font-bold text-base mb-1">{a.title}</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{a.content}</p>
                </div>
              ))}
            </div>

            <div className="space-y-4">
              <h2 className="text-xl font-bold">Fleet & Deployment</h2>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <img src="/truck.png" alt="Lakeview DOT Fleet" className="w-full h-48 object-cover" />
                <div className="p-4 space-y-2">
                  <h3 className="font-bold text-sm">Ready for Citywide Operations</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Heavy tow, utility, and traffic control units ready for roadway clearance and construction support.</p>
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
                <h4 className="font-bold text-sm">Contact & Support</h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">Need assistance or want to speak with DOT Command? Join our official Discord communications server.</p>
                <a href={DISCORD_INVITE_LINK} target="_blank" rel="noreferrer" className="inline-block text-xs font-bold text-orange-600 hover:underline">Join Official Discord Server →</a>
              </div>
            </div>
          </section>
        </>
      )}

      {/* ==================== ABOUT PAGE ==================== */}
      {page === 'about' && (
        <div className="max-w-4xl mx-auto px-6 py-12 space-y-6 w-full">
          <PageIntro
            title="About Lakeview DOT"
            subtitle="Department Mission & Leadership"
            who="Public visitors, job applicants, and community members"
            what="Department mission, core responsibilities, director's message, and leadership information."
            next="Review the core responsibilities below, then explore divisions or apply to join through Recruitment."
          />
          <GuidancePanel
            title="About Page Guide"
            sections={[
              {
                heading: 'What You Will Find',
                items: [
                  { label: "Director's Message", description: 'Official welcome and mission statement from the Department Director.' },
                  { label: 'Core Responsibilities', description: 'Roadway construction safety, roadside assistance, and Field Training Bureau oversight.' },
                  { label: 'Leadership', description: 'Department command staff and their roles.' },
                ]
              },
              {
                heading: 'Next Steps',
                items: [
                  { label: 'Explore Divisions', description: 'View operational divisions and their leadership.' },
                  { label: 'Apply to Join', description: 'Submit a recruitment application through the Recruitment page.' },
                ]
              }
            ]}
            open={false}
          />
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-l-4 border-l-orange-500 rounded-lg p-6">
            <p className="text-xs font-bold uppercase text-orange-600 mb-2">Message from Director {getCms('about.director_name', 'hypol17')}</p>
            <p className="text-sm italic text-slate-700 dark:text-slate-300 leading-relaxed">
              {getCms('about.director_message', '"Welcome to the Lakeview City Department of Transportation. Our mission is to maintain safe, reliable infrastructure, respond professionally to incidents, and support our operators with clear standards and modern operational tooling."')}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3 text-sm text-slate-600 dark:text-slate-300">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Core Responsibilities</h2>
            <p>1. Roadway construction, work-zone safety, and lane-closure coordination across Lakeview City.</p>
            <p>2. Rapid roadside assistance, vehicle recovery, and scene support alongside emergency services.</p>
            <p>3. Structured Field Training Bureau onboarding and internal accountability overseen by the Office of Standards (OOS).</p>
          </div>
        </div>
      )}

      {/* ==================== DIVISIONS PAGE ==================== */}
      {page === 'divisions' && (
        <div className="max-w-7xl mx-auto px-6 py-12 w-full space-y-8">
          <PageIntro
            title="Department Divisions"
            subtitle="Operational Divisions"
            who="Public visitors and employees"
            what="Overview of operational divisions within Lakeview DOT, including leadership and descriptions."
            next="Browse the division cards below to learn about each division's role and leadership."
          />
          <GuidancePanel
            title="Divisions Page Guide"
            sections={[
              {
                heading: 'What Each Card Shows',
                items: [
                  { label: 'Division Code', description: 'Short identifier used internally (e.g., HOD, FTO, OOS).' },
                  { label: 'Division Name', description: 'Full name of the operational division.' },
                  { label: 'Description', description: 'What the division does and its area of responsibility.' },
                  { label: 'Leadership', description: 'Current leadership contact for the division.' },
                ]
              }
            ]}
            open={false}
          />
          <div>
            <h1 className="text-3xl font-black uppercase tracking-tight">Department Divisions</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Operational divisions within Lakeview DOT. Division procedures and settings are managed by leadership in the portal.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {(overview?.divisions || []).map((d: any) => (
              <div key={d.code} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-4 border-t-orange-500 rounded-lg p-6 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3 mb-3">
                    {d.logo_path && <img src={d.logo_path} alt={d.code} className="w-12 h-12 object-contain" />}
                    <div>
                      <span className="text-xs font-bold text-orange-600 uppercase">{d.code}</span>
                      <h3 className="font-bold text-lg leading-tight">{d.name}</h3>
                    </div>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{d.description}</p>
                </div>
                <div className="text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2.5 text-slate-600 dark:text-slate-400">
                  <strong>Leadership:</strong> {d.leadership_text || 'Department Command'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== ANNOUNCEMENTS PAGE ==================== */}
      {page === 'announcements' && (
        <div className="max-w-5xl mx-auto px-6 py-12 w-full space-y-6">
          <PageIntro
            title="Public Announcements"
            subtitle="Department Notices"
            who="Public visitors and employees"
            what="Recent department-wide announcements published by management."
            next="Browse announcements below. Management posts new announcements through the Operations Portal."
          />
          <GuidancePanel
            title="Announcements Page Guide"
            sections={[
              {
                heading: 'What You Will See',
                items: [
                  { label: 'Announcement Cards', description: 'Each card shows the title, content, posting date, and division (if division-specific).' },
                  { label: 'Department-Wide vs Division-Specific', description: 'Some announcements apply to all departments; others are scoped to a specific division.' },
                ]
              },
              {
                heading: 'How to Use',
                items: [
                  { label: 'Read Announcements', description: 'Scroll through the list to see all published announcements.' },
                  { label: 'No Announcements?', description: 'If none are shown, management has not published any public announcements yet.' },
                ]
              }
            ]}
            open={false}
          />
          {announcements.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 p-8 rounded-lg border border-slate-200 dark:border-slate-800 text-sm text-slate-500">No announcements posted yet.</div>
          ) : announcements.map(a => (
            <div key={a.id} className="bg-white dark:bg-slate-900 p-6 rounded-lg border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span className="font-bold text-orange-600 uppercase">{a.division_code || 'Department'}</span>
                <span>{formatDateOnly(a.created_at)}</span>
              </div>
              <h3 className="text-lg font-bold mb-2">{a.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{a.content}</p>
            </div>
          ))}
        </div>
      )}

      {/* ==================== PUBLIC ROADWORK PAGE ==================== */}
      {page === 'roadwork' && (
        <div className="max-w-6xl mx-auto px-6 py-12 w-full space-y-6">
          <PageIntro
            title="Active & Scheduled Roadwork"
            subtitle="Road Closures & Advisories"
            who="Public visitors and commuters"
            what="Approved citywide construction zones, lane closures, and roadwork advisories."
            next="Review active roadwork below. Each item shows location, type, status, and scheduled dates."
          />
          <GuidancePanel
            title="Roadwork Page Guide"
            sections={[
              {
                heading: 'What Each Item Shows',
                items: [
                  { label: 'Request ID', description: 'Unique tracking identifier for the roadwork request.' },
                  { label: 'Status', description: 'Current approval and work status (Open, Approved, Scheduled, In Progress, Completed).' },
                  { label: 'Work Type', description: 'Type of work being performed (construction, maintenance, traffic control, etc.).' },
                  { label: 'Location', description: 'Street or area where the work is taking place.' },
                  { label: 'Dates', description: 'Proposed start and end dates for the work zone.' },
                ]
              }
            ]}
            open={false}
          />
          <div>
            <h1 className="text-3xl font-black uppercase tracking-tight">Active & Scheduled Roadwork</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Approved citywide construction zones and lane advisories.</p>
          </div>
          {roadworks.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 p-10 rounded-lg border border-slate-200 dark:border-slate-800 text-center">
              <CheckCircle2 size={36} className="mx-auto text-emerald-600 mb-2" />
              <p className="font-bold">All Clear</p>
              <p className="text-xs text-slate-500">No active public roadwork advisories at this time.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {roadworks.map((rw) => (
                <div key={rw.request_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-500">{rw.request_id}</span>
                      <StatusBadge status={rw.status} />
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{rw.work_type}</span>
                    </div>
                    <h3 className="font-bold text-lg">{rw.location} {rw.road_affected ? `(${rw.road_affected})` : ''}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{rw.description}</p>
                  </div>
                  <div className="text-xs text-slate-500 shrink-0 space-y-1">
                    {rw.proposed_start && <p>Start: <strong>{rw.proposed_start}</strong></p>}
                    {rw.proposed_end && <p>End: <strong>{rw.proposed_end}</strong></p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== RECRUITMENT & APPLICATIONS ==================== */}
      {page === 'recruitment' && (
        <div className="max-w-6xl mx-auto px-6 py-12 w-full grid lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
            <PageIntro
              title="Department Recruitment Application"
              subtitle="Join Lakeview DOT"
              who="Public applicants seeking employment with Lakeview DOT"
              what="Application form for joining the department. Accepted applicants receive an employee profile and Probationary role."
              next="Select a category, fill in your Discord username and ID, answer the questions, and submit. Save your tracking ID to check status later."
            />
            <GuidancePanel
              title="Recruitment Guide"
              sections={[
                {
                  heading: 'How to Apply',
                  items: [
                    { label: 'Step 1', description: 'Select an application category from the dropdown.' },
                    { label: 'Step 2', description: 'Enter your Discord username and Discord user ID (required).' },
                    { label: 'Step 3', description: 'Answer all category-specific questions.' },
                    { label: 'Step 4', description: 'Submit the form and save your tracking ID.' },
                  ]
                },
                {
                  heading: 'After Submission',
                  items: [
                    { label: 'Review', description: 'Management reviews applications and posts alerts to the applications channel.' },
                    { label: 'Acceptance', description: 'Accepted applicants get an employee profile and Probationary rank.' },
                    { label: 'Tracking', description: 'Use your tracking ID to check application status.' },
                  ]
                }
              ]}
              open={false}
            />
            <div>
              <h1 className="text-2xl font-black uppercase tracking-tight">Department Recruitment Application</h1>
              <p className="text-xs text-slate-500 mt-1">Accepted applicants automatically receive an employee profile and Probationary role.</p>
            </div>

            {appErr && <AlertBanner type="error" message={appErr} onClose={() => setAppErr('')} />}
            {appSubmittedId && (
              <AlertBanner
                type="success"
                message={`Application submitted! Your tracking ID is ${appSubmittedId}. Save it to check your status.`}
              />
            )}

            <form onSubmit={submitApplication} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Application Category</label>
                <select
                  value={selectedCat?.id || ''}
                  onChange={e => setSelectedCat(categories.find(c => String(c.id) === e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {selectedCat?.description && <p className="text-xs text-slate-500 mt-1">{selectedCat.description}</p>}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Discord Username *</label>
                  <input required value={appDiscordUsername} onChange={e => setAppDiscordUsername(e.target.value)} placeholder="e.g. operator_joe" className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Discord User ID (Recommended for Role Sync)</label>
                  <input value={appDiscordId} onChange={e => setAppDiscordId(e.target.value)} placeholder="18-digit Discord ID" className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>

              {(selectedCat?.fields || []).map((f: any) => (
                <div key={f.key}>
                  <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                    {f.label} {f.required ? '*' : ''}
                  </label>
                  {f.type === 'textarea' ? (
                    <textarea
                      required={f.required}
                      rows={3}
                      value={appAnswers[f.key] || ''}
                      onChange={e => setAppAnswers({ ...appAnswers, [f.key]: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  ) : (
                    <input
                      required={f.required}
                      value={appAnswers[f.key] || ''}
                      onChange={e => setAppAnswers({ ...appAnswers, [f.key]: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  )}
                </div>
              ))}

              <button type="submit" className="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm rounded">
                Submit Application
              </button>
            </form>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
              <h2 className="font-bold text-lg flex items-center gap-2"><Search size={18} /> Track Application Status</h2>
              <form onSubmit={lookupApplication} className="flex gap-2">
                <input required value={appTrackId} onChange={e => setAppTrackId(e.target.value)} placeholder="APP-..." className="flex-1 px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <button type="submit" className="px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded">Check</button>
              </form>
              {appTrackResult && (
                appTrackResult.error ? (
                  <p className="text-xs text-rose-600">{appTrackResult.error}</p>
                ) : (
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                    <div className="flex justify-between items-center">
                      <span className="font-mono font-bold">{appTrackResult.application_id}</span>
                      <StatusBadge status={appTrackResult.status} />
                    </div>
                    <p><strong>Applicant:</strong> {appTrackResult.discord_username}</p>
                    <p><strong>Category:</strong> {appTrackResult.type}</p>
                    {appTrackResult.interview_date && <p><strong>Interview:</strong> {appTrackResult.interview_date}</p>}
                    {appTrackResult.review_notes && <p><strong>Notes:</strong> {appTrackResult.review_notes}</p>}
                  </div>
                )
              )}
            </div>

            <div className="bg-slate-900 text-white rounded-lg p-6 border-l-4 border-orange-500 space-y-3">
              <h3 className="font-bold text-sm uppercase tracking-wider text-orange-400">Or Apply in Discord</h3>
              <p className="text-xs text-slate-300">Join the Lakeview DOT Discord server to connect with Field Training Officers and receive instant application alerts.</p>
              <a href={DISCORD_INVITE_LINK} target="_blank" rel="noreferrer" className="inline-block px-4 py-2 bg-orange-600 hover:bg-orange-500 rounded text-xs font-bold">
                Join Discord Server
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ==================== LOGIN PAGE ==================== */}
      {page === 'login' && (
        <div className="max-w-4xl mx-auto px-6 py-12 w-full space-y-6">
          <div className="text-center">
            <h1 className="text-3xl font-black uppercase tracking-tight">Lakeview DOT Portal Login</h1>
            <p className="text-sm text-slate-500 mt-1">Sign in with Discord OAuth2, a Discord Bot <code>/login</code> code, or your portal credentials.</p>
          </div>

          {loginError && <AlertBanner type="error" message={loginError} onClose={() => setLoginError('')} />}

          {setupStatus?.needsInitialSetup && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg p-6 space-y-4">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
                <Shield size={18} /> First-Time Director Setup (One-Time Initialization)
              </div>
              <p className="text-xs text-amber-900 dark:text-amber-200">
                No Director password account has been created yet. Use the one-time setup key provided by the system administrator to create the primary Director account.
              </p>
              <form onSubmit={handleInitialDirectorSetup} className="grid sm:grid-cols-2 gap-3">
                <input required value={setupForm.username} onChange={e => setSetupForm({ ...setupForm, username: e.target.value })} placeholder="Username (hypol17)" className="px-3 py-2 text-sm rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950" />
                <input required value={setupForm.displayName} onChange={e => setSetupForm({ ...setupForm, displayName: e.target.value })} placeholder="Display Name" className="px-3 py-2 text-sm rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950" />
                <input value={setupForm.discordId} onChange={e => setSetupForm({ ...setupForm, discordId: e.target.value })} placeholder="Discord User ID (optional)" className="px-3 py-2 text-sm rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950" />
                <input required type="password" minLength={8} value={setupForm.password} onChange={e => setSetupForm({ ...setupForm, password: e.target.value })} placeholder="New Password (8+ chars)" className="px-3 py-2 text-sm rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950" />
                <input required type="password" autoComplete="one-time-code" value={setupForm.setupKey} onChange={e => setSetupForm({ ...setupForm, setupKey: e.target.value })} placeholder="One-Time Director Setup Key" className="sm:col-span-2 px-3 py-2 text-sm rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950" />
                <button type="submit" disabled={loginBusy} className="sm:col-span-2 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm rounded">
                  Initialize Director Account & Sign In
                </button>
              </form>
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-6">
            {/* Option 1: Password Login */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
              <h2 className="font-bold text-base flex items-center gap-2"><LogIn size={18} className="text-orange-600" /> Credentials Login</h2>
              <form onSubmit={handlePasswordLogin} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Username</label>
                  <input required value={loginUsername} onChange={e => setLoginUsername(e.target.value)} className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Password</label>
                  <input required type="password" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <button type="submit" disabled={loginBusy} className="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm rounded">
                  Sign In
                </button>
              </form>
            </div>

            {/* Option 2: Discord Login (OAuth2 + /login Bot Code) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
              <div>
                <h2 className="font-bold text-base flex items-center gap-2"><KeyRound size={18} className="text-indigo-500" /> Discord Authentication</h2>
                <p className="text-xs text-slate-500 mt-1">Run <code>/login</code> in the Lakeview DOT Discord server for an instant one-time code, or use Discord OAuth2.</p>
              </div>

              <form onSubmit={handleBotCodeLogin} className="space-y-2">
                <label className="block text-xs font-bold uppercase text-slate-500">One-Time Discord <code>/login</code> Code</label>
                <div className="flex gap-2">
                  <input required value={botCode} onChange={e => setBotCode(e.target.value.toUpperCase())} placeholder="e.g. A1B2C3D4" className="flex-1 px-3 py-2 text-sm font-mono uppercase rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <button type="submit" disabled={loginBusy} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded">Verify</button>
                </div>
              </form>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={startDiscordLogin}
                  className="w-full py-2.5 px-4 bg-[#5865F2] hover:bg-[#4752C4] text-white font-bold text-sm rounded flex items-center justify-center gap-2"
                >
                  Continue with Discord OAuth2
                </button>
                {setupStatus && !setupStatus.discordOAuthConfigured && (
                  <p className="text-[11px] text-slate-500 mt-2">Discord OAuth is not fully configured on the backend; use the <code>/login</code> code or portal credentials until configured.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Handbook Page */}
      {page === 'handbook' && <HandbookPage getCms={getCms} />}

      {/* Contact Page */}
      {page === 'contact' && <ContactPage getCms={getCms} setComplaintOpen={setComplaintOpen} />}

    </div>
  );
}

export function HandbookPage({ getCms }: { getCms: (key: string, fallback: string) => string }) {
  return (
    <div className="max-w-4xl mx-auto px-6 py-12 w-full">
      <PageIntro
        title={getCms('handbook.title', 'Employee Handbook')}
        subtitle="Department policies and standards"
        who="All employees, applicants, and the public"
        what="Governing policies, conduct expectations, training requirements, and leave procedures."
        next="Review each section below. Employees are responsible for knowing and following these standards."
      />
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 space-y-6">
        <div>
          <h2 className="font-bold text-lg mb-3">Mission</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{getCms('handbook.mission', 'To keep Lakeview City roadways safe, accessible, and properly maintained.')}</p>
        </div>
        <div>
          <h2 className="font-bold text-lg mb-3">Expected Conduct</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{getCms('handbook.expected_conduct', 'Follow the chain of command. Treat colleagues and the public with respect. Maintain accurate logs. Report misconduct through OOS channels.')}</p>
        </div>
        <div>
          <h2 className="font-bold text-lg mb-3">Training Requirements</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{getCms('handbook.training', 'Complete the Field Training Bureau (FTO) program before independent field duties.')}</p>
        </div>
        <div>
          <h2 className="font-bold text-lg mb-3">Leave of Absence</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{getCms('handbook.leave', 'Submit LOA requests through the Employee Portal at least 7 days in advance.')}</p>
        </div>
      </div>
    </div>
  );
}

export function ContactPage({ getCms, setComplaintOpen }: { getCms: (key: string, fallback: string) => string; setComplaintOpen: (open: boolean) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-6 py-12 w-full">
      <PageIntro
        title="Contact Lakeview DOT"
        subtitle="Get in touch with the department"
        who="Public, employees, and external partners"
        what="Support options, Discord server link, and ticket submission."
        next="Use the Discord server for immediate support or submit a complaint through the portal."
      />
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 space-y-6">
        <div>
          <h2 className="font-bold text-lg mb-3">Department Contact</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{getCms('contact.info', 'Reach Department Command through the official Lakeview DOT Discord server or submit a support ticket directly in Discord.')}</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-6">
          <div className="p-4 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <h3 className="font-bold text-sm mb-2">Discord Server</h3>
            <p className="text-xs text-slate-500 mb-3">Join the official Lakeview DOT Discord for real-time support, announcements, and ticket creation.</p>
            <a href={DISCORD_INVITE_LINK} target="_blank" rel="noopener noreferrer" className="inline-block px-4 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-sm font-bold rounded">Join Discord</a>
          </div>
          <div className="p-4 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <h3 className="font-bold text-sm mb-2">File / Track Complaint</h3>
            <p className="text-xs text-slate-500 mb-3">Submit a complaint to the Office of Standards or track an existing complaint by tracking code.</p>
            <button onClick={() => setComplaintOpen(true)} className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold rounded">Open Complaint Form</button>
          </div>
        </div>
      </div>
    </div>
  );
}
