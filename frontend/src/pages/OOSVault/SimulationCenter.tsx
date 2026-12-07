import { useEffect, useState } from 'react';
import { Shield, FileText, Clock, List, CheckCircle2, ShieldCheck, ShieldAlert, Users, Eye, FolderOpen, Gavel, ArrowRight, X } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, StatCard } from '../../components/UI';

type SimulationScenario = {
  id: number;
  scenario_id: string;
  title: string;
  category: string;
  description: string;
  difficulty: string;
  is_enabled: number;
  subject_info: any;
  initial_complaint: string;
  witness_statements: Array<{
    id: string;
    name: string;
    role: string;
    statement: string;
    reliability: string;
  }>;
  available_evidence: Array<{
    id: string;
    type: string;
    description: string;
    relevance: string;
    fictional: boolean;
  }>;
  investigation_objectives: string[];
  procedural_considerations: string[];
};

type SimulationAttempt = {
  attempt_id: string;
  scenario_id: number;
  category: string;
  difficulty: string;
  completion_date: string;
  overall_score: number;
  category_scores: {
    evidence_handling: number;
    investigative_procedure: number;
    critical_thinking: number;
    report_quality: number;
    decision_making: number;
  };
  feedback: string;
  improvement_recommendations: string[];
  attempt_number: number;
  evaluation_type: string;
  scenario_code: string;
  scenario_title: string;
};

type SimStats = {
  totalAttempts: number;
  averageScore: number;
  bestScore: number;
  latestScore: number;
};

type ViewType = 'landing' | 'investigation' | 'results';

const SIMULATION_WARNING =
  'SIMULATION MODE — FICTIONAL TRAINING ENVIRONMENT. All names, events, and records are fictional. ' +
  'No real OOS cases, evidence, or disciplinary actions are created.';

/**
 * Safely parse a JSON field that should be an array.
 * Handles double-encoded JSON, null, undefined, empty strings, and malformed values.
 * Always returns an array. Never throws.
 */
function safeParseArray(value: unknown, defaultValue: unknown[] = []): unknown[] {
  if (value === null || value === undefined || value === '') {
    return defaultValue;
  }
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value !== 'string') {
    return defaultValue;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return defaultValue;
  }
  if (typeof parsed === 'string' && parsed.trim().length > 0) {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return defaultValue;
    }
  }
  return Array.isArray(parsed) ? parsed : defaultValue;
}

/**
 * Safely parse a JSON field that should be an object.
 * Handles double-encoded JSON, null, undefined, empty strings, and malformed values.
 * Always returns an object. Never throws.
 */
function safeParseObject(value: unknown, defaultValue: Record<string, unknown> = {}): Record<string, unknown> {
  if (value === null || value === undefined || value === '') {
    return defaultValue;
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== 'string') {
    return defaultValue;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return defaultValue;
  }
  if (typeof parsed === 'string' && parsed.trim().length > 0) {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return defaultValue;
    }
  }
  return typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : defaultValue;
}

/**
 * Normalize a simulation scenario so all JSON fields have consistent types
 * regardless of single/double encoding in the API response.
 */
function normalizeScenario(scenario: unknown): SimulationScenario | null {
  if (!scenario || typeof scenario !== 'object') {
    return null;
  }
  const s = scenario as Record<string, unknown>;
  return {
    id: typeof s.id === 'number' ? s.id : 0,
    scenario_id: typeof s.scenario_id === 'string' ? s.scenario_id : '',
    title: typeof s.title === 'string' ? s.title : '',
    category: typeof s.category === 'string' ? s.category : '',
    description: typeof s.description === 'string' ? s.description : '',
    difficulty: typeof s.difficulty === 'string' ? s.difficulty : '',
    is_enabled: typeof s.is_enabled === 'number' ? s.is_enabled : 0,
    subject_info: safeParseObject(s.subject_info),
    initial_complaint: typeof s.initial_complaint === 'string' ? s.initial_complaint : '',
    witness_statements: safeParseArray(s.witness_statements),
    available_evidence: safeParseArray(s.available_evidence),
    investigation_objectives: safeParseArray(s.investigation_objectives),
    procedural_considerations: safeParseArray(s.procedural_considerations),
    correct_findings: safeParseArray(s.correct_findings),
    evaluation_criteria: safeParseObject(s.evaluation_criteria)
  } as SimulationScenario;
}

export function OOSSimulationCenter({ refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [view, setView] = useState<ViewType>('landing');
  const [scenarios, setScenarios] = useState<SimulationScenario[]>([]);
  const [selectedScenario, setSelectedScenario] = useState<SimulationScenario | null>(null);
  [selectedScenario, setSelectedScenario];

  // Investigation state
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [investigationStage, setInvestigationStage] = useState<'landing' | 'investigation' | 'completed'>('landing');
  const [evidenceReviewed, setEvidenceReviewed] = useState<string[]>([]);
  const [witnessesInterviewed, setWitnessesInterviewed] = useState<string[]>([]);
  const [investigativeNotes, setInvestigativeNotes] = useState<Array<{ id: string; text: string; timestamp: string }>>([]);
  const [reportFindings, setReportFindings] = useState('');
  const [reportRecommendation, setReportRecommendation] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Results state
  [sessionId, attemptId, investigationStage, evidenceReviewed, witnessesInterviewed, investigativeNotes, reportFindings, reportRecommendation, submitting];

  // Attempts/results
  const [attempts, setAttempts] = useState<SimulationAttempt[]>([]);
  const [stats, setStats] = useState<SimStats>({ totalAttempts: 0, averageScore: 0, bestScore: 0, latestScore: 0 });

  // Loading/error
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Scenario filters
  const [filterCategory, setFilterCategory] = useState('');
  const [filterDifficulty, setFilterDifficulty] = useState('');

  async function loadScenarios() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/simulation/scenarios');
      const raw = res.data.scenarios || [];
      setScenarios(raw.map(normalizeScenario).filter(Boolean) as SimulationScenario[]);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load simulation scenarios.');
    } finally {
      setLoading(false);
    }
  }

  async function loadAttempts() {
    try {
      const res = await api.get('/api/simulation/attempts');
      setAttempts(res.data.attempts || []);
      setStats(res.data.statistics || { totalAttempts: 0, averageScore: 0, bestScore: 0, latestScore: 0 });
    } catch {}
  }

  useEffect(() => {
    loadScenarios();
    loadAttempts();
  }, [refreshSignal]);

  const filteredScenarios = scenarios.filter(s => {
    const matchesCat = filterCategory ? s.category === filterCategory : true;
    const matchesDiff = filterDifficulty ? s.difficulty === filterDifficulty : true;
    return matchesCat && matchesDiff;
  });

  const categories = Array.from(new Set(scenarios.map(s => s.category))).sort();
  const difficulties = Array.from(new Set(scenarios.map(s => s.difficulty))).sort();

  function startSimulation(scenario: SimulationScenario) {
    setError(null);
    setSelectedScenario(scenario);
    setView('investigation');
    setInvestigationStage('investigation');
    setEvidenceReviewed([]);
    setWitnessesInterviewed([]);
    setInvestigativeNotes([]);
    setReportFindings('');
    setReportRecommendation('');

    api.post('/api/simulation/start', { scenarioId: scenario.scenario_id })
      .then(res => {
        setSessionId(res.data.sessionId);
        setAttemptId(res.data.attemptId);
        if (res.data.scenario) {
          setSelectedScenario(normalizeScenario({ ...scenario, ...res.data.scenario }) || scenario);
        }
      })
      .catch(err => {
        setError(err.response?.data?.error || 'Failed to start simulation.');
        setView('landing');
      });
  }

  async function recordAction(actionType: string, targetId: string, targetType: string, note?: string) {
    if (!sessionId) return;
    try {
      const res = await api.post(`/api/simulation/session/${sessionId}/action`, {
        actionType, targetId, targetType, note
      });
      setEvidenceReviewed(res.data.evidence_reviewed || []);
      setWitnessesInterviewed(res.data.witnesses_interviewed || []);
      setInvestigativeNotes(res.data.notes || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to record action.');
    }
  }

  async function addNote(text: string) {
    if (!sessionId) return;
    await recordAction('add_note', '', '', text);
  }

  async function submitSimulation() {
    if (!sessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post('/api/simulation/submit', {
        sessionId,
        findings: reportFindings,
        recommendation: reportRecommendation
      });
      setInvestigationStage('completed');
      setView('results');
      onMsg({ type: 'success', text: `Simulation completed. Score: ${res.data.overallScore}/100` });
      await loadAttempts();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to submit simulation.');
    } finally {
      setSubmitting(false);
    }
  }

  function resetToLanding() {
    setView('landing');
    setSelectedScenario(null);
    setSessionId(null);
    setAttemptId(null);
    setInvestigationStage('landing');
    setEvidenceReviewed([]);
    setWitnessesInterviewed([]);
    setInvestigativeNotes([]);
    setReportFindings('');
    setReportRecommendation('');
  }

  if (loading) return <LoadingBlock label="Loading Simulation Center…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  // ========================================================================
  // LANDING PAGE
  // ========================================================================
  if (view === 'landing') {
    return (
      <div className="space-y-6">
        <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
          <div className="flex items-start gap-3 mb-4">
            <Shield size={24} className="text-purple-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-purple-400 font-bold uppercase tracking-wider mb-1">Simulation Mode</p>
              <p className="text-xs text-slate-500">{SIMULATION_WARNING}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2"><FileText size={20} className="text-purple-400" /> OOS Simulation Center</h2>
              <p className="text-xs text-slate-500 mt-1">Interactive investigation training for active OOS investigators. All scenarios are fictional training exercises.</p>
            </div>
          </div>
        </div>

        {/* Statistics */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <StatCard label="Simulations Completed" value={stats.totalAttempts} icon={CheckCircle2} accent="slate" />
          <StatCard label="Average Score" value={stats.averageScore} icon={ShieldCheck} accent="emerald" />
          <StatCard label="Best Score" value={stats.bestScore} icon={ShieldAlert} accent="blue" />
          <StatCard label="Latest Score" value={stats.latestScore} icon={Clock} accent="rose" />
        </div>

        {/* Scenario Selection */}
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2"><FolderOpen size={14} className="text-purple-400" /> Select a Scenario</h3>
            <div className="flex gap-1">
              <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} className="p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
                <option value="">All Categories</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={filterDifficulty} onChange={(e) => setFilterDifficulty(e.target.value)} className="p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
                <option value="">All Difficulties</option>
                {difficulties.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>

          {filteredScenarios.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs">
              <p>No scenarios available.</p>
              <p className="text-[10px] text-slate-600 mt-1">Contact an OOS Lead Agent to enable training scenarios.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredScenarios.map((s) => {
                const diffColor: Record<string, string> = {
                  Beginner: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5',
                  Intermediate: 'text-blue-400 border-blue-500/20 bg-blue-500/5',
                  Advanced: 'text-rose-400 border-rose-500/20 bg-rose-500/5'
                };
                const dc = diffColor[s.difficulty] || 'text-slate-400 border-slate-500/20';
                return (
                  <div key={s.scenario_id} className="p-4 rounded-lg border border-purple-500/10 bg-[#050508]/30 hover:bg-purple-500/5 transition-all cursor-pointer group" onClick={() => startSimulation(s)}>
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <h4 className="font-bold text-sm text-white">{s.title}</h4>
                        <div className="flex items-center gap-2 text-[10px] mt-1">
                          <span className={`px-2 py-0.5 rounded border text-xs font-bold ${dc}`}>{s.difficulty}</span>
                          <span className="text-slate-500">• {s.category}</span>
                        </div>
                      </div>
                      <Eye size={14} className="text-purple-500/30 group-hover:text-purple-400" />
                    </div>
                    <p className="text-[10px] text-slate-400 mb-3 line-clamp-2">{s.description}</p>
                    <div className="flex items-center gap-3 text-xs text-slate-500">
                      <span>{(s.investigation_objectives || []).length} objectives</span>
                      <span>{(s.available_evidence || []).length} evidence items</span>
                      <span>{(s.witness_statements || []).length} witnesses</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Previous Attempts */}
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2"><Clock size={14} className="text-purple-400" /> Previous Attempts</h3>
          </div>
          {attempts.length === 0 ? (
            <div className="text-center py-6 text-slate-500 text-xs">
              <p>No simulation attempts yet.</p>
              <p className="text-[10px] text-slate-600 mt-1">Complete a simulation to track your progress.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {attempts.slice(0, 5).map((a) => (
                <div key={a.attempt_id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/20">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-xs text-purple-300">{a.scenario_code}</span>
                    <span className={`text-[10px] font-bold ${a.overall_score >= 80 ? 'text-emerald-400' : a.overall_score >= 60 ? 'text-blue-400' : 'text-rose-400'}`}>
                      {a.overall_score}/100
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[10px] text-slate-500 mb-1">
                    <span>{a.category}</span>
                    <span>•</span>
                    <span>{a.difficulty}</span>
                    <span>•</span>
                    <span>{formatDateTime(a.completion_date)}</span>
                  </div>
                  <p className="text-[10px] text-slate-400 line-clamp-1">{a.feedback || ''}</p>
                </div>
              ))}
              {attempts.length > 5 && (
                <button onClick={() => setView('landing')} className="text-[10px] text-purple-400 font-bold hover:text-purple-300">
                  View all attempts →
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ========================================================================
  // INVESTIGATION WORKSPACE
  // ========================================================================
  if (view === 'investigation' && selectedScenario) {
    const s = selectedScenario;
    return (
      <div className="space-y-6">
        <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-4">
          <div className="flex items-start gap-3">
            <Shield size={20} className="text-purple-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-purple-400 font-bold uppercase tracking-wider mb-1">Simulation Mode</p>
              <p className="text-xs text-slate-500">{SIMULATION_WARNING}</p>
            </div>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Left: Case Information */}
          <div className="lg:w-1/3 space-y-4">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-3 flex items-center gap-2"><Eye size={14} className="text-purple-400" /> Case Overview</h4>
              <h3 className="font-bold text-sm text-white mb-2">{s.title}</h3>
              <div className="flex items-center gap-2 text-[10px] mb-3">
                <span className={`px-2 py-0.5 rounded border text-xs font-bold ${diffColor(s.difficulty)}`}>{s.difficulty}</span>
                <span className="text-slate-500">• {s.category}</span>
              </div>
              <p className="text-xs text-slate-400 mb-3"><strong className="text-white">Subject:</strong> {(s.subject_info && s.subject_info.name) || 'Unknown'}</p>
              <p className="text-xs text-slate-400 mb-3"><strong className="text-white">Employee ID:</strong> {(s.subject_info && s.subject_info.employee_id) || 'N/A'}</p>
              <p className="text-xs text-slate-400 mb-3"><strong className="text-white">Rank:</strong> {(s.subject_info && s.subject_info.rank) || 'N/A'}</p>
              <div className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/50">
                <p className="text-[10px] text-purple-500 font-bold mb-1">Initial Complaint</p>
                <p className="text-xs text-slate-300">{s.initial_complaint || 'No complaint details available.'}</p>
              </div>
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-3 flex items-center gap-2"><List size={14} className="text-purple-400" /> Investigation Objectives</h4>
              <ul className="space-y-2 text-xs text-slate-400">
                {(s.investigation_objectives || []).map((obj, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-purple-400 font-bold">{i + 1}.</span>
                    {obj}
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-3 flex items-center gap-2"><ShieldAlert size={14} className="text-purple-400" /> Procedural Considerations</h4>
              <ul className="space-y-2 text-xs text-slate-400">
                {(s.procedural_considerations || []).map((pc, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-purple-400 font-bold">{i + 1}.</span>
                    {pc}
                  </li>
                ))}
              </ul>
            </div>

            <button
              onClick={resetToLanding}
              className="w-full px-4 py-2 text-xs font-bold text-rose-500 hover:bg-rose-500/5 rounded border border-rose-500/20 transition-all"
            >
              <X size={12} className="mr-1" /> Exit Simulation
            </button>
          </div>

          {/* Right: Investigation Actions */}
          <div className="lg:w-2/3 space-y-4">
            {/* Evidence Review */}
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h4 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2"><FolderOpen size={14} className="text-purple-400" /> Evidence</h4>
                  <span className="text-[10px] text-slate-500 ml-2">{evidenceReviewed.length}/{(s.available_evidence || []).length} reviewed</span>
                </div>
              </div>
              <div className="space-y-2">
                {(s.available_evidence || []).map((ev) => {
                  const reviewed = evidenceReviewed.includes(ev.id);
                  return (
                    <div key={ev.id} className={`p-3 rounded-lg border transition-colors ${reviewed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-purple-500/10 bg-[#050508]/30 hover:border-purple-500/30'}`}>
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <div>
                          <h5 className="font-bold text-xs text-white">{ev.type}</h5>
                          <p className="text-[10px] text-slate-400">{ev.description}</p>
                        </div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${ev.relevance === 'High' ? 'text-rose-400 border-rose-500/20 bg-rose-500/5' : 'text-blue-400 border-blue-500/20 bg-blue-500/5'}`}>
                          {ev.relevance}
                        </span>
                      </div>
                      {!reviewed ? (
                        <button
                          onClick={() => recordAction('review_evidence', ev.id, 'evidence')}
                          className="w-full py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-colors"
                        >
                          Review Evidence
                        </button>
                      ) : (
                        <span className="text-[10px] text-emerald-400 font-bold flex items-center gap-1">
                          <CheckCircle2 size={10} /> Reviewed
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Witness Interviews */}
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h4 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2"><Users size={14} className="text-purple-400" /> Witness Interviews</h4>
                  <span className="text-[10px] text-slate-500 ml-2">{witnessesInterviewed.length}/{(s.witness_statements || []).length} interviewed</span>
                </div>
              </div>
              <div className="space-y-2">
                {(s.witness_statements || []).map((ws) => {
                  const interviewed = witnessesInterviewed.includes(ws.id);
                  return (
                    <div key={ws.id} className={`p-3 rounded-lg border transition-colors ${interviewed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-purple-500/10 bg-[#050508]/30 hover:border-purple-500/30'}`}>
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <div>
                          <h5 className="font-bold text-xs text-white">{ws.name}</h5>
                          <p className="text-[10px] text-slate-400">{ws.role}</p>
                        </div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${ws.reliability === 'High' ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' : ws.reliability === 'Medium' ? 'text-blue-400 border-blue-500/20 bg-blue-500/5' : 'text-slate-400 border-slate-500/20 bg-slate-500/5'}`}>
                          {ws.reliability}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 italic mb-2">"{ws.statement}"</p>
                      {!interviewed ? (
                        <button
                          onClick={() => recordAction('interview_witness', ws.id, 'witness')}
                          className="w-full py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-colors"
                        >
                          Interview Witness
                        </button>
                      ) : (
                        <span className="text-[10px] text-emerald-400 font-bold flex items-center gap-1">
                          <CheckCircle2 size={10} /> Interviewed
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Investigative Notes */}
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h4 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2"><FileText size={14} className="text-purple-400" /> Investigative Notes</h4>
              </div>
              <textarea
                value={reportFindings}
                onChange={(e) => setReportFindings(e.target.value)}
                rows={6}
                className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50 mb-3"
                placeholder="Document your investigative findings, evidence analysis, witness credibility assessments, and conclusions..."
              />
              <div className="flex gap-2">
                <button
                  onClick={() => addNote(reportFindings)}
                  disabled={!reportFindings.trim()}
                  className="flex-1 py-2 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 disabled:opacity-50 transition-colors"
                >
                  Save Note
                </button>
                <button
                  onClick={() => setReportRecommendation(rec => rec + '\n\n[Auto-documented: ' + new Date().toLocaleTimeString() + ']')}
                  className="px-3 py-2 text-xs font-bold text-slate-500 hover:text-purple-400 rounded border border-purple-500/20 hover:bg-purple-500/5 transition-colors"
                >
                  Timestamp
                </button>
              </div>
              <div className="mt-3 p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <p className="text-[10px] text-slate-500 mb-1">Saved Notes ({investigativeNotes.length})</p>
                {investigativeNotes.length === 0 ? (
                  <p className="text-[10px] text-slate-600 italic">No notes recorded yet.</p>
                ) : (
                  <div className="space-y-1">
                    {investigativeNotes.slice(-5).map((n) => (
                      <div key={n.id} className="text-[10px] text-slate-400 border-b border-slate-800/30 pb-1">
                        {n.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Report Submission */}
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-3 flex items-center gap-2"><Gavel size={14} className="text-purple-400" /> Investigation Report</h4>
              <p className="text-[10px] text-slate-500 mb-3">Submit your final findings and recommendation.</p>
              <textarea
                value={reportRecommendation}
                onChange={(e) => setReportRecommendation(e.target.value)}
                rows={4}
                className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50 mb-3"
                placeholder="Recommended outcome and rationale (e.g., no violation, counseling, written warning, etc.)..."
              />
              <div className="text-[10px] text-slate-500 mb-4">
                Evidence reviewed: {evidenceReviewed.length} • Witnesses interviewed: {witnessesInterviewed.length} • Notes: {investigativeNotes.length}
              </div>
              <button
                onClick={submitSimulation}
                disabled={submitting || !reportFindings.trim() || !reportRecommendation.trim()}
                className={`w-full py-3 text-sm font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.3)] disabled:opacity-50 transition-all ${!submitting && reportFindings.trim() && reportRecommendation.trim()
                  ? 'bg-purple-600 hover:bg-purple-500 text-white'
                  : 'bg-slate-800/30 text-slate-500 border border-slate-700/50'}`}
              >
                {submitting ? 'Submitting…' : 'Submit Investigation Report'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========================================================================
  // RESULTS
  // ========================================================================
  if (view === 'results') {
    return (
      <div className="space-y-6">
        <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
          <div className="flex items-start gap-3 mb-4">
            <Shield size={24} className="text-purple-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-purple-400 font-bold uppercase tracking-wider mb-1">Simulation Mode</p>
              <p className="text-xs text-slate-500">{SIMULATION_WARNING}</p>
            </div>
          </div>
          <h2 className="text-xl font-black text-white uppercase tracking-tighter mb-4">Evaluation Results</h2>
        </div>

        {/* Score Card */}
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-6 text-center">
          <div className="flex items-center justify-center gap-4 mb-6">
            <div className="text-6xl font-black text-white">
              {attempts.length > 0 ? attempts[attempts.length - 1].overall_score : 0}
            </div>
            <div className="text-right">
              <div className="text-xs font-bold text-purple-400 uppercase tracking-wider">/ 100</div>
              <div className="text-[10px] text-slate-500 mt-1">Overall Score</div>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
            {[
              { label: 'Evidence Handling', key: 'evidence_handling', color: 'text-blue-400' },
              { label: 'Investigative Procedure', key: 'investigative_procedure', color: 'text-emerald-400' },
              { label: 'Critical Thinking', key: 'critical_thinking', color: 'text-rose-400' },
              { label: 'Report Quality', key: 'report_quality', color: 'text-purple-400' },
              { label: 'Decision Making', key: 'decision_making', color: 'text-orange-400' }
            ].map((cat) => {
              const score = attempts.length > 0 ? (attempts[attempts.length - 1].category_scores as Record<string, number>)[cat.key] : 0;
              return (
                <div key={cat.key} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                  <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">{cat.label}</div>
                  <div className={`text-2xl font-bold ${score >= 16 ? 'text-emerald-400' : score >= 10 ? 'text-blue-400' : 'text-rose-400'}`}>{score}/20</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Evaluation Details */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-3 flex items-center gap-2"><ShieldCheck size={14} className="text-emerald-400" /> Strengths</h4>
              <ul className="space-y-2 text-xs text-slate-300">
                {attempts.length > 0 ? attempts[attempts.length - 1].feedback : ''}
              </ul>
            </div>
          </div>
        </div>

        <button
          onClick={resetToLanding}
          className="w-full px-4 py-3 text-sm font-bold bg-purple-600 hover:bg-purple-500 text-white rounded shadow-[0_0_15px_rgba(128,0,128,0.3)] transition-all"
        >
          <ArrowRight size={14} className="mr-1" /> Run Another Simulation
        </button>
      </div>
    );
  }

  return null;
}

function diffColor(difficulty: string): string {
  const colors: Record<string, string> = {
    Beginner: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5',
    Intermediate: 'text-blue-400 border-blue-500/20 bg-blue-500/5',
    Advanced: 'text-rose-400 border-rose-500/20 bg-rose-500/5'
  };
  return colors[difficulty] || 'text-slate-400 border-slate-500/20 bg-slate-500/5';
}
