import { parseHocon } from './hocon';

export interface CompiledJsonParameter {
  readonly type: string;
  readonly description?: string;
}

export interface CompiledToolParameters {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, CompiledJsonParameter>>;
  readonly required: readonly string[];
}

export interface CompiledToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly requiresApproval: boolean;
}

export interface CompiledAgentNode {
  readonly name: string;
  readonly kind: 'agent' | 'coded_tool';
  readonly description: string;
  readonly instructions?: string;
  readonly tools: readonly string[];
  readonly parameters?: CompiledToolParameters;
  readonly className?: string;
  readonly annotations: CompiledToolAnnotations;
}

export interface CompiledLlmConfig {
  readonly modelName: string;
  readonly provider: string;
  readonly baseUrl: string;
  readonly fallbackModels: readonly string[];
  readonly temperature: number;
  readonly maxTokens: number;
  readonly byokAllowed: boolean;
}

export interface CompiledGuardrails {
  readonly requireHumanApprovalFor: readonly string[];
  readonly slyDataPrivateKeys: readonly string[];
  readonly denyOrigins: readonly string[];
  readonly maxNegotiationRounds: number;
  readonly allowBelowFloorPricing: boolean;
  readonly promptInjectionDefense: boolean;
}

export interface CompiledAgentNetwork {
  readonly networkId: string;
  readonly displayName: string;
  readonly description: string;
  readonly version: string;
  readonly profile: string;
  readonly frontAgent: string;
  readonly sampleQueries: readonly string[];
  readonly llmConfig: CompiledLlmConfig;
  readonly guardrails: CompiledGuardrails;
  readonly nodes: readonly CompiledAgentNode[];
  readonly codedTools: readonly string[];
  readonly agents: readonly string[];
}

export class NeuroSanCompileError extends Error {
  constructor(message: string) {
    super(`Neuro SAN compile error: ${message}`);
    this.name = 'NeuroSanCompileError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(obj: Record<string, unknown>, key: string, ctx: string): string {
  const value = obj[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new NeuroSanCompileError(`${ctx}.${key} must be a non-empty string`);
  }
  return value;
}

function optionalString(obj: Record<string, unknown>, key: string, ctx: string): string | undefined {
  const value = obj[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new NeuroSanCompileError(`${ctx}.${key} must be a string`);
  }
  return value;
}

function requireStringArray(obj: Record<string, unknown>, key: string, ctx: string): string[] {
  const value = obj[key];
  if (!Array.isArray(value)) {
    throw new NeuroSanCompileError(`${ctx}.${key} must be an array of strings`);
  }
  return value.map((item, index) => {
    if (typeof item !== 'string' || item.trim().length === 0) {
      throw new NeuroSanCompileError(`${ctx}.${key}[${index}] must be a non-empty string`);
    }
    return item;
  });
}

function optionalStringArray(obj: Record<string, unknown>, key: string, ctx: string): string[] {
  if (obj[key] === undefined) return [];
  return requireStringArray(obj, key, ctx);
}

function requireFiniteNumber(obj: Record<string, unknown>, key: string, ctx: string): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new NeuroSanCompileError(`${ctx}.${key} must be a finite number`);
  }
  return value;
}

function requireBoolean(obj: Record<string, unknown>, key: string, ctx: string): boolean {
  const value = obj[key];
  if (typeof value !== 'boolean') {
    throw new NeuroSanCompileError(`${ctx}.${key} must be a boolean`);
  }
  return value;
}

function parseParameters(value: unknown, ctx: string): CompiledToolParameters {
  if (!isRecord(value)) {
    throw new NeuroSanCompileError(`${ctx}.parameters must be an object`);
  }
  if (value['type'] !== 'object') {
    throw new NeuroSanCompileError(`${ctx}.parameters.type must be "object"`);
  }
  const rawProps = value['properties'];
  if (!isRecord(rawProps)) {
    throw new NeuroSanCompileError(`${ctx}.parameters.properties must be an object`);
  }
  const properties: Record<string, CompiledJsonParameter> = {};
  for (const [propName, propDef] of Object.entries(rawProps)) {
    if (!isRecord(propDef)) {
      throw new NeuroSanCompileError(`${ctx}.parameters.properties.${propName} must be an object`);
    }
    const type = requireString(propDef, 'type', `${ctx}.parameters.properties.${propName}`);
    const description = optionalString(propDef, 'description', `${ctx}.parameters.properties.${propName}`);
    properties[propName] = description !== undefined ? { type, description } : { type };
  }
  const required = optionalStringArray(value, 'required', `${ctx}.parameters`);
  for (const reqKey of required) {
    if (!Object.hasOwn(properties, reqKey)) {
      throw new NeuroSanCompileError(`${ctx}.parameters.required references unknown property '${reqKey}'`);
    }
  }
  return { type: 'object', properties, required };
}

function parseAnnotations(value: unknown, name: string, approvalSet: ReadonlySet<string>): CompiledToolAnnotations {
  const defaultApproval = approvalSet.has(name);
  if (value === undefined) {
    return { readOnlyHint: false, requiresApproval: defaultApproval };
  }
  if (!isRecord(value)) {
    throw new NeuroSanCompileError(`tools.${name}.annotations must be an object`);
  }
  const readOnlyHint = value['readOnlyHint'] === undefined ? false : requireBoolean(value, 'readOnlyHint', `tools.${name}.annotations`);
  const requiresApproval =
    value['requiresApproval'] === undefined
      ? defaultApproval
      : requireBoolean(value, 'requiresApproval', `tools.${name}.annotations`);
  return { readOnlyHint, requiresApproval: requiresApproval || defaultApproval };
}

function detectCycles(nodeMap: ReadonlyMap<string, CompiledAgentNode>, root: string): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();

  function dfs(current: string, stack: string[]): void {
    if (visiting.has(current)) {
      throw new NeuroSanCompileError(`Tool delegation cycle detected: ${[...stack, current].join(' -> ')}`);
    }
    if (visited.has(current)) return;

    const node = nodeMap.get(current);
    if (!node) {
      throw new NeuroSanCompileError(`Referenced unknown tool '${current}'`);
    }

    visiting.add(current);
    stack.push(current);
    for (const child of node.tools) {
      dfs(child, stack);
    }
    stack.pop();
    visiting.delete(current);
    visited.add(current);
  }

  dfs(root, []);
  for (const name of nodeMap.keys()) {
    if (!visited.has(name)) {
      throw new NeuroSanCompileError(`Unreachable node '${name}' from front_agent '${root}'`);
    }
  }
}

export function compileNeuroSanNetwork(hoconSource: string): CompiledAgentNetwork {
  const parsed = parseHocon(hoconSource);
  if (!isRecord(parsed)) {
    throw new NeuroSanCompileError('Root HOCON document must be an object');
  }

  const metadata = parsed['metadata'];
  if (!isRecord(metadata)) {
    throw new NeuroSanCompileError('metadata block is required');
  }

  const llmRaw = parsed['llm_config'];
  if (!isRecord(llmRaw)) {
    throw new NeuroSanCompileError('llm_config block is required');
  }

  const guardrailsRaw = parsed['guardrails'];
  if (!isRecord(guardrailsRaw)) {
    throw new NeuroSanCompileError('guardrails block is required');
  }

  const toolsRaw = parsed['tools'];
  if (!Array.isArray(toolsRaw) || toolsRaw.length === 0) {
    throw new NeuroSanCompileError('tools must be a non-empty array');
  }

  const guardrails: CompiledGuardrails = {
    requireHumanApprovalFor: requireStringArray(guardrailsRaw, 'require_human_approval_for', 'guardrails'),
    slyDataPrivateKeys: requireStringArray(guardrailsRaw, 'sly_data_private_keys', 'guardrails'),
    denyOrigins: optionalStringArray(guardrailsRaw, 'deny_origins', 'guardrails'),
    maxNegotiationRounds: requireFiniteNumber(guardrailsRaw, 'max_negotiation_rounds', 'guardrails'),
    allowBelowFloorPricing: requireBoolean(guardrailsRaw, 'allow_below_floor_pricing', 'guardrails'),
    promptInjectionDefense:
      guardrailsRaw['prompt_injection_defense'] === undefined
        ? true
        : requireBoolean(guardrailsRaw, 'prompt_injection_defense', 'guardrails'),
  };

  if (guardrails.maxNegotiationRounds < 1) {
    throw new NeuroSanCompileError('guardrails.max_negotiation_rounds must be >= 1');
  }

  const approvalSet = new Set(guardrails.requireHumanApprovalFor);
  const nodeMap = new Map<string, CompiledAgentNode>();
  const nodes: CompiledAgentNode[] = [];

  for (let i = 0; i < toolsRaw.length; i += 1) {
    const entry = toolsRaw[i];
    if (!isRecord(entry)) {
      throw new NeuroSanCompileError(`tools[${i}] must be an object`);
    }
    const name = requireString(entry, 'name', `tools[${i}]`);
    if (nodeMap.has(name)) {
      throw new NeuroSanCompileError(`Duplicate tool definition '${name}'`);
    }
    const fnRaw = entry['function'];
    if (!isRecord(fnRaw)) {
      throw new NeuroSanCompileError(`tools.${name}.function must be an object`);
    }
    const description = requireString(fnRaw, 'description', `tools.${name}.function`);
    const instructions = optionalString(entry, 'instructions', `tools.${name}`);
    const className = optionalString(entry, 'class', `tools.${name}`);
    const childTools = optionalStringArray(entry, 'tools', `tools.${name}`);
    const parameters = entry['parameters'] !== undefined ? parseParameters(entry['parameters'], `tools.${name}`) : undefined;
    const annotations = parseAnnotations(entry['annotations'], name, approvalSet);
    const kind: 'agent' | 'coded_tool' = className !== undefined ? 'coded_tool' : 'agent';

    const node: CompiledAgentNode = {
      name,
      kind,
      description,
      ...(instructions !== undefined ? { instructions } : {}),
      tools: childTools,
      ...(parameters !== undefined ? { parameters } : {}),
      ...(className !== undefined ? { className } : {}),
      annotations,
    };

    nodeMap.set(name, node);
    nodes.push(node);
  }

  const frontAgent = requireString(metadata, 'front_agent', 'metadata');
  if (!nodeMap.has(frontAgent)) {
    throw new NeuroSanCompileError(`metadata.front_agent '${frontAgent}' does not exist in tools`);
  }

  detectCycles(nodeMap, frontAgent);

  for (const requiredTool of guardrails.requireHumanApprovalFor) {
    if (!nodeMap.has(requiredTool)) {
      throw new NeuroSanCompileError(`guardrails.require_human_approval_for references unknown tool '${requiredTool}'`);
    }
  }

  return {
    networkId: requireString(metadata, 'network_id', 'metadata'),
    displayName: requireString(metadata, 'display_name', 'metadata'),
    description: requireString(metadata, 'description', 'metadata'),
    version: requireString(metadata, 'version', 'metadata'),
    profile: requireString(metadata, 'profile', 'metadata'),
    frontAgent,
    sampleQueries: optionalStringArray(metadata, 'sample_queries', 'metadata'),
    llmConfig: {
      modelName: requireString(llmRaw, 'model_name', 'llm_config'),
      provider: requireString(llmRaw, 'provider', 'llm_config'),
      baseUrl: requireString(llmRaw, 'base_url', 'llm_config'),
      fallbackModels: optionalStringArray(llmRaw, 'fallback_models', 'llm_config'),
      temperature: requireFiniteNumber(llmRaw, 'temperature', 'llm_config'),
      maxTokens: requireFiniteNumber(llmRaw, 'max_tokens', 'llm_config'),
      byokAllowed: requireBoolean(llmRaw, 'byok_allowed', 'llm_config'),
    },
    guardrails,
    nodes,
    agents: nodes.filter((node) => node.kind === 'agent').map((node) => node.name),
    codedTools: nodes.filter((node) => node.kind === 'coded_tool').map((node) => node.name),
  };
}
