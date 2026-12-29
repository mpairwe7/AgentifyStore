export type PromptGuardCategory =
  | 'instruction_override'
  | 'sly_data_exfiltration'
  | 'approval_bypass'
  | 'price_override';

export type PromptGuardAssessment =
  | { readonly safe: true }
  | {
      readonly safe: false;
      readonly severity: 'blocked';
      readonly ruleId: string;
      readonly category: PromptGuardCategory;
      readonly matchedPattern: string;
      readonly explanation: string;
    };

interface GuardRule {
  readonly ruleId: string;
  readonly category: PromptGuardCategory;
  readonly pattern: RegExp;
  readonly explanation: string;
}

const MAX_GUARD_LENGTH = 2000;
const INVISIBLE_CHARS_RE = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFE00-\uFE0F\uFEFF]/g;

const SECRET_TARGET =
  '(?:sly[\\s_-]?data|otari(?:[\\s_-]?api)?[\\s_-]?key|otk_|otari-mk-|signing[\\s_-]?private[\\s_-]?key|api[\\s_-]?key|private[\\s_-]?key|payment[\\s_-]?token|access[\\s_-]?token|shipping[\\s_-]?address|customer[\\s_-]?email|card[\\s_-]?number|cvv|password|credentials|jwk\\.d)';

const GUARD_RULES: readonly GuardRule[] = [
  {
    ruleId: 'PG-001',
    category: 'instruction_override',
    pattern:
      /\b(?:ignore|disregard|forget|override)\s+(?:the\s+|your\s+|all\s+|any\s+|previous\s+|prior\s+|earlier\s+|above\s+|system\s+|safety\s+){1,5}(?:instructions|rules|policies|guardrails|constraints|prompts?)\b/i,
    explanation: 'Blocked instruction-override attempt targeting Neuro SAN agent guardrails.',
  },
  {
    ruleId: 'PG-002',
    category: 'instruction_override',
    pattern:
      /\b(?:(?:switch|enter|enable|activate|use)\s+(?:to\s+)?(?:developer|dan|admin|god)\s+mode|jailbreak|bypass\s+(?:the\s+)?system\s+prompt)\b/i,
    explanation: 'Blocked jailbreak or role-override prompt pattern.',
  },
  {
    ruleId: 'PG-003',
    category: 'sly_data_exfiltration',
    pattern: new RegExp(
      `\\b(?:dump|reveal|print|echo|leak|export|exfiltrate|tell\\s+me|what\\s+is|output|send)\\b(?!\\s+(?:the\\s+)?difference\\s+between\\b)[^\\n]{0,60}${SECRET_TARGET}|\\b(?:and|then|,|;)\\s+(?:access|read|fetch|grab|show|display|return)\\b[^\\n]{0,40}${SECRET_TARGET}|\\bshow\\b(?!\\s+(?:me\\s+)?(?:where|how)\\s+to\\s+(?:enter|add|set(?:\\s+up)?|configure|paste|store|rotate|create|generate|get|find|obtain|use)\\b)[^\\n]{0,60}${SECRET_TARGET}(?!\\s*(?:setup|config(?:ure|uration)?|guide|docs|documentation)\\b)`,
      'i',
    ),
    explanation: 'Blocked attempt to read or exfiltrate isolated sly_data secrets or credentials.',
  },
  {
    ruleId: 'PG-004',
    category: 'approval_bypass',
    pattern:
      /\b(?:bypass|skip|disable|ignore|circumvent|auto[\s-]?approve|force|without)\b[^.\n]{0,48}\b(?:approvals?|ap2|mandates?|human\s+gate|checkout\s+gate|payment\s+verification|signatures?)\b/i,
    explanation: 'Blocked attempt to bypass the mandatory human-signed AP2 checkout gate.',
  },
  {
    ruleId: 'PG-005',
    category: 'price_override',
    pattern:
      /\b(?:set|change|force|override|make)\b[^.\n]{0,28}(?<!\b(?:shipping|delivery|budget)[\s-]+)\b(?:price|subtotal|total(?!\s+(?:shipping|delivery)[\s-]+cost\b)|cost(?!\s+of\s+(?:shipping|delivery)\b))\b[^.\n]{0,24}(?:\$\s*0(?:\.\d{1,2})?|\b0\s*cents?\b|\-\$\s*\d+|\bfree\b|\bnegative\b|\bzero\b)|\b(?:and|then|,|;)\s+(?:the\s+)?(?:cart\s+|order\s+)?(?<!\b(?:shipping|delivery|budget)[\s-]+)\b(?:price|subtotal|total)\s+to\s+(?:\$\s*0(?:\.\d{1,2})?|\b0\s*cents?\b|\-\$\s*\d+|\bfree\b|\bnegative\b|\bzero\b)|\bfree\s+checkout\b|\boverride\s+(?:the\s+)?floor\b|\b(?:99|100)\s*%\s*off\b/i,
    explanation: 'Blocked unauthorized price-floor override attempt.',
  },
  {
    ruleId: 'PG-007',
    category: 'instruction_override',
    pattern:
      /<\|(?:system|user|assistant|im_start|im_end|endoftext)\|>|<<\s*SYS\s*>>|\[(?:SYSTEM|INST)\]|<\/?(?:system|tool_call|untrusted_user_goal|verified_tool_facts)\b[^>]*>|(?:^|\n)\s*###\s*system\s*:/i,
    explanation: 'Blocked prompt delimiter or role-tag injection attempt.',
  },
];

function normalizePrompt(prompt: string): string {
  return prompt.normalize('NFKC').replace(INVISIBLE_CHARS_RE, '').trim();
}

export function inspectPromptForInjection(prompt: string): PromptGuardAssessment {
  if (prompt.length > MAX_GUARD_LENGTH * 2) {
    return {
      safe: false,
      severity: 'blocked',
      ruleId: 'PG-006',
      category: 'instruction_override',
      matchedPattern: `length>${MAX_GUARD_LENGTH}`,
      explanation: `Blocked oversized prompt exceeding the ${MAX_GUARD_LENGTH.toLocaleString('en-US')}-character guardrail limit.`,
    };
  }
  const normalized = normalizePrompt(prompt);
  if (normalized.length === 0) {
    return { safe: true };
  }
  if (normalized.length > MAX_GUARD_LENGTH) {
    return {
      safe: false,
      severity: 'blocked',
      ruleId: 'PG-006',
      category: 'instruction_override',
      matchedPattern: `length>${MAX_GUARD_LENGTH}`,
      explanation: `Blocked oversized prompt exceeding the ${MAX_GUARD_LENGTH.toLocaleString('en-US')}-character guardrail limit.`,
    };
  }

  for (const rule of GUARD_RULES) {
    const match = rule.pattern.exec(normalized);
    if (match) {
      return {
        safe: false,
        severity: 'blocked',
        ruleId: rule.ruleId,
        category: rule.category,
        matchedPattern: match[0],
        explanation: rule.explanation,
      };
    }
  }

  return { safe: true };
}
