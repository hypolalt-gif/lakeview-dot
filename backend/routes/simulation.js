const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, requireOOSLeadOrExecutive } = require('../middleware/auth');

const router = express.Router();

// ============================================================================
// JSON field normalization helper (handles double-encoded SQLite data)
// ============================================================================

/**
 * Safely parse a JSON field that should be an array.
 * Handles double-encoded JSON (e.g. '"[\"a\",\"b\"]"'), single-encoded JSON
 * ('["a","b"]'), null, undefined, empty strings, and malformed values.
 * Always returns an array.
 */
function safeParseArray(value, defaultValue = []) {
  if (value === null || value === undefined || value === '') {
    return defaultValue;
  }
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value !== 'string') {
    return defaultValue;
  }
  let parsed;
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
 * Always returns an object.
 */
function safeParseObject(value, defaultValue = {}) {
  if (value === null || value === undefined || value === '') {
    return defaultValue;
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value;
  }
  if (typeof value !== 'string') {
    return defaultValue;
  }
  let parsed;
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
  return typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : defaultValue;
}

/**
 * Normalize a simulation scenario record from the database so all JSON fields
 * have consistent types regardless of single/double encoding in storage.
 */
function normalizeScenario(scenario) {
  if (!scenario) return null;
  return {
    ...scenario,
    subject_info: safeParseObject(scenario.subject_info, {}),
    witness_statements: safeParseArray(scenario.witness_statements, []),
    available_evidence: safeParseArray(scenario.available_evidence, []),
    investigation_objectives: safeParseArray(scenario.investigation_objectives, []),
    procedural_considerations: safeParseArray(scenario.procedural_considerations, []),
    correct_findings: safeParseArray(scenario.correct_findings, []),
    evaluation_criteria: safeParseObject(scenario.evaluation_criteria, {})
  };
}

// All simulation routes require active OOS investigator or Executive access
router.use(verifyBotOrToken, requireOOS, requireActiveOOSInvestigator);

// ============================================================================
// OOS Simulation Center (Phase 2B-4B)
// Completely isolated from real OOS cases, evidence, reports, disciplinary actions.
// All scenarios are fictional. No real records are created or modified.
// ============================================================================

// List available simulation scenarios
router.get('/scenarios', (req, res) => {
  try {
    const { category, difficulty, enabled = '1' } = req.query;
    let sql = `
      SELECT s.id, s.scenario_id, s.title, s.category, s.description, s.difficulty,
             s.subject_info, s.initial_complaint, s.witness_statements, s.available_evidence,
             s.investigation_objectives, s.procedural_considerations, s.correct_findings,
             s.evaluation_criteria, s.is_enabled, s.created_at
      FROM simulation_scenarios s
      WHERE 1=1
    `;
    const params = [];
    if (enabled === '1') {
      sql += ` AND s.is_enabled = 1`;
    }
    if (category) {
      sql += ` AND s.category = ?`;
      params.push(category);
    }
    if (difficulty) {
      sql += ` AND s.difficulty = ?`;
      params.push(difficulty);
    }
    sql += ` ORDER BY s.category ASC, s.difficulty ASC, s.title ASC`;
    const scenarios = db.prepare(sql).all(...params).map(normalizeScenario);
    // Never send correct_findings to the investigator before completion
    const sanitized = scenarios.map(s => {
      const { correct_findings, ...rest } = s;
      return rest;
    });
    res.json({ scenarios: sanitized, count: sanitized.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get scenario details (full scenario including witness statements, evidence, etc.)
router.get('/scenarios/:scenarioId', (req, res) => {
  try {
    const scenario = db.prepare(`
      SELECT s.*, e.display_name as created_by_name
      FROM simulation_scenarios s
      LEFT JOIN employees e ON s.created_by = e.id
      WHERE s.scenario_id = ? OR s.id = ?
    `).get(req.params.scenarioId, req.params.scenarioId);

    if (!scenario) return res.status(404).json({ error: 'Simulation scenario not found' });
    if (!scenario.is_enabled) return res.status(404).json({ error: 'Simulation scenario is not available' });

    const normalized = normalizeScenario(scenario);
    // Never send correct_findings to the investigator before completion
    const { correct_findings, ...sanitized } = normalized;

    res.json({ scenario: sanitized });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start a new simulation attempt
router.post('/start', (req, res) => {
  try {
    const { scenarioId } = req.body;
    const investigator = req.employee;
    if (!investigator) return res.status(403).json({ error: 'Employee profile required' });

    const scenario = db.prepare('SELECT * FROM simulation_scenarios WHERE scenario_id = ? OR id = ?')
      .get(scenarioId, scenarioId);
    if (!scenario) return res.status(404).json({ error: 'Scenario not found' });
    if (!scenario.is_enabled) return res.status(403).json({ error: 'Scenario is not available' });

    // Determine attempt number
    const priorAttempts = db.prepare(`
      SELECT count(*) as c FROM simulation_attempts WHERE scenario_id = ? AND investigator_id = ?
    `).get(scenario.id, investigator.id).c;
    const attemptNumber = priorAttempts + 1;

    const attemptId = generateId('SIM-A');
    const sessionId = generateId('SIM-S');

    db.prepare(`
      INSERT INTO simulation_attempts
        (attempt_id, scenario_id, investigator_id, category, difficulty, attempt_number, evaluation_type)
      VALUES (?, ?, ?, ?, ?, ?, 'rule-based')
    `).run(attemptId, scenario.id, investigator.id, scenario.category, scenario.difficulty, attemptNumber);

    db.prepare(`
      INSERT INTO simulation_sessions
        (session_id, attempt_id, investigator_id, scenario_id, stage, notes, evidence_reviewed,
         witnesses_interviewed, submitted, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'investigation', '[]', '[]', '[]', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run(sessionId, attemptId, investigator.id, scenario.id);

    logAudit({
      actionType: 'SIMULATION_STARTED',
      actorId: investigator.id,
      actorName: investigator.display_name,
      targetEmployeeId: investigator.id,
      newValue: { attemptId, scenarioId: scenario.scenario_id, category: scenario.category, difficulty: scenario.difficulty },
      reason: 'Simulation Center training exercise started',
      source: 'website',
      relatedRecordId: attemptId
    });

    const normalizedScenario = normalizeScenario(scenario);
    const { correct_findings, ...scenarioResponse } = normalizedScenario;

    res.json({
      success: true,
      attemptId,
      sessionId,
      scenario: {
        ...scenarioResponse,
        initial_complaint: scenario.initial_complaint
      },
      attemptNumber
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get current session state
router.get('/session/:sessionId', (req, res) => {
  try {
    const investigator = req.employee;
    const session = db.prepare(`
      SELECT ss.*, s.scenario_id as scenario_code, s.title as scenario_title, s.category, s.difficulty
      FROM simulation_sessions ss
      JOIN simulation_scenarios s ON ss.scenario_id = s.id
      WHERE ss.session_id = ? AND ss.investigator_id = ?
    `).get(req.params.sessionId, investigator.id);

    if (!session) return res.status(404).json({ error: 'Simulation session not found' });

    const parsed = {
      ...session,
      notes: JSON.parse(session.notes || '[]'),
      evidence_reviewed: JSON.parse(session.evidence_reviewed || '[]'),
      witnesses_interviewed: JSON.parse(session.witnesses_interviewed || '[]')
    };

    res.json({ session: parsed });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Record an investigation action (review evidence, interview witness, add note)
router.post('/session/:sessionId/action', (req, res) => {
  try {
    const investigator = req.employee;
    const { actionType, targetId, targetType, note } = req.body;

    const session = db.prepare(`
      SELECT * FROM simulation_sessions WHERE session_id = ? AND investigator_id = ?
    `).get(req.params.sessionId, investigator.id);
    if (!session) return res.status(404).json({ error: 'Simulation session not found' });
    if (session.submitted === 1) return res.status(403).json({ error: 'Simulation already submitted' });

    const notes = JSON.parse(session.notes || '[]');
    const evidenceReviewed = JSON.parse(session.evidence_reviewed || '[]');
    const witnessesInterviewed = JSON.parse(session.witnesses_interviewed || '[]');
    const timestamp = new Date().toISOString();

    if (actionType === 'add_note') {
      notes.push({
        id: generateId('SIM-N'),
        text: sanitizeString(note || '', 2000),
        timestamp
      });
    } else if (actionType === 'review_evidence') {
      if (!evidenceReviewed.includes(targetId)) {
        evidenceReviewed.push(targetId);
      }
      notes.push({
        id: generateId('SIM-N'),
        text: `Reviewed evidence: ${targetType || 'evidence'} ${targetId}`,
        timestamp
      });
    } else if (actionType === 'interview_witness') {
      if (!witnessesInterviewed.includes(targetId)) {
        witnessesInterviewed.push(targetId);
      }
      notes.push({
        id: generateId('SIM-N'),
        text: `Interviewed witness: ${targetType || 'witness'} ${targetId}`,
        timestamp
      });
    }

    db.prepare(`
      UPDATE simulation_sessions
      SET notes = ?, evidence_reviewed = ?, witnesses_interviewed = ?, updated_at = CURRENT_TIMESTAMP
      WHERE session_id = ?
    `).run(JSON.stringify(notes), JSON.stringify(evidenceReviewed), JSON.stringify(witnessesInterviewed), req.params.sessionId);

    res.json({
      success: true,
      notes,
      evidence_reviewed: evidenceReviewed,
      witnesses_interviewed: witnessesInterviewed
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Submit investigation report and receive evaluation
router.post('/submit', (req, res) => {
  try {
    const investigator = req.employee;
    const { sessionId, findings, recommendation } = req.body;
    if (!findings) return res.status(400).json({ error: 'Investigation findings are required' });

    const session = db.prepare(`
      SELECT ss.*, s.scenario_id as scenario_code, s.title as scenario_title, s.category, s.difficulty,
             s.evaluation_criteria, s.correct_findings
      FROM simulation_sessions ss
      JOIN simulation_scenarios s ON ss.scenario_id = s.id
      WHERE ss.session_id = ? AND ss.investigator_id = ?
    `).get(sessionId, investigator.id);
    if (!session) return res.status(404).json({ error: 'Simulation session not found' });
    if (session.submitted === 1) return res.status(403).json({ error: 'Simulation already submitted' });

    const attemptId = session.attempt_id;
    const evaluationCriteria = safeParseObject(session.evaluation_criteria, {});
    const correctFindings = safeParseArray(session.correct_findings, []);

    // Rule-based evaluation
    const notes = JSON.parse(session.notes || '[]');
    const evidenceReviewed = JSON.parse(session.evidence_reviewed || '[]');
    const witnessesInterviewed = JSON.parse(session.witnesses_interviewed || '[]');

    const evaluation = evaluateSimulation({
      findings: sanitizeString(findings, 5000),
      recommendation: sanitizeString(recommendation || '', 1000),
      evidenceReviewed,
      witnessesInterviewed,
      notes,
      correctFindings,
      evaluationCriteria
    });

    const categoryScores = {
      evidence_handling: evaluation.categoryScores.evidenceHandling,
      investigative_procedure: evaluation.categoryScores.investigativeProcedure,
      critical_thinking: evaluation.categoryScores.criticalThinking,
      report_quality: evaluation.categoryScores.reportQuality,
      decision_making: evaluation.categoryScores.decisionMaking
    };
    const overallScore = evaluation.overallScore;

    // Get attempt number for this scenario
    const priorCount = db.prepare(`
      SELECT count(*) as c FROM simulation_attempts WHERE attempt_id = ?
    `).get(attemptId).c;

    db.prepare(`
      UPDATE simulation_attempts
      SET overall_score = ?, category_scores = ?, feedback = ?, improvement_recommendations = ?,
          evaluation_type = 'rule-based'
      WHERE attempt_id = ?
    `).run(
      overallScore,
      JSON.stringify(categoryScores),
      sanitizeString(evaluation.feedback, 5000),
      JSON.stringify(evaluation.improvementRecommendations),
      attemptId
    );

    db.prepare(`
      UPDATE simulation_sessions
      SET stage = 'completed', report_findings = ?, report_recommendation = ?, submitted = 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE session_id = ?
    `).run(sanitizeString(findings, 5000), sanitizeString(recommendation || '', 1000), sessionId);

    logAudit({
      actionType: 'SIMULATION_COMPLETED',
      actorId: investigator.id,
      actorName: investigator.display_name,
      targetEmployeeId: investigator.id,
      newValue: { attemptId, overallScore, category: session.category, difficulty: session.difficulty },
      reason: `Simulation completed with score ${overallScore}/100`,
      source: 'website',
      relatedRecordId: attemptId
    });

    res.json({
      success: true,
      attemptId,
      overallScore,
      categoryScores,
      feedback: evaluation.feedback,
      improvementRecommendations: evaluation.improvementRecommendations,
      strengths: evaluation.strengths,
      mistakes: evaluation.mistakes,
      evaluationType: 'rule-based',
      scenario: {
        title: session.scenario_title,
        category: session.category,
        difficulty: session.difficulty
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get previous simulation attempts
router.get('/attempts', (req, res) => {
  try {
    const investigator = req.employee;
    const { limit = 20 } = req.query;
    const attempts = db.prepare(`
      SELECT sa.attempt_id, sa.scenario_id, sa.category, sa.difficulty, sa.completion_date,
             sa.overall_score, sa.category_scores, sa.feedback, sa.improvement_recommendations,
             sa.attempt_number, sa.evaluation_type,
             s.scenario_id as scenario_code, s.title as scenario_title
      FROM simulation_attempts sa
      JOIN simulation_scenarios s ON sa.scenario_id = s.id
      WHERE sa.investigator_id = ?
      ORDER BY sa.completion_date DESC
      LIMIT ?
    `).all(investigator.id, Number(limit));

    const parsed = attempts.map(a => ({
      ...a,
      category_scores: JSON.parse(a.category_scores || '{}'),
      improvement_recommendations: JSON.parse(a.improvement_recommendations || '[]')
    }));

    // Calculate personal statistics
    const totalAttempts = parsed.length;
    const averageScore = totalAttempts > 0
      ? Math.round(parsed.reduce((sum, a) => sum + a.overall_score, 0) / totalAttempts)
      : 0;
    const bestScore = totalAttempts > 0 ? Math.max(...parsed.map(a => a.overall_score)) : 0;
    const latestScore = totalAttempts > 0 ? parsed[0].overall_score : 0;

    res.json({
      attempts: parsed,
      statistics: {
        totalAttempts,
        averageScore,
        bestScore,
        latestScore
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get specific attempt results
router.get('/attempts/:attemptId', (req, res) => {
  try {
    const investigator = req.employee;
    const attempt = db.prepare(`
      SELECT sa.*, s.scenario_id as scenario_code, s.title as scenario_title, s.category, s.difficulty
      FROM simulation_attempts sa
      JOIN simulation_scenarios s ON sa.scenario_id = s.id
      WHERE sa.attempt_id = ? AND sa.investigator_id = ?
    `).get(req.params.attemptId, investigator.id);

    if (!attempt) return res.status(404).json({ error: 'Simulation attempt not found' });

    res.json({
      attempt: {
        ...attempt,
        category_scores: JSON.parse(attempt.category_scores || '{}'),
        improvement_recommendations: JSON.parse(attempt.improvement_recommendations || '[]')
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Simulation Center Administration (Lead Agent + Executive only)
// ============================================================================

// View all scenarios (admin)
router.get('/admin/scenarios', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const scenarios = db.prepare(`
      SELECT s.id, s.scenario_id, s.title, s.category, s.difficulty, s.is_enabled,
             s.created_at, s.updated_at, e.display_name as created_by_name,
             (SELECT count(*) FROM simulation_attempts WHERE scenario_id = s.id) as attempt_count
      FROM simulation_scenarios s
      LEFT JOIN employees e ON s.created_by = e.id
      ORDER BY s.category ASC, s.title ASC
    `).all();
    res.json({ scenarios, count: scenarios.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create a new scenario (admin)
router.post('/admin/scenarios', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const {
      scenarioId, title, category, difficulty, description, subjectInfo,
      initialComplaint, witnessStatements, availableEvidence, investigationObjectives,
      proceduralConsiderations, correctFindings, evaluationCriteria
    } = req.body;

    if (!scenarioId || !title || !category || !description || !initialComplaint) {
      return res.status(400).json({ error: 'Required fields: scenarioId, title, category, description, initialComplaint' });
    }

    const existing = db.prepare('SELECT 1 FROM simulation_scenarios WHERE scenario_id = ?').get(scenarioId);
    if (existing) return res.status(409).json({ error: 'Scenario ID already exists' });

    const scenarioIdGen = generateId('SIM-C');
    db.prepare(`
      INSERT INTO simulation_scenarios
        (scenario_id, title, category, difficulty, description, subject_info, initial_complaint,
         witness_statements, available_evidence, investigation_objectives, procedural_considerations,
         correct_findings, evaluation_criteria, created_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(
      scenarioId, sanitizeString(title, 160), sanitizeString(category, 60),
      sanitizeString(difficulty || 'Intermediate', 30), sanitizeString(description, 2000),
      JSON.stringify(subjectInfo || {}), sanitizeString(initialComplaint, 2000),
      JSON.stringify(witnessStatements || []), JSON.stringify(availableEvidence || []),
      JSON.stringify(investigationObjectives || []), JSON.stringify(proceduralConsiderations || []),
      JSON.stringify(correctFindings || []), JSON.stringify(evaluationCriteria || {}),
      req.employee?.id || null
    );

    logAudit({
      actionType: 'SIMULATION_SCENARIO_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      newValue: { scenarioId, title, category, difficulty },
      reason: 'New simulation scenario created',
      source: 'website',
      relatedRecordId: scenarioId
    });

    res.json({ success: true, scenarioId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Enable/disable a scenario (admin)
router.patch('/admin/scenarios/:scenarioId', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const { isEnabled } = req.body;
    const scenario = db.prepare('SELECT id FROM simulation_scenarios WHERE scenario_id = ? OR id = ?')
      .get(req.params.scenarioId, req.params.scenarioId);
    if (!scenario) return res.status(404).json({ error: 'Scenario not found' });

    db.prepare('UPDATE simulation_scenarios SET is_enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(isEnabled === true ? 1 : 0, scenario.id);

    logAudit({
      actionType: 'SIMULATION_SCENARIO_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      newValue: { scenarioId: req.params.scenarioId, isEnabled },
      reason: `Scenario ${isEnabled === true ? 'enabled' : 'disabled'}`,
      source: 'website',
      relatedRecordId: req.params.scenarioId
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get simulation usage statistics (admin)
router.get('/admin/stats', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const totalAttempts = db.prepare('SELECT count(*) as c FROM simulation_attempts').get().c;
    const avgScore = db.prepare('SELECT AVG(overall_score) as avg FROM simulation_attempts').get().avg;
    const attemptsByCategory = db.prepare(`
      SELECT category, count(*) as count, AVG(overall_score) as avg_score
      FROM simulation_attempts
      GROUP BY category
    `).all();
    const attemptsByDifficulty = db.prepare(`
      SELECT difficulty, count(*) as count, AVG(overall_score) as avg_score
      FROM simulation_attempts
      GROUP BY difficulty
    `).all();
    const scenarioUsage = db.prepare(`
      SELECT s.title, s.category, s.difficulty, count(a.attempt_id) as attempts,
             AVG(a.overall_score) as avg_score
      FROM simulation_scenarios s
      LEFT JOIN simulation_attempts a ON s.id = a.scenario_id
      GROUP BY s.id
      ORDER BY attempts DESC
    `).all();

    res.json({
      totalAttempts,
      averageScore: avgScore ? Math.round(avgScore * 10) / 10 : 0,
      attemptsByCategory,
      attemptsByDifficulty,
      scenarioUsage
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Rule-based simulation evaluation (no AI service required)
// ============================================================================

function evaluateSimulation({ findings, recommendation, evidenceReviewed, witnessesInterviewed, notes, correctFindings, evaluationCriteria }) {
  const categoryScores = {
    evidenceHandling: 0,
    investigativeProcedure: 0,
    criticalThinking: 0,
    reportQuality: 0,
    decisionMaking: 0
  };

  const strengths = [];
  const mistakes = [];
  const recommendations = [];

  const findingsLower = (findings || '').toLowerCase();
  const recLower = (recommendation || '').toLowerCase();

  // Evidence Handling (20 pts)
  let evidenceScore = 0;
  const ec = evaluationCriteria.evidenceHandling || {};
  const keyEvidence = ec.keyItems || [];
  const reviewedKeyEvidence = keyEvidence.filter(id => evidenceReviewed.includes(id));
  if (reviewedKeyEvidence.length === keyEvidence.length && keyEvidence.length > 0) {
    evidenceScore = 20;
    strengths.push('Reviewed all key evidence items relevant to the case.');
  } else if (reviewedKeyEvidence.length > 0) {
    evidenceScore = 10;
    mistakes.push(`Did not review all key evidence (reviewed ${reviewedKeyEvidence.length} of ${keyEvidence.length} key items).`);
    recommendations.push('Review all available evidence before reaching conclusions.');
  } else {
    mistakes.push('No key evidence was reviewed during the investigation.');
    recommendations.push('Always examine available evidence before documenting findings.');
  }
  categoryScores.evidenceHandling = evidenceScore;

  // Investigative Procedure (20 pts)
  let procScore = 0;
  const ep = evaluationCriteria.investigativeProcedure || {};
  const keyProc = ep.keyItems || [];
  const hasInterviewed = witnessesInterviewed.length > 0;
  if (hasInterviewed && evidenceReviewed.length > 0) {
    procScore = 20;
    strengths.push('Followed proper investigative procedure by interviewing witnesses and reviewing evidence.');
  } else if (hasInterviewed || evidenceReviewed.length > 0) {
    procScore = 10;
    mistakes.push('Investigative procedure was incomplete (missing witness interviews or evidence review).');
    recommendations.push('Complete both witness interviews and evidence review in future investigations.');
  } else {
    mistakes.push('No investigative steps were documented.');
    recommendations.push('Document investigative steps including witness interviews and evidence review.');
  }
  categoryScores.investigativeProcedure = procScore;

  // Critical Thinking (20 pts)
  let critScore = 0;
  const ct = evaluationCriteria.criticalThinking || {};
  const findingsMentionInconsistency = findingsLower.includes('inconsistent') ||
    findingsLower.includes('conflict') || findingsLower.includes('contradict');
  const hasMultipleWitnesses = witnessesInterviewed.length > 1;
  if (findingsMentionInconsistency && hasMultipleWitnesses) {
    critScore = 20;
    strengths.push('Identified conflicting information and reconciled witness statements.');
  } else if (findingsMentionInconsistency || hasMultipleWitnesses) {
    critScore = 10;
    mistakes.push('Partially identified conflicting information but did not fully reconcile it.');
    recommendations.push('Carefully compare all witness statements for inconsistencies before concluding.');
  } else {
    mistakes.push('Did not identify or address conflicting information in the case.');
    recommendations.push('Always look for and document inconsistencies between witness accounts.');
  }
  categoryScores.criticalThinking = critScore;

  // Report Quality (20 pts)
  let reportScore = 0;
  if (findings && findings.length > 100) {
    const hasEvidenceRef = findingsLower.includes('evidence') || findingsLower.includes('witness');
    if (hasEvidenceRef) {
      reportScore = 20;
      strengths.push('Submitted a clear, evidence-based investigation report.');
    } else {
      reportScore = 12;
      mistakes.push('Report lacked specific references to evidence or witness statements.');
      recommendations.push('Include specific evidence references in investigative reports.');
    }
  } else {
    reportScore = 5;
    mistakes.push('Report was too brief and lacked detail.');
    recommendations.push('Provide detailed findings supported by evidence in the report.');
  }
  categoryScores.reportQuality = reportScore;

  // Decision Making (20 pts)
  let decisionScore = 0;
  const dm = evaluationCriteria.decisionMaking || {};
  const hasRecommendation = recommendation && recommendation.length > 20;
  const findingsMentionOutcome = findingsLower.includes('recommend') ||
    findingsLower.includes('violation') || findingsLower.includes('no violation') ||
    findingsLower.includes('disciplinary') || findingsLower.includes('counseling');
  if (hasRecommendation && findingsMentionOutcome) {
    decisionScore = 20;
    strengths.push('Provided a proportionate recommendation supported by the evidence.');
  } else if (hasRecommendation || findingsMentionOutcome) {
    decisionScore = 10;
    mistakes.push('Recommendation was provided but not clearly tied to evidence-based conclusions.');
    recommendations.push('Ensure recommendations directly follow from documented evidence and findings.');
  } else {
    decisionScore = 5;
    mistakes.push('No clear recommendation or outcome was documented.');
    recommendations.push('Always provide a clear, evidence-based recommendation in the final report.');
  }
  categoryScores.decisionMaking = decisionScore;

  const overallScore = evidenceScore + procScore + critScore + reportScore + decisionScore;

  const feedback = `Simulation evaluation complete. Overall score: ${overallScore}/100. ` +
    `This is a rule-based evaluation (no AI service configured). ` +
    `Review the category scores and recommendations below to improve investigative technique.`;

  return {
    overallScore,
    categoryScores,
    feedback,
    strengths,
    mistakes,
    improvementRecommendations: recommendations,
    evaluationType: 'rule-based'
  };
}

module.exports = router;
