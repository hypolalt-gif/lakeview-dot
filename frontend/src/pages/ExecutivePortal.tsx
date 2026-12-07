import { useEffect, useState } from 'react';
import { Activity, Database, Download, Edit, Plus, RefreshCw, Search, Settings, ShieldAlert } from 'lucide-react';
import { api, API_URL, type AuthState, formatDateTime } from '../lib/api';
import { AlertBanner, LoadingBlock, SimpleBarChart, StatCard, StatusBadge, PageIntro, GuidancePanel } from '../components/UI';

export type ExecutiveTab = 'exec_dashboard' | 'audit_logs' | 'reports' | 'system_config' | 'cms';
type RankPermissionRow = {
  name: string;
  is_management: number;
  is_executive: number;
  can_clock_in: number;
};

export function ExecutivePortal({ tab, auth, refreshSignal }: { tab: ExecutiveTab; auth: AuthState; refreshSignal: number }) {
  const [overview, setOverview] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditQuery, setAuditQuery] = useState('');
  const [config, setConfig] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Editable eligibility state
  const [elig, setElig] = useState<any>(null);

  // CMS state
  const [cmsContent, setCmsContent] = useState<any[]>([]);
  const [cmsEditingKey, setCmsEditingKey] = useState<string | null>(null);
  const [cmsEditValue, setCmsEditValue] = useState('');
  const [cmsEditType, setCmsEditType] = useState('text');
  const [cmsEditSection, setCmsEditSection] = useState('general');
  const [cmsEditPublished, setCmsEditPublished] = useState(true);
  const [cmsVersions, setCmsVersions] = useState<any[]>([]);
  const [cmsViewingKey, setCmsViewingKey] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    try {
      if (tab === 'exec_dashboard') {
        const [ov, an] = await Promise.all([
          api.get('/api/executive/overview').then(r => r.data),
          api.get('/api/executive/analytics').then(r => r.data)
        ]);
        setOverview(ov);
        setAnalytics(an);
      }
      if (tab === 'audit_logs') {
        setAuditLogs(await api.get(`/api/executive/audit-logs?q=${encodeURIComponent(auditQuery)}`).then(r => r.data));
      }
      if (tab === 'system_config') {
        const cfg = await api.get('/api/executive/config').then(r => r.data);
        setConfig(cfg);
        const eligSetting = cfg.settings.find((s: any) => s.key === 'clock_in_eligibility')?.parsedValue;
        if (eligSetting) setElig(eligSetting);
      }
      if (tab === 'cms') {
        setCmsContent(await api.get('/api/executive/cms/content').then(r => r.data));
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Executive access required.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [tab, refreshSignal]);

  if (!auth.permissions?.isExecutive) {
    return <AlertBanner type="error" message="Executive Command authorization required." />;
  }

  async function saveRoleMapping(r: any, newRoleId: string) {
    await api.put('/api/executive/config/role-mapping', {
      name: r.name, roleId: newRoleId, category: r.category, rankLevel: r.rank_level
    });
    setMsg({ type: 'success', text: `Saved Discord role mapping for ${r.name}.` });
    loadData();
  }

  async function saveRankPermissions(rank: RankPermissionRow, field: 'isManagement' | 'isExecutive' | 'canClockIn', checked: boolean) {
    const values = {
      rank: rank.name,
      isManagement: field === 'isManagement' ? checked : Boolean(rank.is_management),
      isExecutive: field === 'isExecutive' ? checked : Boolean(rank.is_executive),
      canClockIn: field === 'canClockIn' ? checked : Boolean(rank.can_clock_in)
    };
    try {
      await api.put('/api/executive/config/rank-permissions', values);
      setMsg({ type: 'success', text: `Updated permissions for ${rank.name}.` });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update rank permissions.' });
    }
  }

  async function saveChannelMapping(ch: any, newChannelId: string, newGuildId: string) {
    await api.put('/api/executive/config/channel-mapping', {
      name: ch.name, channelId: newChannelId, guildId: newGuildId
    });
    setMsg({ type: 'success', text: `Saved Discord channel mapping for ${ch.name}.` });
    loadData();
  }

  async function loadCmsContent(key: string) {
    const data = await api.get(`/api/executive/cms/content/${key}`).then(r => r.data);
    setCmsVersions(data.versions || []);
    setCmsViewingKey(key);
  }

  async function saveCmsContent() {
    if (cmsEditingKey === null) return;
    try {
      await api.put(`/api/executive/cms/content/${cmsEditingKey}`, {
        content_value: cmsEditValue,
        content_type: cmsEditType,
        section: cmsEditSection,
        is_published: cmsEditPublished
      });
      setMsg({ type: 'success', text: 'Content saved successfully.' });
      setCmsEditingKey(null);
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to save content.' });
    }
  }

  async function publishCmsContent(key: string, publish: boolean) {
    try {
      await api.post(`/api/executive/cms/content/${key}/publish`, { is_published: publish });
      setMsg({ type: 'success', text: `Content ${publish ? 'published' : 'unpublished'}.` });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update publish status.' });
    }
  }

  async function restoreCmsContent(key: string, version: number) {
    try {
      await api.post(`/api/executive/cms/content/${key}/restore`, { version });
      setMsg({ type: 'success', text: `Restored content to version ${version}.` });
      loadCmsContent(key);
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to restore content.' });
    }
  }

  async function saveEligibility() {
    await api.put('/api/executive/config/setting', {
      key: 'clock_in_eligibility',
      value: elig,
      category: 'attendance'
    });
    setMsg({ type: 'success', text: 'Updated clock-in eligibility rules.' });
    loadData();
  }

  async function downloadReport(type: string, format: 'csv' | 'json') {
    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/api/executive/reports/export?type=${type}&format=${format}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lkdot-${type}-report.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadBackup() {
    const token = localStorage.getItem('token');
    if (!token) {
      setMsg({ type: 'error', text: 'Your login session has expired. Sign in again before downloading a backup.' });
      return;
    }

    try {
      const res = await fetch(`${API_URL}/api/executive/backup`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Backup failed' }));
        setMsg({ type: 'error', text: err.error || 'Backup download failed.' });
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lakeview-dot-backup-${new Date().toISOString().slice(0, 10)}.sqlite`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setMsg({
        type: 'error',
        text: 'Could not reach the backup service. Check the API connection and production CORS configuration, then retry.'
      });
    }
  }

  return (
    <div className="space-y-6">
      {msg && <AlertBanner type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

      {/* ==================== EXECUTIVE DASHBOARD ==================== */}
      {tab === 'exec_dashboard' && (
        loading ? <LoadingBlock /> : (
          <div className="space-y-6">
            <PageIntro
              title="Executive Dashboard"
              subtitle="Executive Command Center"
              who="Executive Board members"
              what="Executive-level overview of department analytics, OOS cases, pending approvals, system health, and Discord sync queue status."
              next="Review system health and sync queue, then navigate to Audit Logs, Reports, System Configuration, or CMS using the sidebar."
            />
            <GuidancePanel
              title="Executive Dashboard Guide"
              sections={[
                {
                  heading: 'Key Metrics',
                  items: [
                    { label: 'Employees', description: 'Total employee count across all divisions.' },
                    { label: 'On Duty Now', description: 'Employees currently clocked in.' },
                    { label: 'OOS Open Cases', description: 'Open OOS investigations (restricted without OOS access).' },
                    { label: 'Pending Approvals', description: 'Items awaiting executive approval.' },
                    { label: 'DB Size', description: 'Current database size.' },
                  ]
                },
                {
                  heading: 'Sync Queue',
                  items: [
                    { label: 'Completed Syncs', description: 'Discord synchronization tasks completed successfully.' },
                    { label: 'Pending Retries', description: 'Sync tasks queued for retry after temporary failure.' },
                    { label: 'Failed Syncs', description: 'Sync tasks that exhausted all retry attempts.' },
                  ]
                },
                {
                  heading: 'What You Can Do',
                  items: [
                    { label: 'Audit Logs', description: 'Review all system audit events and actions.' },
                    { label: 'Reports & Exports', description: 'Generate and export department reports.' },
                    { label: 'System Configuration', description: 'Configure system settings and Discord integration.' },
                    { label: 'Content Management', description: 'Manage website content and CMS entries.' },
                  ]
                }
              ]}
              open={false}
            />
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <StatCard label="Employees" value={analytics?.department?.totalEmployees ?? 0} />
              <StatCard label="On Duty Now" value={analytics?.department?.onDutyEmployees ?? 0} accent="emerald" />
              <StatCard label="OOS Open Cases" value={analytics?.oos ? analytics.oos.openCases : 'Restricted'} accent="rose" />
              <StatCard label="Pending Approvals" value={analytics?.oos ? analytics.oos.pendingApprovals : 'Restricted'} accent="orange" />
              <StatCard label="DB Size" value={`${overview?.systemHealth?.dbSizeKb ?? 0} KB`} icon={Database} accent="blue" />
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <SimpleBarChart
                title="Division Personnel & Hours"
                valueSuffix="h"
                data={(analytics?.divisions || []).map((d: any) => ({ label: d.division || 'Unassigned', value: Number(d.hours || 0) }))}
              />
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
                <h3 className="font-bold uppercase text-slate-500 flex items-center gap-2"><Activity size={15} /> System Health & Sync Queue</h3>
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Completed Syncs</p><p className="text-lg font-bold">{overview?.syncStats?.completed ?? 0}</p></div>
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Pending Retries</p><p className="text-lg font-bold">{overview?.syncStats?.pending ?? 0}</p></div>
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Failed Syncs</p><p className="text-lg font-bold text-rose-600">{overview?.syncStats?.failed ?? 0}</p></div>
                </div>
                <h4 className="font-bold uppercase text-slate-500 pt-2">Recent Management Activity</h4>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {(overview?.managementActivity || []).map((m: any, i: number) => (
                    <div key={i} className="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1">
                      <span><strong>{m.actor_name}</strong> — {m.action_type}</span>
                      <span className="font-mono">{m.count}x</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )
      )}

      {/* ==================== AUDIT LOGS ==================== */}
      {tab === 'audit_logs' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
              <input value={auditQuery} onChange={e => setAuditQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && loadData()} placeholder="Search audit event, actor, or record ID..." className="w-full pl-9 pr-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            </div>
            <button onClick={loadData} className="px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded">Search</button>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase">
                  <tr><th className="p-3">Event ID</th><th className="p-3">Action</th><th className="p-3">Actor</th><th className="p-3">Record</th><th className="p-3">Source</th><th className="p-3">Timestamp</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {auditLogs.map(a => (
                    <tr key={a.event_id}>
                      <td className="p-3 font-mono">{a.event_id}</td>
                      <td className="p-3 font-bold">{a.action_type}</td>
                      <td className="p-3">{a.actor_name || a.actor_discord_id || 'System'}</td>
                      <td className="p-3 font-mono">{a.related_record_id || '—'}</td>
                      <td className="p-3 uppercase">{a.source}</td>
                      <td className="p-3">{formatDateTime(a.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== REPORTS & EXPORTS ==================== */}
      {tab === 'reports' && (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { key: 'employees', title: 'Employee Roster Report', desc: 'Complete personnel directory, ranks, divisions, and logged hours.' },
            { key: 'attendance', title: 'Attendance Sessions Report', desc: 'Immutable duty sessions, sources, and durations.' },
            { key: 'audit', title: 'Audit Trail Export', desc: 'Complete chronological security and operational audit logs.' },
            { key: 'roadwork', title: 'Roadwork Projects Report', desc: 'All submitted, approved, and completed roadwork requests.' },
            { key: 'applications', title: 'Recruitment Applications', desc: 'Submitted applications and reviewer outcomes.' }
          ].map(rep => (
            <div key={rep.key} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-4">
              <div>
                <h3 className="font-bold text-sm">{rep.title}</h3>
                <p className="text-xs text-slate-500 mt-1">{rep.desc}</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => downloadReport(rep.key, 'csv')} className="flex-1 py-2 bg-orange-600 text-white text-xs font-bold rounded flex items-center justify-center gap-1"><Download size={13} /> CSV</button>
                <button onClick={() => downloadReport(rep.key, 'json')} className="flex-1 py-2 bg-slate-900 text-white text-xs font-bold rounded flex items-center justify-center gap-1"><Download size={13} /> JSON</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ==================== SYSTEM CONFIGURATION & BACKUPS ==================== */}
      {tab === 'system_config' && (
        loading ? <LoadingBlock /> : config && (
          <div className="space-y-6">
            {/* Director Database Backup + Bot Status */}
            <div className="bg-slate-900 text-white rounded-lg p-5 flex flex-wrap items-center justify-between gap-4 border-l-4 border-orange-500">
              <div className="text-xs space-y-1">
                <p className="font-bold text-sm flex items-center gap-2"><Settings size={16} className="text-orange-400" /> System & Backup Controls</p>
                <p className="text-slate-300">Discord Bot Token Status: <strong>{config.botEnvConfigured ? 'Configured in .env' : 'Not Configured'}</strong></p>
              </div>
              <div className="flex gap-2">
                <button onClick={async () => { await api.post('/api/executive/sync-tasks/retry-all'); loadData(); }} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-xs font-bold rounded flex items-center gap-1.5">
                  <RefreshCw size={14} /> Retry Failed Syncs
                </button>
                {auth.permissions.isDirector && (
                  <button onClick={downloadBackup} className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-xs font-bold rounded flex items-center gap-1.5">
                    <Database size={14} /> Download SQLite Backup
                  </button>
                )}
              </div>
            </div>

            {/* Clock-In Eligibility Config */}
            {elig && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
                <h3 className="font-bold text-sm">Clock-In Eligibility Policy</h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={elig.allowTrainees} onChange={e => setElig({ ...elig, allowTrainees: e.target.checked })} /> Allow Probationary / Trainees to Clock In</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={elig.blockOnLoa} onChange={e => setElig({ ...elig, blockOnLoa: e.target.checked })} /> Block Employees on LOA</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={elig.blockSuspended} onChange={e => setElig({ ...elig, blockSuspended: e.target.checked })} /> Block Suspended Employees</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={elig.requireCertification} onChange={e => setElig({ ...elig, requireCertification: e.target.checked })} /> Require Specific Certification</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={elig.requireApprovedAssignment} onChange={e => setElig({ ...elig, requireApprovedAssignment: e.target.checked })} /> Require Active Assignment</label>
                  <div className="flex items-center gap-2">
                    <span>Abandoned Max Hours:</span>
                    <input type="number" min={1} max={48} value={elig.abandonedSessionMaxHours || 12} onChange={e => setElig({ ...elig, abandonedSessionMaxHours: Number(e.target.value) })} className="w-16 p-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  </div>
                </div>
                <button onClick={saveEligibility} className="px-4 py-2 bg-orange-600 text-white font-bold rounded">Save Eligibility Policy</button>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
              <h3 className="font-bold text-sm">Rank Permission Configuration</h3>
              <p className="text-slate-500">These settings control backend authorization. Executive ranks also receive Management access; Field Supervisor cannot be configured as Management.</p>
              <div className="space-y-2">
                {(config.ranks || []).map((rank: RankPermissionRow) => (
                  <div key={rank.name} className="grid md:grid-cols-[1fr_auto_auto_auto] gap-3 items-center border-b border-slate-100 dark:border-slate-800 pb-2">
                    <span className="font-semibold">{rank.name}</span>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={Boolean(rank.is_management)} disabled={rank.name === 'Field Supervisor' || Boolean(rank.is_executive)} onChange={e => saveRankPermissions(rank, 'isManagement', e.target.checked)} />
                      Management
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={Boolean(rank.is_executive)} onChange={e => saveRankPermissions(rank, 'isExecutive', e.target.checked)} />
                      Executive
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={Boolean(rank.can_clock_in)} onChange={e => saveRankPermissions(rank, 'canClockIn', e.target.checked)} />
                      Can clock in
                    </label>
                  </div>
                ))}
              </div>
            </div>

            {/* Discord Role & Channel Mappings */}
            <div className="grid lg:grid-cols-2 gap-6 text-xs">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2.5">
                <h3 className="font-bold text-sm">Discord Role ID Mappings</h3>
                {config.roles.map((r: any) => (
                  <RoleMappingRow key={r.name} row={r} onSave={saveRoleMapping} />
                ))}
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2.5">
                <h3 className="font-bold text-sm">Discord Channel ID Mappings</h3>
                {config.channels.map((ch: any) => (
                  <ChannelMappingRow key={ch.name} row={ch} onSave={saveChannelMapping} />
                ))}
              </div>
            </div>

            {/* Sync Queue Log */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
              <h3 className="font-bold text-sm flex items-center gap-2"><ShieldAlert size={15} /> Recent Synchronization Tasks</h3>
              {config.syncTasks.length === 0 ? <p className="text-slate-400">No sync tasks queued yet.</p> : (
                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {config.syncTasks.map((t: any) => (
                    <div key={t.id} className="flex flex-wrap justify-between items-center gap-2 p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div>
                        <span className="font-mono font-bold mr-2">{t.task_id || t.id}</span>
                        <span className="font-semibold">{t.task_type}</span>
                        {t.last_error && <span className="text-rose-600 ml-2">({t.last_error})</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={t.status} />
                        {t.status !== 'completed' && (
                          <button onClick={async () => { await api.post(`/api/executive/sync-tasks/${t.id}/retry`); loadData(); }} className="px-2 py-1 bg-indigo-600 text-white rounded font-bold">Retry</button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* ==================== CMS CONTENT MANAGEMENT ==================== */}
      {tab === 'cms' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold flex items-center gap-2"><Edit size={20} /> Content Management Center</h2>
            <button onClick={() => { setCmsEditingKey(null); setCmsEditValue(''); setCmsEditType('text'); setCmsEditSection('general'); setCmsEditPublished(true); }} className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded flex items-center gap-2">
              <Plus size={14} /> New Content
            </button>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            {/* Content List */}
            <div className="lg:col-span-2 space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase">
                      <tr>
                        <th className="p-3">Key</th>
                        <th className="p-3">Section</th>
                        <th className="p-3">Type</th>
                        <th className="p-3">Version</th>
                        <th className="p-3">Published</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {cmsContent.map((item: any) => (
                        <tr key={item.content_key} className="hover:bg-slate-50 dark:hover:bg-slate-950">
                          <td className="p-3 font-mono font-bold">{item.content_key}</td>
                          <td className="p-3">{item.section}</td>
                          <td className="p-3">{item.content_type}</td>
                          <td className="p-3 font-mono">v{item.version}</td>
                          <td className="p-3">
                            <button onClick={() => publishCmsContent(item.content_key, !item.is_published)} className={`px-2 py-1 text-xs rounded border ${item.is_published ? 'bg-emerald-100 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                              {item.is_published ? 'Published' : 'Draft'}
                            </button>
                          </td>
                          <td className="p-3 text-right space-y-1">
                            <button onClick={() => { setCmsEditingKey(item.content_key); setCmsEditValue(item.content_value); setCmsEditType(item.content_type); setCmsEditSection(item.section); setCmsEditPublished(item.is_published); }} className="px-3 py-1 bg-slate-900 text-white text-xs font-bold rounded">Edit</button>
                            <button onClick={() => loadCmsContent(item.content_key)} className="px-3 py-1 bg-indigo-600 text-white text-xs font-bold rounded">Versions</button>
                          </td>
                        </tr>
                      ))}
                      {cmsContent.length === 0 && (
                        <tr><td colSpan={6} className="p-4 text-slate-400 text-center">No website content found.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Editor Panel */}
            <div className="lg:col-span-1 space-y-4">
              {cmsEditingKey ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                  <h3 className="font-bold text-sm">Edit: <span className="font-mono text-xs">{cmsEditingKey}</span></h3>
                  <div className="space-y-3">
                    <label className="block text-xs font-bold text-slate-500">Content Value</label>
                    <textarea value={cmsEditValue} onChange={e => setCmsEditValue(e.target.value)} rows={6} className="w-full p-2 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <label className="block text-xs font-bold text-slate-500">Content Type</label>
                    <select value={cmsEditType} onChange={e => setCmsEditType(e.target.value)} className="w-full p-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option value="text">Text</option>
                      <option value="html">HTML</option>
                      <option value="markdown">Markdown</option>
                    </select>
                    <label className="block text-xs font-bold text-slate-500">Section</label>
                    <input value={cmsEditSection} onChange={e => setCmsEditSection(e.target.value)} className="w-full p-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-500"><input type="checkbox" checked={cmsEditPublished} onChange={e => setCmsEditPublished(e.target.checked)} /> Published</label>
                  </div>
                  <div className="flex gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
                    <button onClick={saveCmsContent} className="flex-1 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded">Save</button>
                    <button onClick={() => { setCmsEditingKey(null); setCmsEditValue(''); }} className="flex-1 py-2 bg-slate-500 hover:bg-slate-600 text-white text-xs font-bold rounded">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                  <h3 className="font-bold text-sm">Select content to edit</h3>
                  <p className="text-xs text-slate-500">Click "Edit" on any content item above to modify it. Use "Versions" to view and restore previous versions.</p>
                </div>
              )}

              {/* Version History Panel */}
              {cmsViewingKey && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                  <h3 className="font-bold text-sm">Version History: <span className="font-mono text-xs">{cmsViewingKey}</span></h3>
                  {cmsVersions.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center">No previous versions.</p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {cmsVersions.map((v: any) => (
                        <div key={`${v.content_key}-v${v.version}`} className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                          <div className="flex justify-between items-center mb-1">
                            <span className="font-mono font-bold text-xs">v{v.version}</span>
                            <span className="text-xs text-slate-400">{v.updated_by_name || 'System'} • {formatDateTime(v.created_at)}</span>
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words max-h-32 overflow-y-auto">{v.content_value}</div>
                          <button onClick={() => restoreCmsContent(cmsViewingKey!, v.version)} className="mt-2 px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold rounded">Restore This Version</button>
                        </div>
                      ))}
                    </div>
                  )}
                  <button onClick={() => setCmsViewingKey(null)} className="w-full py-1.5 bg-slate-500 hover:bg-slate-600 text-white text-xs font-bold rounded">Close</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RoleMappingRow({ row, onSave }: { row: any; onSave: (r: any, id: string) => void }) {
  const [val, setVal] = useState(row.role_id || '');
  return (
    <div className="flex items-center gap-2">
      <span className="w-36 font-semibold truncate">{row.name}</span>
      <input value={val} onChange={e => setVal(e.target.value)} className="flex-1 p-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
      <button onClick={() => onSave(row, val)} className="px-3 py-1.5 bg-slate-900 text-white font-bold rounded">Save</button>
    </div>
  );
}

function ChannelMappingRow({ row, onSave }: { row: any; onSave: (ch: any, cid: string, gid: string) => void }) {
  const [cid, setCid] = useState(row.channel_id || '');
  const [gid, setGid] = useState(row.guild_id || '');
  return (
    <div className="grid grid-cols-12 items-center gap-1.5">
      <span className="col-span-4 font-semibold truncate" title={row.name}>{row.name}</span>
      <input value={cid} onChange={e => setCid(e.target.value)} placeholder="Channel ID" className="col-span-4 p-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
      <input value={gid} onChange={e => setGid(e.target.value)} placeholder="Guild ID" className="col-span-2 p-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
      <button onClick={() => onSave(row, cid, gid)} className="col-span-2 py-1.5 bg-slate-900 text-white font-bold rounded">Save</button>
    </div>
  );
}
