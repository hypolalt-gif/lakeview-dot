import React, { useEffect, useState } from 'react';
import {
  Activity, Bot, Pause, Play, Power, Radio, RefreshCw,
  Send, Settings, Square, Terminal, Volume2
} from 'lucide-react';
import { api, type AuthState, formatDateTime } from '../lib/api';
import { AlertBanner, LoadingBlock, StatCard, StatusBadge } from '../components/UI';

export function BotControlCenter({ auth, refreshSignal }: { auth: AuthState; refreshSignal: number }) {
  const [subTab, setSubTab] = useState<'overview' | 'voice' | 'automations' | 'sync' | 'commands' | 'logs'>('overview');
  const [botStatus, setBotStatus] = useState<any>(null);
  const [voiceData, setVoiceData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Voice speak & config forms
  const [speakForm, setSpeakForm] = useState({ text: '', channelId: '', priority: 'normal', speechRate: 0, volume: 100 });
  const [schedForm, setSchedForm] = useState({ title: '', message: '', category: 'department', priority: 'normal', voiceChannelId: '', scheduledFor: '' });
  const [voiceCfg, setVoiceCfg] = useState<any>(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [bRes, vRes] = await Promise.all([
        api.get('/api/bot/status').then(r => r.data),
        api.get('/api/voice/status').then(r => r.data)
      ]);
      setBotStatus(bRes);
      setVoiceData(vRes);
      if (vRes?.config && !voiceCfg) setVoiceCfg(vRes.config);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to load Bot Control Center.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadAll(); }, [refreshSignal]);

  if (!auth.permissions?.isManagement && !auth.permissions?.isExecutive) {
    return <AlertBanner type="error" message="Management or Executive authorization required." />;
  }

  async function sendImmediateVoice(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.post('/api/voice/speak', speakForm);
      setSpeakForm({ ...speakForm, text: '' });
      setMsg({ type: 'success', text: `Queued TTS announcement (${res.data.itemId}) in ${res.data.channelName}.` });
      loadAll();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to send voice announcement.' });
    }
  }

  async function voiceControl(action: string) {
    try {
      await api.post('/api/voice/control', { action, channelId: speakForm.channelId || voiceCfg?.defaultVoiceChannelId });
      setMsg({ type: 'success', text: `Voice control executed: ${action}` });
      loadAll();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Voice control failed.' });
    }
  }

  async function saveVoiceConfig() {
    try {
      await api.put('/api/voice/config', voiceCfg);
      setMsg({ type: 'success', text: 'Voice automation settings saved.' });
      loadAll();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to save voice config.' });
    }
  }

  const hb = botStatus?.heartbeat || {};
  const liveGuildVoice = voiceData?.liveVoiceState?.guilds?.[0] || hb?.voiceState?.guilds?.[0] || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight flex items-center gap-2">
            <Bot className="text-amber-600" size={20} /> Bot & Voice Automation Control Center
          </h2>
          <p className="text-xs text-slate-500">Manage LKDOT Management#5252, local TTS voice announcements, persistent automations, commands, and sync health.</p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs font-bold">
          {([
            ['overview', 'Overview'],
            ['voice', 'Voice & TTS'],
            ['automations', 'Automations'],
            ['sync', 'Sync Queue'],
            ['commands', 'Commands'],
            ['logs', 'Activity Logs']
          ] as const).map(([k, lbl]) => (
            <button key={k} onClick={() => setSubTab(k)} className={`px-3 py-2 rounded ${subTab === k ? 'bg-[#0f2744] text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {msg && <AlertBanner type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}
      {loading && !botStatus ? <LoadingBlock /> : null}

      {/* ==================== BOT OVERVIEW ==================== */}
      {subTab === 'overview' && botStatus && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard label="Bot Connection" value={hb.status === 'online' ? 'ONLINE' : 'OFFLINE'} icon={Power} accent={hb.status === 'online' ? 'emerald' : 'rose'} />
            <StatCard label="Uptime" value={`${Math.floor((hb.uptime_seconds || 0) / 60)}m`} icon={Activity} />
            <StatCard label="Guilds" value={hb.guild_count || 0} icon={Radio} accent="blue" />
            <StatCard label="Commands" value={hb.commands_count || 0} icon={Terminal} accent="orange" />
            <StatCard label="Reg Mode" value={String(hb.registration_mode || 'test').toUpperCase()} />
          </div>

          <div className="grid md:grid-cols-2 gap-6 text-xs">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
              <h3 className="font-bold text-sm uppercase text-slate-500">Bot Identity & Heartbeat</h3>
              <p><strong>Bot Tag:</strong> {hb.bot_tag || 'LKDOT Management#5252'}</p>
              <p><strong>Last Heartbeat:</strong> {formatDateTime(hb.last_heartbeat_at)}</p>
              <p><strong>Connected Guilds:</strong> {(hb.guilds || []).map((g: any) => `${g.name} (${g.id})`).join(', ') || 'Waiting for bot connection'}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
              <h3 className="font-bold text-sm uppercase text-slate-500">Live Voice Summary</h3>
              <p><strong>State:</strong> {liveGuildVoice?.connected ? `Connected to ${liveGuildVoice.channelName}` : 'Disconnected'}</p>
              <p><strong>Playback:</strong> {liveGuildVoice?.status || 'idle'} | Queue: {liveGuildVoice?.queueLength || 0}</p>
              <p><strong>Last Spoken:</strong> {liveGuildVoice?.lastAnnouncement?.text || 'None yet'}</p>
            </div>
          </div>
        </div>
      )}

      {/* ==================== VOICE & TTS AUTOMATION ==================== */}
      {subTab === 'voice' && (
        <div className="space-y-6 text-xs">
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Immediate Voice Announcement */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="font-bold text-sm flex items-center gap-2"><Volume2 size={16} className="text-amber-600" /> Immediate Voice TTS Broadcast</h3>
              <form onSubmit={sendImmediateVoice} className="space-y-2.5">
                <input placeholder="Target Voice Channel ID (blank uses default)" value={speakForm.channelId} onChange={e => setSpeakForm({ ...speakForm, channelId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
                <textarea required rows={3} maxLength={500} placeholder="Announcement text to speak aloud..." value={speakForm.text} onChange={e => setSpeakForm({ ...speakForm, text: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <div className="grid grid-cols-3 gap-2">
                  <select value={speakForm.priority} onChange={e => setSpeakForm({ ...speakForm, priority: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="normal">Normal</option><option value="high">High</option><option value="emergency">Emergency</option>
                  </select>
                  <input type="number" min={-5} max={5} value={speakForm.speechRate} onChange={e => setSpeakForm({ ...speakForm, speechRate: Number(e.target.value) })} placeholder="Speed (-5..5)" className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <input type="number" min={10} max={200} value={speakForm.volume} onChange={e => setSpeakForm({ ...speakForm, volume: Number(e.target.value) })} placeholder="Vol %" className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <button type="submit" className="w-full py-2.5 bg-[#0f2744] hover:bg-slate-800 text-white font-bold rounded flex items-center justify-center gap-1.5"><Send size={14} /> Speak Now in Voice</button>
              </form>
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button onClick={() => voiceControl('join')} className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded">Join Default</button>
                <button onClick={() => voiceControl('pause')} className="px-3 py-1.5 bg-amber-600 text-white font-bold rounded flex items-center gap-1"><Pause size={12} /> Pause</button>
                <button onClick={() => voiceControl('resume')} className="px-3 py-1.5 bg-sky-600 text-white font-bold rounded flex items-center gap-1"><Play size={12} /> Resume</button>
                <button onClick={() => voiceControl('stop')} className="px-3 py-1.5 bg-rose-600 text-white font-bold rounded flex items-center gap-1"><Square size={12} /> Stop & Clear</button>
                <button onClick={() => voiceControl('leave')} className="px-3 py-1.5 bg-slate-700 text-white font-bold rounded">Leave Voice</button>
              </div>
            </div>

            {/* Voice Automation Settings (Executive) */}
            {voiceCfg && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-2"><Settings size={16} /> Voice Automation Settings</h3>
                <label className="flex items-center gap-2 font-bold">
                  <input type="checkbox" checked={Boolean(voiceCfg.enabled)} onChange={e => setVoiceCfg({ ...voiceCfg, enabled: e.target.checked })} />
                  Enable Automated Scheduled Voice Announcements
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-500 mb-1">Default Guild ID</label>
                    <input value={voiceCfg.defaultGuildId || ''} onChange={e => setVoiceCfg({ ...voiceCfg, defaultGuildId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-500 mb-1">Default Voice Channel ID</label>
                    <input value={voiceCfg.defaultVoiceChannelId || ''} onChange={e => setVoiceCfg({ ...voiceCfg, defaultVoiceChannelId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
                  </div>
                </div>
                {auth.permissions?.isExecutive && (
                  <button onClick={saveVoiceConfig} className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded">Save Voice Configuration</button>
                )}

                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                  <p className="font-bold uppercase text-slate-500">Schedule Voice Briefing</p>
                  <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/voice/announcements', schedForm); setSchedForm({ title: '', message: '', category: 'department', priority: 'normal', voiceChannelId: '', scheduledFor: '' }); loadAll(); }} className="space-y-2">
                    <input required placeholder="Briefing Title" value={schedForm.title} onChange={e => setSchedForm({ ...schedForm, title: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <input required placeholder="Spoken Message" value={schedForm.message} onChange={e => setSchedForm({ ...schedForm, message: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <div className="grid grid-cols-2 gap-2">
                      <input type="datetime-local" value={schedForm.scheduledFor} onChange={e => setSchedForm({ ...schedForm, scheduledFor: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                      <button type="submit" className="bg-[#0f2744] text-white font-bold rounded">Schedule Voice</button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
            <h3 className="font-bold text-sm">Recent Voice Playback History</h3>
            {(voiceData?.logs || []).length === 0 ? <p className="text-slate-400">No voice logs recorded yet.</p> : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {voiceData.logs.map((l: any) => (
                  <div key={l.log_id} className="flex flex-wrap justify-between items-center p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <span><strong>{l.channel_name || l.channel_id}</strong> ({l.provider}): "{l.text_spoken}"</span>
                    <div className="flex items-center gap-2"><StatusBadge status={l.status} /><span className="text-slate-400">{formatDateTime(l.created_at)}</span></div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== AUTOMATIONS ==================== */}
      {subTab === 'automations' && botStatus && (
        <div className="space-y-4 text-xs">
          <div className="grid md:grid-cols-2 gap-4">
            {botStatus.automations.map((job: any) => (
              <div key={job.job_key} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm">{job.name}</span>
                  <StatusBadge status={job.enabled ? 'Active' : 'Inactive'} />
                </div>
                <p className="text-slate-500">{job.description}</p>
                <p className="text-slate-400">Last Run: {formatDateTime(job.last_run_at)} • Status: <strong>{job.last_status}</strong></p>
                <div className="flex gap-2 pt-1">
                  <button onClick={async () => { await api.post(`/api/bot/automations/${job.job_key}/run`); loadAll(); }} className="px-3 py-1 bg-[#0f2744] text-white font-bold rounded flex items-center gap-1"><Play size={12} /> Run Now</button>
                  {auth.permissions?.isExecutive && (
                    <button onClick={async () => { await api.post(`/api/bot/automations/${job.job_key}/toggle`); loadAll(); }} className="px-3 py-1 bg-slate-200 dark:bg-slate-800 font-bold rounded">
                      {job.enabled ? 'Disable' : 'Enable'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
            <h3 className="font-bold text-sm">Recent Automation Runs</h3>
            {botStatus.recentRuns.map((r: any) => (
              <div key={r.run_id} className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-1.5">
                <span><strong className="font-mono">{r.job_key}</strong> — {r.summary}</span>
                <StatusBadge status={r.status} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== SYNC QUEUE ==================== */}
      {subTab === 'sync' && botStatus && (
        <div className="space-y-3 text-xs">
          <div className="flex justify-end">
            <button onClick={async () => { await api.post('/api/bot/automations/sync_retry_queue/run'); loadAll(); }} className="px-4 py-2 bg-[#0f2744] text-white font-bold rounded flex items-center gap-1.5">
              <RefreshCw size={13} /> Process Due Sync Retries
            </button>
          </div>
          {botStatus.syncTasks.map((t: any) => (
            <div key={t.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 flex justify-between items-center">
              <div><span className="font-mono font-bold mr-2">{t.task_id || t.id}</span><strong>{t.task_type}</strong> {t.last_error && <span className="text-rose-600 ml-2">({t.last_error})</span>}</div>
              <StatusBadge status={t.status} />
            </div>
          ))}
        </div>
      )}

      {/* ==================== COMMAND REGISTRY ==================== */}
      {subTab === 'commands' && botStatus && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden text-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase">
                <tr><th className="p-3">Command</th><th className="p-3">Category</th><th className="p-3">Invocation</th><th className="p-3">Status</th><th className="p-3">Action</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {botStatus.commands.map((c: any) => (
                  <tr key={c.command_name}>
                    <td className="p-3 font-mono font-bold">{c.command_name}</td>
                    <td className="p-3 capitalize">{c.category}</td>
                    <td className="p-3 font-mono">{c.invocation_types}</td>
                    <td className="p-3"><StatusBadge status={c.enabled ? 'Active' : 'Disabled'} /></td>
                    <td className="p-3">
                      {auth.permissions?.isExecutive && (
                        <button onClick={async () => { await api.patch(`/api/bot/commands/${c.command_name}`, { enabled: !c.enabled }); loadAll(); }} className="px-2.5 py-1 bg-slate-900 text-white rounded font-bold">
                          {c.enabled ? 'Disable' : 'Enable'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== BOT LOGS ==================== */}
      {subTab === 'logs' && botStatus && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2 text-xs max-h-[520px] overflow-y-auto">
          {botStatus.logs.length === 0 ? <p className="text-slate-400">No bot logs recorded yet.</p> : botStatus.logs.map((l: any) => (
            <div key={l.log_id} className="flex justify-between items-center p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span><strong className="uppercase mr-2">[{l.category}]</strong>{l.message}</span>
              <span className="text-slate-400 shrink-0 ml-2">{formatDateTime(l.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
