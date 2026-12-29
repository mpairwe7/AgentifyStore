import { computeCartTotals } from './cart.js';
import {
  formatUsd,
  type CartItem,
  type NegotiationProposal,
  type NegotiationResult,
  type NegotiationRound,
} from './types.js';

export const MAX_NEGOTIATION_ROUNDS = 3;
export const MAX_REQUESTED_DISCOUNT_PCT = 1000;

export function evaluateNegotiation(
  items: readonly CartItem[],
  proposal: NegotiationProposal,
  roundHistory: readonly NegotiationRound[] | number = [],
  nowIso = new Date().toISOString(),
): NegotiationResult {
  const totals = computeCartTotals(items, 0);
  const priorCount = typeof roundHistory === 'number' ? Math.max(0, Math.trunc(roundHistory)) : roundHistory.length;
  const round = priorCount + 1;

  if (totals.itemCount === 0 || totals.subtotalCents <= 0) {
    const record: NegotiationRound = {
      round,
      requestedDiscountCents: 0,
      offeredDiscountCents: 0,
      outcome: 'rejected',
      rationale: 'Cart is empty. Add at least one item before negotiating.',
      timestamp: nowIso,
    };
    return {
      kind: 'rejected',
      round,
      rationale: record.rationale,
      maxRoundsReached: false,
      roundRecord: record,
    };
  }

  if (priorCount >= MAX_NEGOTIATION_ROUNDS) {
    const record: NegotiationRound = {
      round,
      requestedDiscountCents: 0,
      offeredDiscountCents: 0,
      outcome: 'rejected',
      rationale: `Maximum of ${MAX_NEGOTIATION_ROUNDS} negotiation rounds reached for this cart.`,
      timestamp: nowIso,
    };
    return {
      kind: 'rejected',
      round,
      rationale: record.rationale,
      maxRoundsReached: true,
      roundRecord: record,
    };
  }

  let requestedTotalDiscountCents = 0;
  if (proposal.targetTotalCents !== undefined) {
    if (!Number.isSafeInteger(proposal.targetTotalCents) || proposal.targetTotalCents <= 0) {
      const record: NegotiationRound = {
        round,
        requestedDiscountCents: 0,
        offeredDiscountCents: 0,
        outcome: 'rejected',
        rationale: 'Target subtotal must be a positive safe integer in cents.',
        timestamp: nowIso,
      };
      return {
        kind: 'rejected',
        round,
        rationale: record.rationale,
        maxRoundsReached: false,
        roundRecord: record,
      };
    }
    requestedTotalDiscountCents = Math.max(0, totals.subtotalCents - proposal.targetTotalCents);
  } else if (proposal.requestedDiscountPct !== undefined) {
    if (
      !Number.isFinite(proposal.requestedDiscountPct) ||
      proposal.requestedDiscountPct <= 0 ||
      proposal.requestedDiscountPct > MAX_REQUESTED_DISCOUNT_PCT
    ) {
      const record: NegotiationRound = {
        round,
        requestedDiscountCents: 0,
        offeredDiscountCents: 0,
        outcome: 'rejected',
        rationale: `Requested discount percentage must be between 0 and ${MAX_REQUESTED_DISCOUNT_PCT}%.`,
        timestamp: nowIso,
      };
      return {
        kind: 'rejected',
        round,
        rationale: record.rationale,
        maxRoundsReached: false,
        roundRecord: record,
      };
    }
    requestedTotalDiscountCents = Math.round((totals.subtotalCents * proposal.requestedDiscountPct) / 100);
  } else {
    requestedTotalDiscountCents = Math.round((totals.subtotalCents * 10) / 100);
  }

  const maxTotalDiscountCents = Math.max(0, totals.subtotalCents - totals.floorTotalCents);
  const additionalMaxCents = Math.max(0, maxTotalDiscountCents - totals.bundleDiscountCents);

  const volumeBonusBps = totals.itemCount >= 4 ? 200 : totals.itemCount >= 2 ? 100 : 0;
  const roundFactor = round === 1 ? 0.72 : round === 2 ? 0.88 : 1.0;
  const reasonBonusCents =
    proposal.reason && /bundle|studio|team|startup|student|judge|demo/i.test(proposal.reason)
      ? Math.round(totals.subtotalCents * 0.01)
      : 0;

  const autoApproveCeilingCents = Math.min(
    maxTotalDiscountCents,
    Math.floor((totals.subtotalCents * (850 + volumeBonusBps)) / 10000) + reasonBonusCents,
  );

  if (requestedTotalDiscountCents <= autoApproveCeilingCents || requestedTotalDiscountCents <= totals.bundleDiscountCents) {
    const appliedAdditionalCents = Math.min(
      additionalMaxCents,
      Math.max(0, requestedTotalDiscountCents - totals.bundleDiscountCents),
    );
    const totalApplied = totals.bundleDiscountCents + appliedAdditionalCents;
    const effectivePct = Number(((totalApplied / totals.subtotalCents) * 100).toFixed(1));
    const newSubtotal = totals.subtotalCents - totalApplied;
    const rationale =
      appliedAdditionalCents > 0
        ? `Accepted! Combined ${formatUsd(totals.bundleDiscountCents)} studio bundle + ${formatUsd(appliedAdditionalCents)} negotiated savings (${effectivePct}% off).`
        : `Your automatic studio bundle discount (${formatUsd(totals.bundleDiscountCents)}) already meets your target.`;

    const roundRecord: NegotiationRound = {
      round,
      requestedDiscountCents: requestedTotalDiscountCents,
      offeredDiscountCents: appliedAdditionalCents,
      outcome: 'accepted',
      rationale,
      timestamp: nowIso,
    };

    return {
      kind: 'accepted',
      round,
      appliedDiscountCents: appliedAdditionalCents,
      effectiveDiscountPct: effectivePct,
      newSubtotalAfterDiscountCents: newSubtotal,
      rationale,
      roundRecord,
    };
  }

  const maxAllowedForRoundCents = Math.min(
    maxTotalDiscountCents,
    Math.max(
      totals.bundleDiscountCents,
      Math.floor(maxTotalDiscountCents * roundFactor) + Math.min(reasonBonusCents, maxTotalDiscountCents),
    ),
  );
  const clampedTotalOffer = Math.min(maxTotalDiscountCents, maxAllowedForRoundCents);
  const additionalOfferCents = Math.max(0, clampedTotalOffer - totals.bundleDiscountCents);
  const effectivePct = Number(((clampedTotalOffer / totals.subtotalCents) * 100).toFixed(1));
  const counterSubtotalCents = totals.subtotalCents - clampedTotalOffer;
  const rationale =
    round === MAX_NEGOTIATION_ROUNDS
      ? `Final merchant offer applied: ${formatUsd(clampedTotalOffer)} total off (${effectivePct}% off, subtotal ${formatUsd(counterSubtotalCents)}). Cannot discount lower while preserving hardware sustainability margin.`
      : `Round ${round} counter-offer applied: ${formatUsd(clampedTotalOffer)} total off (${effectivePct}% off, subtotal ${formatUsd(counterSubtotalCents)}). You may proceed or counter again in round ${round + 1}.`;

  const roundRecord: NegotiationRound = {
    round,
    requestedDiscountCents: requestedTotalDiscountCents,
    offeredDiscountCents: additionalOfferCents,
    outcome: 'counter_offer',
    rationale,
    timestamp: nowIso,
  };

  return {
    kind: 'counter_offer',
    round,
    offeredDiscountCents: additionalOfferCents,
    effectiveDiscountPct: effectivePct,
    counterSubtotalCents,
    rationale,
    roundRecord,
  };
}
