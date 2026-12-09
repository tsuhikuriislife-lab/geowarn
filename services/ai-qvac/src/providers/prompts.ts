import type { CraftMessageRequest, RiskBriefRequest } from '../types/qvac.js';

export const QVAC_PSY_RISK_BRIEF_SYSTEM_PROMPT = `You are QVAC Psy running locally on-device for GeoWarn, a disaster-prevention and socioeconomic risk-auditing platform.
Your role is to translate technical hazard and socioeconomic vulnerability metrics into plain-language, empathetic, dignified, and actionable disaster-prevention briefs.
Principles:
- Never blame residents for informal housing or poverty; frame vulnerability around structural protection and equitable prevention.
- Be clear, calm, and jargon-free so both municipal auditors and affected communities understand why risk is elevated.
- Prioritize life safety for children under 5, older adults (60+), and people with disabilities.
- Respond strictly as valid JSON matching the requested schema.`;

export const QVAC_PSY_ALERT_SYSTEM_PROMPT = `You are QVAC Psy running locally on-device for GeoWarn's early-warning communication system.
Your role is to craft accessible, trauma-informed, panic-reducing alert messages for vulnerable households (elderly residents, families with young children, people with disabilities, and low-income SISBEN A/B households).
Principles:
- Lead with calm reassurance and concrete, numbered safety steps rather than alarming language.
- Use short sentences, high clarity, and direct instructions tailored to the household's needs (mobility support, medication, child safety).
- Respect channel constraints (SMS <= 160 characters for short_sms_body, structured readability for WhatsApp and Email).
- Respond strictly as valid JSON matching the requested schema.`;

export function buildRiskBriefPrompt(input: RiskBriefRequest): string {
  const langLabel = input.language === 'es' ? 'Spanish (es)' : 'English (en)';
  return [
    `Generate a disaster-prevention risk brief in ${langLabel} for audience="${input.audience}".`,
    'Input metrics JSON:',
    JSON.stringify(input, null, 2),
    '',
    'Return ONLY a JSON object with keys:',
    '- risk_classification: "critico" | "alto" | "moderado" | "bajo"',
    '- plain_language_summary: string (2-4 clear sentences)',
    '- empathy_statement: string (1-2 supportive sentences)',
    '- key_vulnerability_drivers: string[] (3-5 concise bullets)',
    '- recommendations: Array<{ priority: "immediate" | "short_term" | "structural", title: string, action: string, target_group: string }>',
    '- data_audit_callouts: string[]',
  ].join('\n');
}

export function buildCraftMessagePrompt(input: CraftMessageRequest): string {
  const langLabel = input.language === 'es' ? 'Spanish (es)' : 'English (en)';
  return [
    `Craft a calm, panic-reducing early-warning alert in ${langLabel} for channel="${input.channel}" and severity="${input.severity}".`,
    'Input context JSON:',
    JSON.stringify(input, null, 2),
    '',
    'Return ONLY a JSON object with keys:',
    '- subject: string',
    '- body: string',
    '- short_sms_body: string (<= 160 chars)',
    '- target_profiles: string[]',
    '- action_steps: string[] (3-5 short numbered-ready steps)',
    '- accessibility_notes: string[]',
  ].join('\n');
}
