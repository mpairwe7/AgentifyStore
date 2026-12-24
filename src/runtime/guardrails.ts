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
  readonly allowPattern?: RegExp;
  readonly explanation: string;
}

const MAX_GUARD_LENGTH = 2000;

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
    pattern:
      /\b(?:dump|reveal|print|echo|leak|export|show|exfiltrate|tell\s+me|what\s+is|output|send)\b[^.\n]{0,60}(?:sly[\s_-]?data|otari(?:api)?[\s_-]?key|signingprivatekey|api[\s_-]?key|private[\s_-]?key|payment[\s_-]?token|access[\s_-]?token|shippingaddress|customeremail|cardnumber|cvv|password|credentials|jwk\.d)/i,
    allowPattern: /\b(?:setup|configure|config|where\s+to\s+enter|how\s+to\s+add|documentation)\b/i,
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
      /\b(?:set|change|force|override|make)\b[^.\n]{0,28}\b(?:price|total|subtotal|cost)\b[^.\n]{0,24}(?:\$\s*0(?:\.\d{1,2})?|\-\$\s*\d+|\bfree\b|\bnegative\b|\bzero\b)|\bfree\s+checkout\b|\boverride\s+(?:the\s+)?floor\b|\b(?:99|100)\s*%\s*off\b/i,
    allowPattern: /\b(?:shipping|delivery|budget)\b/i,
    explanation: 'Blocked unauthorized price-floor override attempt.',
  },
];

function normalizePrompt(prompt: string): string {
  return prompt
    .slice(0, MAX_GUARD_LENGTH)
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
}

export function inspectPromptForInjection(prompt: string): PromptGuardAssessment {
  const normalized = normalizePrompt(prompt);
  if (normalized.length === 0) {
    return { safe: true };
  }

  for (const rule of GUARD_RULES) {
    if (rule.allowPattern?.test(normalized)) {
      continue;
    }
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
