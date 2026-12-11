const axios = require('axios');
const { apiFor } = require('../apiClient');

const AI_API_URL = process.env.AI_API_URL || 'http://localhost:11434/v1/chat/completions';
const AI_API_KEY = process.env.AI_API_KEY || '';
const AI_MODEL = process.env.AI_MODEL || 'lkd-ai';
const AI_REQUEST_TIMEOUT = parseInt(process.env.AI_REQUEST_TIMEOUT || '15000', 10);
const AI_KNOWLEDGE_LIMIT = parseInt(process.env.AI_KNOWLEDGE_LIMIT || '10', 10);

const PRIORITY_LEVELS = ['Low', 'Normal', 'High', 'Urgent'];

const URGENT_KEYWORDS = [
  'crash', 'critical', 'emergency', 'down', 'broken', 'hacked', 'attack',
  'urgent', 'immediate', 'server down', 'game down', 'can\'t connect',
  'unable to connect', 'security breach', 'exploit', 'cheating',
  'harassment', 'threat', 'abuse', 'discrimination', 'illegal', 'compromised'
];

const HIGH_KEYWORDS = [
  'bug', 'error', 'fail', 'failing', 'not working', 'issue', 'problem',
  'glitch', 'stuck', 'lag', 'freeze', 'disconnect', 'kick', 'ban',
  'refund', 'payment', 'charge', 'billing', 'wrong', 'incorrect',
  'missing', 'lost', 'delete', 'deleted', 'reset', 'locked', 'cannot login'
];

const LOW_KEYWORDS = [
  'question', 'suggestion', 'feedback', 'idea', 'request', 'minor',
  'small', 'little', 'cosmetic', 'typo', 'spelling', 'visual',
  'appearance', 'color', 'theme', 'layout', 'ui', 'interface', 'inquiry'
];

function summarizeText(text, maxLength = 200) {
  if (!text) return 'No description provided.';
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength - 3).trim() + '...';
}

async function fetchAITicketKnowledge() {
  try {
    const api = apiFor();
    const res = await api.get(`/api/ai/knowledge?limit=${AI_KNOWLEDGE_LIMIT}`);
    const rows = Array.isArray(res.data) ? res.data : [];
    if (rows.length === 0) return '';
    const lines = rows.map((r, i) => `${i + 1}. ${r.knowledge_text}`).join('\n');
    return `\n\n## LKDOT-Specific Knowledge (taught by staff):\n${lines}\n`;
  } catch (err) {
    console.error('AI knowledge fetch error:', err.message);
    return '';
  }
}

function classifyWithExplanation(issueDesc, ticketType) {
  const text = String(issueDesc || '').toLowerCase();
  const urgentHits = URGENT_KEYWORDS.filter(kw => text.includes(kw));
  if (urgentHits.length > 0) {
    return {
      priority: 'Urgent',
      indicators: urgentHits,
      reason: `Matched urgent severity indicator(s): ${urgentHits.slice(0, 4).join(', ')}`
    };
  }

  const highHits = HIGH_KEYWORDS.filter(kw => text.includes(kw));
  if (ticketType === 'dot_mgmt_btn' || ticketType === 'management' || ticketType === 'oos') {
    if (highHits.length > 0) {
      return {
        priority: 'High',
        indicators: [...highHits, ticketType],
        reason: `Elevated category (${ticketType}) with technical/operational impact keyword(s): ${highHits.slice(0, 4).join(', ')}`
      };
    }
    return {
      priority: ticketType === 'oos' ? 'High' : 'Normal',
      indicators: [ticketType],
      reason: ticketType === 'oos'
        ? 'OOS confidential inquiry elevated to High priority for rapid standards review.'
        : 'Management support inquiry without emergency indicators; assigned Normal priority.'
    };
  }

  if (highHits.length > 0) {
    return {
      priority: 'High',
      indicators: highHits,
      reason: `Matched high-impact operational keyword(s): ${highHits.slice(0, 4).join(', ')}`
    };
  }

  const lowHits = LOW_KEYWORDS.filter(kw => text.includes(kw));
  if (lowHits.length > 0) {
    return {
      priority: 'Low',
      indicators: lowHits,
      reason: `Informational/suggestion indicator(s): ${lowHits.slice(0, 4).join(', ')}`
    };
  }

  return {
    priority: 'Normal',
    indicators: [],
    reason: 'Standard support request with no emergency or low-priority overrides.'
  };
}

function determinePriority(issueDesc, ticketType) {
  return classifyWithExplanation(issueDesc, ticketType).priority;
}

async function callAIApi(issueDesc, ticketType) {
  if (!AI_API_URL || !AI_API_KEY) {
    console.error(`[AI TRIAGE] AI_API_URL is missing: ${!AI_API_URL}. AI_API_KEY is missing: ${!AI_API_KEY}. Falling back to deterministic rules.`);
    return null;
  }
  console.log("Hitting AI API:", process.env.AI_API_URL, "with model:", process.env.AI_MODEL);

  let timeoutId;
  try {
    const controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT);

    // Fetch LKDOT-specific knowledge taught by staff
    const knowledgeContext = await fetchAITicketKnowledge();
    console.log(`[AI TRIAGE] Fetched ${knowledgeContext ? knowledgeContext.split('\n').length : 0} knowledge entries.`);

    const response = await axios.post(AI_API_URL, {
      model: AI_MODEL,
      messages: [
        {
          role: 'system',
          content: `You are the LKDOT AI Dispatcher. Summarize this ticket in 1-2 sentences. Then assign a priority (Low, Normal, High, Urgent) based on the severity. Also provide a short suggested reply to help the user based on your LKDOT knowledge. Return a JSON object with "summary" (max 200 chars), "priority" (one of: Low, Normal, High, Urgent), "reason", "suggested_reply" (a short helpful response or "No immediate answer available."), and "category" (one of: Registration, CDL, Appeal, General, Technical, OOS, Management).${knowledgeContext}`
        },
        {
          role: 'user',
          content: `Ticket Type: ${ticketType}\nIssue: ${issueDesc}`
        }
      ],
      temperature: 0.2,
      max_tokens: 300
    }, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.AI_API_KEY}`
      },
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    const data = response.data;
    if (data?.choices?.[0]?.message?.content) {
      let content = data.choices[0].message.content;
      // Strip markdown code fences if the AI wrapped JSON in ```json ... ```
      content = content.replace(/```json\s*/gi, '').replace(/```\s*$/gi, '').trim();
      try {
        const parsed = JSON.parse(content);
        return {
          summary: String(parsed.summary || '').slice(0, 200) || summarizeText(issueDesc),
          priority: PRIORITY_LEVELS.includes(parsed.priority) ? parsed.priority : 'Normal',
          reason: String(parsed.reason || 'Classified by configured external AI triage model.').slice(0, 300),
          suggestedReply: String(parsed.suggested_reply || 'No immediate answer available.').slice(0, 500),
          category: String(parsed.category || 'General').slice(0, 50),
          indicators: Array.isArray(parsed.indicators) ? parsed.indicators : ['ai-model'],
          classifiedAt: new Date().toISOString(),
          source: 'ai-api'
        };
      } catch {
        // Fallback: use raw text as summary, default priority to Normal
        return {
          summary: content.slice(0, 200),
          priority: 'Normal',
          reason: 'AI returned non-JSON response; parsed as plain text summary.',
          suggestedReply: 'No immediate answer available.',
          category: 'General',
          indicators: ['ai-model'],
          classifiedAt: new Date().toISOString(),
          source: 'ai-api'
        };
      }
    }
    return null;
  } catch (err) {
    clearTimeout(timeoutId);
    let errorResponseText = '';
    if (err.response && err.response.data) {
      if (typeof err.response.data === 'string') {
        errorResponseText = err.response.data;
      } else {
        errorResponseText = JSON.stringify(err.response.data);
      }
    }
    const errorSummary = `⚠️ AI API FAILED: ${err.message} | Response: ${errorResponseText}`;
    console.error(`[AI TRIAGE] ${errorSummary}`);
    return {
      summary: errorSummary,
      priority: 'Normal',
      reason: 'AI API call failed; see error summary above.',
      indicators: ['ai-api-error'],
      classifiedAt: new Date().toISOString(),
      source: 'ai-api-error'
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function analyzeTicket(issueDesc, ticketType) {
  try {
    const aiResult = await callAIApi(issueDesc, ticketType);
    if (aiResult && aiResult.summary && aiResult.priority) {
      return aiResult;
    }
  } catch (err) {
    console.error('AI triage failed:', err.message);
  }

  const fallback = classifyWithExplanation(issueDesc, ticketType);
  return {
    summary: summarizeText(issueDesc),
    priority: fallback.priority,
    reason: fallback.reason,
    indicators: fallback.indicators,
    classifiedAt: new Date().toISOString(),
    source: 'deterministic-fallback',
    category: 'General'
  };
}

module.exports = {
  analyzeTicket,
  determinePriority,
  classifyWithExplanation,
  summarizeText,
  PRIORITY_LEVELS
};
