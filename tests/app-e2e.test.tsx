import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App } from '../src/App';

const PUBLIC_DIR = resolve(import.meta.dirname, '../public');

function createStaticFetchMock() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input).replace(/^https?:\/\/[^/]+/, '');
    const normalized = url.startsWith('/') ? url.slice(1) : url;
    try {
      const content = readFileSync(resolve(PUBLIC_DIR, normalized), 'utf-8');
      return new Response(content, {
        status: 200,
        headers: {
          'Content-Type': normalized.endsWith('.hocon') ? 'text/plain' : 'application/json',
        },
      });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

describe('AgentifyStore end-to-end UI flow', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = createStaticFetchMock() as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('completes discovery -> agent bundle & negotiate -> AP2 approval gate -> signed order receipt', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Ed25519 Verified')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Assemble a creator desk kit under \$650/i }));
    await waitFor(() => {
      expect(screen.getByText(/Assembled a/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Checkout$/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /Human approval gate for AP2 checkout/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Sign AP2 Mandate & Complete Order/i }));
    await waitFor(() => {
      expect(screen.getByText(/Order Confirmed & AP2 Verified/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Both ECDSA P-256 AP2 mandates verified deterministically/i)).toBeInTheDocument();
  });

  it('navigates peer consent, protocol verification, and Otari configuration tabs', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Ed25519 Verified')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Peer Networks/i }));
    expect(await screen.findByText('SwiftShip Carbon Logistics')).toBeInTheDocument();
    const consentButtons = screen.getAllByRole('button', { name: /Verify Signature & Grant Consent/i });
    await user.click(consentButtons[0]!);
    await waitFor(() => {
      expect(screen.getByText(/consent granted for swiftship_logistics/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Run get_shipping_quotes/i }));
    await waitFor(() => {
      expect(screen.getByText(/Stripped Keys/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Protocols & Trust/i }));
    await waitFor(() => {
      expect(screen.getByText(/7\/7/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Simulate Tamper/i }));
    await waitFor(() => {
      expect(screen.getByText(/6\/7/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Otari & Traces/i }));
    expect(await screen.findByText(/Otari Control Plane & Traces/i)).toBeInTheDocument();
  });

  it('supports prompt-injection walkthrough block, product quick-view, conformance auditor, and store generator', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Ed25519 Verified')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Block Injection/i }));
    await waitFor(() => {
      expect(screen.getByText(/Blocked by PG-/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /View specifications for NeuroNode Edge X4 Compute Kit/i }));
    expect(await screen.findByRole('dialog', { name: /Product details for NeuroNode Edge X4 Compute Kit/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Close product details/i }));

    await user.click(screen.getByRole('button', { name: /Protocols & Trust/i }));
    await waitFor(() => {
      expect(screen.getByText(/OAW 0\.3 Conformance Auditor/i)).toBeInTheDocument();
      expect(screen.getByText(/Stage 1 PASS/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Store Generator/i }));
    await user.click(await screen.findByRole('button', { name: /Generate & Ed25519-Sign Kit/i }));
    await waitFor(() => {
      expect(screen.getByText(/Ed25519 Self-Verified/i)).toBeInTheDocument();
    });
  });
});
