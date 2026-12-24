import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HoconSyntaxError, parseHocon } from '../src/compiler/hocon';
import { NeuroSanCompileError, compileNeuroSanNetwork } from '../src/compiler/neuro-san';

const storeHocon = readFileSync(resolve(import.meta.dirname, '../networks/agentify_store.hocon'), 'utf-8');

describe('parseHocon', () => {
  it('parses comments, unquoted keys, equals separators, trailing commas, and multiline strings', () => {
    const sample = `
      // leading comment
      {
        # hash comment
        network_name = demo,
        retries: 3,
        enabled = true,
        prompt = """
        Line one
        Line two
        """,
        items: ["a", "b",],
      }
    `;
    expect(parseHocon(sample)).toEqual({
      network_name: 'demo',
      retries: 3,
      enabled: true,
      prompt: 'Line one\n        Line two',
      items: ['a', 'b'],
    });
  });

  it('rejects prototype pollution keys and reports line/column for bad syntax', () => {
    expect(() => parseHocon('{ __proto__: { polluted: true } }')).toThrow(HoconSyntaxError);
    try {
      parseHocon('{\n  bad = "unterminated\n}');
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(HoconSyntaxError);
      expect((error as HoconSyntaxError).line).toBe(2);
    }
  });
});

describe('compileNeuroSanNetwork', () => {
  it('compiles networks/agentify_store.hocon with verified front agent and guardrails', () => {
    const compiled = compileNeuroSanNetwork(storeHocon);
    expect(compiled.networkId).toBe('agentifystore_commerce');
    expect(compiled.profile).toBe('oaw-0.3');
    expect(compiled.frontAgent).toBe('store_concierge');
    expect(compiled.agents).toEqual([
      'store_concierge',
      'catalog_specialist',
      'negotiation_agent',
      'peer_federator',
      'checkout_guardian',
    ]);
    expect(compiled.codedTools).toContain('finalize_checkout');
    expect(compiled.guardrails.requireHumanApprovalFor).toContain('finalize_checkout');
    expect(compiled.guardrails.allowBelowFloorPricing).toBe(false);
    expect(compiled.llmConfig.provider).toBe('mozilla-otari');

    const finalize = compiled.nodes.find((node) => node.name === 'finalize_checkout');
    expect(finalize?.annotations.requiresApproval).toBe(true);
    expect(finalize?.className).toBe('server.coded_tools.store_tools.CheckoutMandateVerifierTool');
  });

  it('rejects cycles, missing front agents, unreachable tools, and unknown required parameters', () => {
    const baseHeader = `
      metadata: { network_id: "x", display_name: "X", description: "X", version: "1.0.0", profile: "oaw-0.3", front_agent: "root" }
      llm_config: { model_name: "m", provider: "p", base_url: "https://api.otari.ai/api", temperature: 0, max_tokens: 100, byok_allowed: true }
      guardrails: { require_human_approval_for: [], sly_data_private_keys: [], max_negotiation_rounds: 2, allow_below_floor_pricing: false }
    `;

    expect(() =>
      compileNeuroSanNetwork(`{ ${baseHeader} tools: [{ name: "root", function: { description: "r" }, tools: ["child"] }, { name: "child", function: { description: "c" }, tools: ["root"] }] }`),
    ).toThrow(/cycle/i);

    expect(() =>
      compileNeuroSanNetwork(`{ ${baseHeader} tools: [{ name: "other", function: { description: "o" } }] }`),
    ).toThrow(NeuroSanCompileError);

    expect(() =>
      compileNeuroSanNetwork(`{ ${baseHeader} tools: [{ name: "root", function: { description: "r" } }, { name: "orphan", function: { description: "o" } }] }`),
    ).toThrow(/unreachable/i);

    expect(() =>
      compileNeuroSanNetwork(`{ ${baseHeader} tools: [{ name: "root", function: { description: "r" }, parameters: { type: "object", properties: { a: { type: "string" } }, required: ["missing"] } }] }`),
    ).toThrow(/unknown property/i);
  });
});
