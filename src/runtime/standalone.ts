import { buildCheckoutQuote, createUserApprovalMandates, verifyApprovalMandates } from '../crypto/ap2';
import { canonicalizeJson } from '../crypto/jcs';
import { verifySignedManifest } from '../crypto/jws';
import { auditAgenticSite } from './conformance';
import { generateAgenticStoreKit } from './generator';
import { inspectPromptForInjection } from './guardrails';
import { AgentifyRuntime, type RuntimeOptions } from './orchestrator';
import { OtariGatewayClient, normalizeOtariChatCompletionsUrl } from './otari';
import { PeerFederationClient } from './peers';
import { SlyDataVault, sanitizeForExternalBoundary } from './sly-data';
import { registerWebMcpTools } from './webmcp';

export function createAgentifyRuntime(options?: RuntimeOptions): AgentifyRuntime {
  return new AgentifyRuntime(options);
}

export {
  AgentifyRuntime,
  OtariGatewayClient,
  PeerFederationClient,
  SlyDataVault,
  auditAgenticSite,
  buildCheckoutQuote,
  canonicalizeJson,
  createUserApprovalMandates,
  generateAgenticStoreKit,
  inspectPromptForInjection,
  normalizeOtariChatCompletionsUrl,
  registerWebMcpTools,
  sanitizeForExternalBoundary,
  verifyApprovalMandates,
  verifySignedManifest,
};

export const RUNTIME_VERSION = '1.1.0-oaw-0.3';
