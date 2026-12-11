import { useEffect, useState } from 'react';
import { Shield, Key, List, RefreshCw, Copy, Eye, EyeOff } from 'lucide-react';
import { api, type AuthState, formatDateTime } from '../lib/api';
import { AlertBanner, LoadingBlock, PageIntro } from '../components/UI';

type VaultTab = 'status' | 'settings' | 'audit';

export type { VaultTab };

export function DirectorVault({ tab, auth, refreshSignal }: { tab: VaultTab; auth: AuthState; refreshSignal: number }) {
  const [vaultStatus, setVaultStatus] = useState<any>(null);
  const [settings, setSettings] = useState<any[]>([]);
  const [auditLog, setAuditLog] = useState<any[]>([]);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkPassword, setLinkPassword] = useState('');
  const [updating, setUpdating] = useState<string | null>(null);
  const [updateMsg, setUpdateMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showSecret, setShowSecret] = useState<Record<string, boolean>>({});

  async function loadVault() {
    try {
      const [status, settingsRes, auditRes] = await Promise.all([
        api.get('/api/director-vault/status').then(r => r.data),
        api.get('/api/director-vault/settings').then(r => r.data),
        api.get('/api/director-vault/audit').then(r => r.data)
      ]);
      setVaultStatus(status);
      setSettings(settingsRes);
      setAuditLog(auditRes);
      setLinkError(null);
    } catch (err: any) {
      setLinkError(err.response?.data?.error || 'Failed to load vault status.');
    }
  }

  useEffect(() => { loadVault(); }, [tab, refreshSignal]);

  if (!auth.permissions?.isExecutive) {
    return <AlertBanner type="error" message="Executive Command authorization required." />;
  }

  async function handleLink() {
    setLinking(true);
    setLinkError(null);
    try {
      await api.post('/api/director-vault/link', { password: linkPassword });
      setVaultStatus({ ...vaultStatus, linked: true, isLinkedDirector: true });
      setLinkPassword('');
      loadVault();
      setUpdateMsg({ type: 'success', text: 'Director account linked successfully.' });
    } catch (err: any) {
      setLinkError(err.response?.data?.error || 'Linking failed.');
    } finally {
      setLinking(false);
    }
  }

  async function updateSetting(key: string, value: string) {
    setUpdating(key);
    try {
      await api.put('/api/director-vault/settings', { key, value });
      setUpdateMsg({ type: 'success', text: `Setting "${key}" updated.` });
      loadVault();
    } catch (err: any) {
      setUpdateMsg({ type: 'error', text: err.response?.data?.error || 'Update failed.' });
    } finally {
      setUpdating(null);
    }
  }

  function maskedValue(v: string, secret: boolean, show: boolean): string {
    if (!v) return '';
    if (secret && !show) return '••••••••' + v.slice(-4);
    return v;
  }

  const isLinked = vaultStatus?.linked;
  const isDirector = vaultStatus?.isLinkedDirector;

  return (
    <div className="space-y-6">
      <PageIntro title="Director Vault" subtitle="Executive Board configuration and audit" />

      {/* Status Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
        <div className="flex items-center gap-3 mb-4">
          <Shield size={20} className={isLinked ? 'text-emerald-500' : 'text-rose-500'} />
          <h3 className="font-semibold text-slate-900 dark:text-white">Vault Status</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/50">
            <div className="text-[10px] text-slate-500 uppercase font-bold">Logged In</div>
            <div className={isLinked ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'}>{auth?.user?.discord_username || auth?.user?.username || '—'}</div>
          </div>
          <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/50">
            <div className="text-[10px] text-slate-500 uppercase font-bold">Director Linked</div>
            <div className={isLinked ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{isLinked ? 'Yes' : 'No'}</div>
          </div>
          <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/50">
            <div className="text-[10px] text-slate-500 uppercase font-bold">Is Linked Director</div>
            <div className={isDirector ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{isDirector ? 'Yes' : 'No'}</div>
          </div>
        </div>
      </div>

      {/* Link Section (only if not linked) */}
      {!isLinked && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
          <div className="flex items-center gap-3 mb-4">
            <Key size={20} className="text-orange-500" />
            <h3 className="font-semibold text-slate-900 dark:text-white">First-Time Director Link</h3>
          </div>
          <AlertBanner type="info" message="Enter the one-time Director password from DIRECTOR_FIRST_PASSWORD. This links your immutable Discord ID as the Director. The password then stops working." />
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">Director Password</label>
              {linkError && <span className="text-xs text-rose-500">{linkError}</span>}
            </div>
            <input
              type="password"
              value={linkPassword}
              onChange={e => setLinkPassword(e.target.value)}
              placeholder="Enter one-time password"
              className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:ring-2 focus:ring-orange-500 outline-none"
              disabled={linking}
            />
            <button
              onClick={handleLink}
              disabled={linking || !linkPassword}
              className="w-full py-2.5 rounded bg-orange-600 hover:bg-orange-700 text-white font-semibold disabled:opacity-50 transition"
            >
              {linking ? 'Linking...' : 'Link Director Account'}
            </button>
          </div>
        </div>
      )}

      {/* Settings Section (only if linked director) */}
      {isLinked && isDirector && (
        <>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Configuration Settings</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">Edit bot and integration settings. Secret values are masked and never returned in full.</p>
            </div>
            <button
              onClick={() => { setUpdating(null); loadVault(); }}
              className="flex items-center gap-2 px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>

          {updateMsg && (
            <AlertBanner type={updateMsg.type} message={updateMsg.text} />
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  <th className="text-left p-3 text-xs font-bold text-slate-500 uppercase">Setting</th>
                  <th className="text-left p-3 text-xs font-bold text-slate-500 uppercase">Group</th>
                  <th className="text-left p-3 text-xs font-bold text-slate-500 uppercase">Value</th>
                  <th className="text-right p-3 text-xs font-bold text-slate-500 uppercase">Action</th>
                </tr>
              </thead>
              <tbody>
                {settings.map((s: any) => (
                  <tr key={s.key} className="border-b border-slate-100 dark:border-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="p-3">
                      <div className="font-medium text-slate-900 dark:text-white">{s.label}</div>
                      <div className="text-[10px] text-slate-400">{s.key}</div>
                    </td>
                    <td className="p-3 text-xs text-slate-500 dark:text-slate-400">{s.group}</td>
                    <td className="p-3">
                      {updating === s.key ? (
                        <div className="flex items-center gap-2">
                          <LoadingBlock />
                          <span className="text-xs text-slate-500">Updating...</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-slate-600 dark:text-slate-300 break-all truncate max-w-[200px]">
                            {maskedValue(s.isSet ? (s.display || '') : '', s.secret, showSecret[s.key])}
                          </span>
                          {s.secret && (
                            <button
                              onClick={() => setShowSecret({ ...showSecret, [s.key]: !showSecret[s.key] })}
                              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                              title={showSecret[s.key] ? 'Hide' : 'Show'}
                            >
                              {showSecret[s.key] ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                          )}
                          {s.isSet ? (
                              <Copy className="w-4 h-4 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300" />
                          ) : null}
                        </div>
                      )}
                      <div className="mt-1">
                        <input
                          type={s.secret && !showSecret[s.key] ? 'password' : 'text'}
                          value=""
                          onChange={e => (window as any).__draftValue = e.target.value}
                          placeholder={s.isSet ? 'Enter new value (leave blank to keep current)' : 'Enter value'}
                          className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:ring-2 focus:ring-orange-500 outline-none"
                        />
                      </div>
                      <div className="mt-2 flex gap-2">
                        <button
                          onClick={() => updateSetting(s.key, (window as any).__draftValue || '')}
                          disabled={updating !== null}
                          className="px-3 py-1.5 text-xs rounded bg-orange-600 hover:bg-orange-700 text-white disabled:opacity-50 transition"
                        >
                          Save
                        </button>
                        <button
                          onClick={() => { (window as any).__draftValue = ''; }}
                          className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                      {!s.isSet && <span className="text-[10px] text-rose-500 mt-1 block">Not configured</span>}
                    </td>
                    <td className="p-3 text-right">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${s.isSet ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-900 dark:text-rose-300'}`}>
                        {s.isSet ? 'Configured' : 'Not Set'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!isLinked && <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4"><p className="text-sm text-blue-800 dark:text-blue-200">Link your Director account using the password above, then return to this page to configure bot tokens, channel IDs, and other settings.</p></div>}

      {/* Audit Log Section */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
        <div className="flex items-center gap-3 mb-4">
          <List size={20} className="text-slate-500" />
          <h3 className="font-semibold text-slate-900 dark:text-white">Audit Log</h3>
        </div>
        {auditLog.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No audit events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  <th className="text-left p-3 text-xs font-bold text-slate-500 uppercase">Time</th>
                  <th className="text-left p-3 text-xs font-bold text-slate-500 uppercase">Actor</th>
                  <th className="text-left p-3 text-xs font-bold text-slate-500 uppercase">Action</th>
                  <th className="text-left p-3 text-xs font-bold text-slate-500 uppercase">Detail</th>
                </tr>
              </thead>
              <tbody>
                {auditLog.slice(0, 50).map((entry: any) => (
                  <tr key={entry.id} className="border-b border-slate-100 dark:border-slate-800/50">
                    <td className="p-3 text-[10px] text-slate-500 dark:text-slate-400">{formatDateTime(entry.at)}</td>
                    <td className="p-3 text-sm text-slate-700 dark:text-slate-300">{entry.actor || 'bot'}</td>
                    <td className="p-3 text-sm text-slate-700 dark:text-slate-300">{entry.action}</td>
                    <td className="p-3 text-[10px] text-slate-400 dark:text-slate-500">{entry.detail || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default DirectorVault;
