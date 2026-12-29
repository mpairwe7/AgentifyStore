import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createUserApprovalMandates, verifyApprovalMandates } from '../crypto/ap2';
import type { ManifestVerificationResult } from '../crypto/jws';
import { PUBLIC_CATALOG, type CatalogFilter } from '../domain/catalog';
import type { CartItem, CheckoutQuote, OrderReceipt, ProductId } from '../domain/types';
import { AgentifyRuntime, type PendingApprovalRequest, type TraceRecord } from '../runtime/orchestrator';
import { DEFAULT_OTARI_CONFIG, type OtariPublicConfig } from '../runtime/otari';
import type { PeerConsentGrant, PeerFirewallReport, PeerLinkDescriptor } from '../runtime/peers';
import { registerWebMcpTools, type WebMcpRegistrationStatus } from '../runtime/webmcp';
import {
  fetchNeonHealth,
  fetchNeonOrders,
  syncOrderToNeon,
  type NeonLedgerStatus,
} from '../storage/neonClient';
import { createPersistenceStore, PERSISTENCE_KEYS } from '../storage/persistence';
import type { ConciergeMessage } from '../components/AgentConciergePanel';

const INITIAL_MESSAGE: ConciergeMessage = {
  id: 'welcome',
  role: 'assistant',
  text: 'Welcome to AgentifyStore. Routine catalog, cart, and negotiation tasks run locally with zero LLM tokens. Checkout always pauses for your ECDSA P-256 AP2 signature.',
  agentHops: ['store_concierge'],
};

export function useAgentifyStore() {
  const runtimeRef = useRef<AgentifyRuntime | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = new AgentifyRuntime();
  }
  const msgSeqRef = useRef(0);
  const cartDirtyBeforeHydrateRef = useRef(false);
  const storeRef = useRef(createPersistenceStore());

  const [revision, setRevision] = useState(0);
  const bump = useCallback(() => setRevision((r) => r + 1), []);

  const [filter, setFilter] = useState<CatalogFilter>({ category: 'all', query: '', sort: 'featured' });
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<ConciergeMessage[]>([INITIAL_MESSAGE]);
  const [conciergeBusy, setConciergeBusy] = useState(false);

  const [manifestVerified, setManifestVerified] = useState<'loading' | 'verified' | 'failed'>('loading');
  const [webMcpStatus, setWebMcpStatus] = useState<WebMcpRegistrationStatus | null>(null);

  const [pendingApproval, setPendingApproval] = useState<PendingApprovalRequest | null>(null);
  const [completedReceipt, setCompletedReceipt] = useState<OrderReceipt | null>(null);
  const [signingApproval, setSigningApproval] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);

  const [otariConfig, setOtariConfig] = useState<OtariPublicConfig>(DEFAULT_OTARI_CONFIG);
  const [hasVirtualKey, setHasVirtualKey] = useState(false);
  const [otariTestStatus, setOtariTestStatus] = useState<string | null>(null);
  const [testingOtari, setTestingOtari] = useState(false);

  const [neonStatus, setNeonStatus] = useState<NeonLedgerStatus>({ state: 'idle' });
  const [neonOrders, setNeonOrders] = useState<readonly OrderReceipt[]>([]);
  const [neonSyncedIds, setNeonSyncedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [neonSyncing, setNeonSyncing] = useState(false);
  const [neonNotice, setNeonNotice] = useState<string | null>(null);
  const [receiptNeonSync, setReceiptNeonSync] = useState<{
    readonly state: 'idle' | 'syncing' | 'synced' | 'local' | 'error';
    readonly orderId?: string;
    readonly message: string | null;
  }>({ state: 'idle', message: null });
  const activeReceiptOrderIdRef = useRef<string | null>(null);
  const lastQuotesByOrderIdRef = useRef(new Map<string, CheckoutQuote>());
  const refreshSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [peerBusyId, setPeerBusyId] = useState<string | null>(null);
  const [peerStatusMessage, setPeerStatusMessage] = useState<string | null>(null);
  const [peerErrorMessage, setPeerErrorMessage] = useState<string | null>(null);
  const [lastFirewallReport, setLastFirewallReport] = useState<PeerFirewallReport | null>(null);

  useEffect(() => {
    let active = true;
    let disposeWebMcp: (() => void) | undefined;
    const runtime = runtimeRef.current!;
    const store = storeRef.current;

    runtime.slyData.set('paymentToken', 'tok_demo_sandbox_local_only');
    runtime.slyData.set('shippingAddress', '742 Evergreen Demo Blvd (sly_data)');
    runtime.slyData.set('customerEmail', 'judge-demo@agentifystore.example');

    async function bootstrap() {
      const [savedCart, savedOtari, savedKey, savedOrders, savedNonces, savedConsents, savedTraces] = await Promise.all([
        store.get<CartItem[]>(PERSISTENCE_KEYS.cart),
        store.get<OtariPublicConfig>(PERSISTENCE_KEYS.otariPublicConfig),
        store.get<string>(PERSISTENCE_KEYS.otariVirtualKeyLocalOnly),
        store.get<OrderReceipt[]>(PERSISTENCE_KEYS.orders),
        store.get<string[]>(PERSISTENCE_KEYS.usedNonces),
        store.get<PeerConsentGrant[]>(PERSISTENCE_KEYS.peerConsents),
        store.get<TraceRecord[]>(PERSISTENCE_KEYS.traces),
      ]);

      if (!active) return;
      if (savedOtari) {
        setOtariConfig(savedOtari);
        runtime.otari.updateConfig(savedOtari, savedKey ?? '');
      }
      if (savedKey) {
        runtime.slyData.set('otariApiKey', savedKey);
        setHasVirtualKey(true);
      }
      runtime.hydrate({
        ...(!cartDirtyBeforeHydrateRef.current && savedCart ? { cart: savedCart } : {}),
        ...(savedOrders ? { orders: savedOrders } : {}),
        ...(savedNonces ? { usedNonces: savedNonces } : {}),
        ...(savedConsents ? { consents: savedConsents } : {}),
        ...(savedTraces ? { traces: savedTraces } : {}),
      });

      try {
        const loaded = await runtime.loadFromOrigin();
        if (!active) return;
        setManifestVerified(
          loaded.manifestVerification.ok && loaded.linksVerification.ok ? 'verified' : 'failed',
        );
      } catch {
        if (!active) return;
        setManifestVerified('failed');
      }

      const mcp = await registerWebMcpTools(runtime, () => {
        if (active) {
          cartDirtyBeforeHydrateRef.current = true;
          void store.set(PERSISTENCE_KEYS.cart, runtime.getCart());
          setPendingApproval(runtime.getPendingApproval());
          bump();
        }
      });
      if (!active) {
        mcp.dispose();
        return;
      }
      disposeWebMcp = mcp.dispose;
      setWebMcpStatus(mcp);
      bump();
    }

    void bootstrap();
    return () => {
      active = false;
      disposeWebMcp?.();
    };
  }, [bump]);

  const runtime = runtimeRef.current!;
  const deferredQuery = useDeferredValue(filter.query ?? '');

  const products = useMemo(() => {
    void revision;
    const nextFilter: CatalogFilter = {
      query: deferredQuery,
      ...(filter.category !== undefined ? { category: filter.category } : {}),
      ...(filter.sort !== undefined ? { sort: filter.sort } : {}),
      ...(filter.maxPriceCents !== undefined ? { maxPriceCents: filter.maxPriceCents } : {}),
      ...(filter.bundleTag !== undefined ? { bundleTag: filter.bundleTag } : {}),
    };
    return runtime.searchProducts(nextFilter);
  }, [runtime, filter.category, filter.sort, filter.maxPriceCents, filter.bundleTag, deferredQuery, revision]);

  const comparedProducts = useMemo(() => {
    void revision;
    return runtime.compare(compareIds);
  }, [runtime, compareIds, revision]);

  const shippingQuotes = useMemo(() => {
    void revision;
    return runtime.getShippingQuotes();
  }, [runtime, revision]);

  const selectedShipping = useMemo(() => {
    void revision;
    return runtime.getSelectedShipping();
  }, [runtime, revision]);

  const negotiationHistory = useMemo(() => {
    void revision;
    return runtime.getNegotiationHistory();
  }, [runtime, revision]);

  const reliabilityScores = useMemo(() => {
    void revision;
    return runtime.getReliabilityScores();
  }, [runtime, revision]);

  const otariStats = useMemo(() => {
    void revision;
    return runtime.otari.getStats();
  }, [runtime, revision]);

  const traces = useMemo(() => {
    void revision;
    return runtime.getTraces();
  }, [runtime, revision]);

  const orders = useMemo(() => {
    void revision;
    const merged = new Map<string, OrderReceipt>();
    for (const order of neonOrders) {
      merged.set(order.orderId, order);
    }
    for (const order of runtime.getOrders()) {
      merged.set(order.orderId, order);
    }
    return [...merged.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [runtime, revision, neonOrders]);

  const refreshNeonLedger = useCallback(async () => {
    refreshSeqRef.current += 1;
    const seq = refreshSeqRef.current;
    setNeonSyncing(true);
    setNeonStatus((prev) => (prev.state === 'idle' ? { state: 'loading' } : prev));
    try {
      const [health, remote] = await Promise.all([fetchNeonHealth(), fetchNeonOrders(20)]);
      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      if (health.state === 'connected' && remote.state === 'connected') {
        setNeonStatus(health);
        setNeonOrders(remote.orders);
        setNeonSyncedIds(new Set(remote.orders.map((order) => order.orderId)));
        setNeonNotice(null);
      } else if (health.state === 'connected' && remote.state === 'error') {
        setNeonStatus({ state: 'error', message: remote.message ?? 'Failed to load Neon orders.' });
        setNeonNotice(remote.message ?? 'Failed to load Neon orders.');
      } else {
        setNeonStatus(health);
        if (remote.state === 'connected') {
          setNeonOrders(remote.orders);
          setNeonSyncedIds(new Set(remote.orders.map((order) => order.orderId)));
        }
        setNeonNotice(remote.message ?? health.message ?? null);
      }
    } finally {
      if (mountedRef.current && seq === refreshSeqRef.current) {
        setNeonSyncing(false);
      }
    }
  }, []);

  const clearCompletedReceipt = useCallback(() => {
    activeReceiptOrderIdRef.current = null;
    setCompletedReceipt(null);
    setReceiptNeonSync({ state: 'idle', message: null });
  }, []);

  const clearTraces = useCallback(() => {
    runtime.clearTraces();
    void storeRef.current.delete(PERSISTENCE_KEYS.traces);
    bump();
  }, [runtime, bump]);

  const totals = useMemo(() => {
    void revision;
    return runtime.getCartTotals();
  }, [runtime, revision]);

  const peers: readonly PeerLinkDescriptor[] = useMemo(() => {
    void revision;
    return runtime.peers.listPeers();
  }, [runtime, revision]);

  const consentsMap = useMemo(() => {
    void revision;
    const map = new Map<string, PeerConsentGrant>();
    for (const c of runtime.peers.listConsents()) {
      map.set(c.peerId, c);
    }
    return map;
  }, [runtime, revision]);

  const verificationsMap = useMemo(() => {
    void revision;
    const map = new Map<string, ManifestVerificationResult>();
    for (const p of runtime.peers.listPeers()) {
      const v = runtime.peers.getVerification(p.id);
      if (v) map.set(p.id, v);
    }
    return map;
  }, [runtime, revision]);

  const addToCart = useCallback(
    (productId: string, quantity = 1) => {
      cartDirtyBeforeHydrateRef.current = true;
      const result = runtime.addToCart(productId, quantity);
      void storeRef.current.set(PERSISTENCE_KEYS.cart, runtime.getCart());
      bump();
      return {
        clamped: result.clamped,
        ...(result.error !== undefined ? { error: result.error } : {}),
      };
    },
    [runtime, bump],
  );

  const setCartQuantity = useCallback(
    (productId: ProductId, quantity: number) => {
      cartDirtyBeforeHydrateRef.current = true;
      runtime.setCartQuantity(productId, quantity);
      void storeRef.current.set(PERSISTENCE_KEYS.cart, runtime.getCart());
      bump();
    },
    [runtime, bump],
  );

  const removeFromCart = useCallback(
    (productId: ProductId) => {
      cartDirtyBeforeHydrateRef.current = true;
      runtime.removeFromCart(productId);
      void storeRef.current.set(PERSISTENCE_KEYS.cart, runtime.getCart());
      bump();
    },
    [runtime, bump],
  );

  const toggleCompare = useCallback((productId: string) => {
    setCompareIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : prev.length >= 4
          ? [...prev.slice(1), productId]
          : [...prev, productId],
    );
  }, []);

  const negotiate = useCallback(
    (requestedDiscountPct: number) => {
      const res = runtime.negotiate({ requestedDiscountPct, reason: 'studio bundle request' });
      msgSeqRef.current += 1;
      setMessages((prev) => [
        ...prev,
        {
          id: `neg-${msgSeqRef.current}`,
          role: 'assistant',
          text: res.rationale,
          mode: 'deterministic_fastpath',
          agentHops: ['store_concierge', 'negotiation_agent'],
          tokens: 0,
          latencyMs: 1,
        },
      ]);
      bump();
    },
    [runtime, bump],
  );

  const sendPrompt = useCallback(
    async (prompt: string) => {
      setConciergeBusy(true);
      msgSeqRef.current += 1;
      setMessages((prev) => [...prev, { id: `u-${msgSeqRef.current}`, role: 'user', text: prompt }]);
      try {
        const turn = await runtime.runPrompt(prompt);
        setMessages((prev) => [
          ...prev,
          {
            id: turn.trace.traceId,
            role: 'assistant',
            text: turn.reply,
            mode: turn.mode,
            agentHops: turn.agentHops,
            tokens: turn.trace.tokens,
            latencyMs: turn.trace.totalLatencyMs,
            requiresApproval: Boolean(turn.pendingApproval),
            ...(turn.guardrailTriggered !== undefined ? { guardrailTriggered: turn.guardrailTriggered } : {}),
          },
        ]);
        if (turn.pendingApproval) {
          setPendingApproval(turn.pendingApproval);
          setApprovalError(null);
        }
        const report = runtime.peers.getLastFirewallReport();
        if (report) setLastFirewallReport(report);
      } catch (error) {
        const errorText = error instanceof Error ? error.message : 'Agent request failed';
        msgSeqRef.current += 1;
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${msgSeqRef.current}`,
            role: 'assistant',
            text: `Request failed: ${errorText}`,
            agentHops: ['store_concierge'],
          },
        ]);
      } finally {
        void storeRef.current.set(PERSISTENCE_KEYS.traces, runtime.getTraces());
        void storeRef.current.set(PERSISTENCE_KEYS.cart, runtime.getCart());
        bump();
        setConciergeBusy(false);
      }
    },
    [runtime, bump],
  );

  const openApprovalGate = useCallback(async () => {
    try {
      const request = await runtime.prepareCheckoutApproval();
      setPendingApproval(request);
      setApprovalError(null);
      bump();
    } catch (error) {
      setApprovalError(error instanceof Error ? error.message : 'Unable to build checkout quote');
    }
  }, [runtime, bump]);

  const approveAndSignCheckout = useCallback(
    async (paymentMethodLabel: string) => {
      if (!pendingApproval) return;
      setSigningApproval(true);
      setApprovalError(null);
      try {
        const bundle = await createUserApprovalMandates(pendingApproval.quote, paymentMethodLabel);
        const result = await runtime.approveAndFinalizeCheckout(pendingApproval.quote, bundle);
        if (!result.ok) {
          setApprovalError(`${result.code}: ${result.message}`);
          return;
        }
        setPendingApproval(null);
        setCompletedReceipt(result.receipt);
        void storeRef.current.set(PERSISTENCE_KEYS.orders, runtime.getOrders());
        void storeRef.current.set(PERSISTENCE_KEYS.usedNonces, runtime.getUsedNonces());
        void storeRef.current.set(PERSISTENCE_KEYS.cart, runtime.getCart());
        bump();

        const quoteSnapshot = pendingApproval.quote;
        const receiptSnapshot = result.receipt;
        activeReceiptOrderIdRef.current = receiptSnapshot.orderId;
        lastQuotesByOrderIdRef.current.set(receiptSnapshot.orderId, quoteSnapshot);
        setReceiptNeonSync({
          state: 'syncing',
          orderId: receiptSnapshot.orderId,
          message: 'Verifying & recording in Neon Postgres…',
        });
        void syncOrderToNeon(quoteSnapshot, receiptSnapshot).then((sync) => {
          if (!mountedRef.current) return;
          if (sync.ok) {
            const persisted = sync.receipt ?? receiptSnapshot;
            setNeonSyncedIds((prev) => {
              if (prev.has(persisted.orderId)) return prev;
              const next = new Set(prev);
              next.add(persisted.orderId);
              return next;
            });
            setNeonOrders((prev) =>
              prev.some((o) => o.orderId === persisted.orderId) ? prev : [persisted, ...prev],
            );
            if (activeReceiptOrderIdRef.current === receiptSnapshot.orderId) {
              setReceiptNeonSync({
                state: 'synced',
                orderId: receiptSnapshot.orderId,
                message: `Verified & persisted in Neon Postgres 18 (${persisted.orderId})`,
              });
            }
            setNeonNotice(`Order ${persisted.orderId} verified & persisted to Neon Postgres.`);
            void refreshNeonLedger();
          } else if (sync.state !== 'offline' && sync.state !== 'unconfigured') {
            if (activeReceiptOrderIdRef.current === receiptSnapshot.orderId) {
              setReceiptNeonSync({
                state: 'error',
                orderId: receiptSnapshot.orderId,
                message: sync.message ?? 'Order saved locally; Neon sync failed.',
              });
            }
            setNeonNotice(sync.message ?? 'Order saved locally; Neon sync failed.');
          } else {
            if (activeReceiptOrderIdRef.current === receiptSnapshot.orderId) {
              setReceiptNeonSync({
                state: 'local',
                orderId: receiptSnapshot.orderId,
                message: 'Saved in local IndexedDB ledger.',
              });
            }
            setNeonNotice(null);
          }
        });
      } catch (error) {
        setApprovalError(error instanceof Error ? error.message : 'Signing failed');
      } finally {
        setSigningApproval(false);
      }
    },
    [pendingApproval, runtime, bump, refreshNeonLedger],
  );

  const verifyReceiptReplayGuard = useCallback(
    async (receipt: OrderReceipt): Promise<{ blocked: boolean; detail: string }> => {
      const quote = lastQuotesByOrderIdRef.current.get(receipt.orderId);
      if (!quote) {
        return { blocked: false, detail: 'Quote context unavailable for this session.' };
      }
      const localCheck = await verifyApprovalMandates(
        quote,
        receipt.mandateBundle,
        new Set(runtime.getUsedNonces()),
      );
      if (localCheck.ok || localCheck.code !== 'REPLAYED_NONCE') {
        return { blocked: false, detail: `Unexpected local replay result: ${localCheck.ok ? 'allowed' : localCheck.code}` };
      }
      if (!neonSyncedIds.has(receipt.orderId)) {
        return {
          blocked: true,
          detail: 'Local ECDSA nonce replay rejected (REPLAYED_NONCE).',
        };
      }
      const remoteRes = await syncOrderToNeon(quote, receipt);
      if (remoteRes.state === 'conflict') {
        return {
          blocked: true,
          detail: 'Local REPLAYED_NONCE + Neon Postgres 409 REPLAYED_NONCE verified.',
        };
      }
      return {
        blocked: true,
        detail: `Local REPLAYED_NONCE verified (remote check: ${remoteRes.state}).`,
      };
    },
    [runtime, neonSyncedIds],
  );

  const declineApproval = useCallback(() => {
    runtime.declinePendingApproval();
    setPendingApproval(null);
    setApprovalError(null);
    bump();
  }, [runtime, bump]);

  const grantPeerConsent = useCallback(
    async (peerId: string) => {
      setPeerBusyId(peerId);
      setPeerErrorMessage(null);
      setPeerStatusMessage(null);
      try {
        await runtime.peers.grantConsent(peerId);
        void storeRef.current.set(PERSISTENCE_KEYS.peerConsents, runtime.peers.listConsents());
        setPeerStatusMessage(`Ed25519 signature verified and consent granted for ${peerId}.`);
        bump();
      } catch (error) {
        setPeerErrorMessage(error instanceof Error ? error.message : 'Peer consent failed');
      } finally {
        setPeerBusyId(null);
      }
    },
    [runtime, bump],
  );

  const revokePeerConsent = useCallback(
    (peerId: string) => {
      runtime.peers.revokeConsent(peerId);
      void storeRef.current.set(PERSISTENCE_KEYS.peerConsents, runtime.peers.listConsents());
      setPeerStatusMessage(`Revoked consent for ${peerId}.`);
      bump();
    },
    [runtime, bump],
  );

  const testPeer = useCallback(
    async (peerId: string) => {
      setPeerBusyId(peerId);
      setPeerErrorMessage(null);
      setPeerStatusMessage(null);
      try {
        if (peerId === 'swiftship_logistics') {
          const quotes = await runtime.fetchPeerShippingQuotes();
          setPeerStatusMessage(
            `SwiftShip returned ${quotes.length - 1} carbon-tracked shipping options (available in Cart).`,
          );
        } else if (peerId === 'veritrust_reviews') {
          const scores = await runtime.fetchPeerReliabilityScores(PUBLIC_CATALOG.map((p) => p.id));
          setPeerStatusMessage(
            `VeriTrust verified ${Object.keys(scores).length} hardware reliability badges on storefront cards.`,
          );
        } else {
          const targetPeer = runtime.peers.listPeers().find((p) => p.id === peerId);
          const cap = targetPeer?.capabilities[0];
          if (!targetPeer || !cap || !targetPeer.data_url) {
            throw new Error(`Peer ${peerId} exposes no executable capability or data endpoint.`);
          }
          await runtime.peers.invokeCapability(peerId, cap, {}, runtime.slyData);
          setPeerStatusMessage(`Invoked ${cap} on ${targetPeer.name} with sly_data stripped.`);
        }
        setLastFirewallReport(runtime.peers.getLastFirewallReport());
        bump();
      } catch (error) {
        setPeerErrorMessage(error instanceof Error ? error.message : 'Peer capability call failed');
      } finally {
        setPeerBusyId(null);
      }
    },
    [runtime, bump],
  );

  const addCustomPeer = useCallback(
    async (url: string) => {
      setPeerErrorMessage(null);
      setPeerStatusMessage(null);
      try {
        const res = await runtime.peers.addCustomPeer(url);
        setPeerStatusMessage(
          `Loaded custom peer "${res.peer.name}" — signature ${res.verification.ok ? 'verified' : 'unverified'}.`,
        );
        bump();
      } catch (error) {
        setPeerErrorMessage(error instanceof Error ? error.message : 'Unable to load peer manifest');
      }
    },
    [runtime, bump],
  );

  const saveOtariConfig = useCallback(
    (nextConfig: OtariPublicConfig, virtualKey?: string) => {
      setOtariConfig(nextConfig);
      runtime.otari.updateConfig(nextConfig, virtualKey);
      void storeRef.current.set(PERSISTENCE_KEYS.otariPublicConfig, nextConfig);
      if (virtualKey !== undefined) {
        runtime.slyData.set('otariApiKey', virtualKey);
        void storeRef.current.set(PERSISTENCE_KEYS.otariVirtualKeyLocalOnly, virtualKey);
        setHasVirtualKey(virtualKey.length > 0);
      }
      setOtariTestStatus('Configuration saved locally.');
      bump();
    },
    [runtime, bump],
  );

  const clearOtariKey = useCallback(() => {
    const resetConfig: OtariPublicConfig = { ...otariConfig, preset: 'local_deterministic' };
    runtime.slyData.delete('otariApiKey');
    runtime.otari.updateConfig(resetConfig, '');
    setOtariConfig(resetConfig);
    setHasVirtualKey(false);
    void storeRef.current.set(PERSISTENCE_KEYS.otariPublicConfig, resetConfig);
    void storeRef.current.delete(PERSISTENCE_KEYS.otariVirtualKeyLocalOnly);
    setOtariTestStatus('Stored key wiped from browser storage.');
    bump();
  }, [runtime, otariConfig, bump]);

  const testOtariConnection = useCallback(async () => {
    setTestingOtari(true);
    setOtariTestStatus(null);
    try {
      const res = await runtime.otari.testConnection(runtime.slyData);
      setOtariTestStatus(`Connected to ${res.metrics.model} in ${res.metrics.latencyMs}ms.`);
      bump();
    } catch (error) {
      setOtariTestStatus(error instanceof Error ? error.message : 'Connection failed');
    } finally {
      setTestingOtari(false);
    }
  }, [runtime, bump]);

  const selectShippingOption = useCallback(
    (optionId: string) => {
      runtime.selectShippingOption(optionId);
      bump();
    },
    [runtime, bump],
  );

  return {
    products,
    totalCatalogCount: PUBLIC_CATALOG.length,
    comparedProducts,
    filter,
    setFilter,
    compareIds,
    toggleCompare,
    totals,
    shippingQuotes,
    selectedShipping,
    selectShippingOption,
    negotiationHistory,
    reliabilityScores,
    messages,
    conciergeBusy,
    sendPrompt,
    negotiate,
    addToCart,
    setCartQuantity,
    removeFromCart,
    manifestVerified,
    webMcpStatus,
    pendingApproval,
    completedReceipt,
    signingApproval,
    approvalError,
    openApprovalGate,
    approveAndSignCheckout,
    declineApproval,
    clearCompletedReceipt,
    peers,
    consentsMap,
    verificationsMap,
    lastFirewallReport,
    peerBusyId,
    peerStatusMessage,
    peerErrorMessage,
    grantPeerConsent,
    revokePeerConsent,
    testPeer,
    addCustomPeer,
    otariConfig,
    hasVirtualKey,
    otariStats,
    otariTestStatus,
    testingOtari,
    saveOtariConfig,
    clearOtariKey,
    testOtariConnection,
    traces,
    orders,
    clearTraces,
    neonStatus,
    neonSyncedIds,
    neonSyncing,
    neonNotice,
    receiptNeonSync,
    verifyReceiptReplayGuard,
    refreshNeonLedger,
  };
}
