function be(e, t) {
  return e === t ? 0 : e < t ? -1 : 1;
}
function Z(e, t) {
  if (e === null) return "null";
  switch (typeof e) {
    case "boolean":
      return e ? "true" : "false";
    case "number":
      if (!Number.isFinite(e)) throw new TypeError(`RFC 8785 JCS cannot serialize non-finite number: ${String(e)}`);
      return Object.is(e, -0) ? "0" : JSON.stringify(e);
    case "string":
      return JSON.stringify(e);
    case "object":
      if (t.has(e)) throw new TypeError("RFC 8785 JCS cannot serialize circular structures");
      t.add(e);
      try {
        if (Array.isArray(e)) return `[${e.map((o) => o === void 0 || typeof o == "function" || typeof o == "symbol" ? "null" : Z(o, t)).join(",")}]`;
        const n = e, r = Object.keys(n).sort(be), s = [];
        for (const o of r) {
          const i = n[o];
          i === void 0 || typeof i == "function" || typeof i == "symbol" || s.push(`${JSON.stringify(o)}:${Z(i, t)}`);
        }
        return `{${s.join(",")}}`;
      } finally {
        t.delete(e);
      }
    default:
      throw new TypeError(`RFC 8785 JCS cannot serialize value of type ${typeof e}`);
  }
}
function $(e) {
  return Z(e, /* @__PURE__ */ new Set());
}
var Se = new TextEncoder(), Ae = new TextDecoder();
function O(e) {
  const t = Se.encode(e), n = new ArrayBuffer(t.byteLength), r = new Uint8Array(n);
  return r.set(t), r;
}
function K(e) {
  let t = "";
  for (let n = 0; n < e.byteLength; n += 1) t += String.fromCharCode(e[n] ?? 0);
  return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function q(e) {
  let t = "";
  for (let n = 0; n < e.byteLength; n += 1) t += (e[n] ?? 0).toString(16).padStart(2, "0");
  return t;
}
function U(e) {
  if (!/^[A-Za-z0-9_-]*$/.test(e)) throw new Error("Invalid base64url character");
  const t = e.replace(/-/g, "+").replace(/_/g, "/"), n = (4 - t.length % 4) % 4, r = t + "=".repeat(n), s = atob(r), o = new ArrayBuffer(s.length), i = new Uint8Array(o);
  for (let a = 0; a < s.length; a += 1) i[a] = s.charCodeAt(a);
  return i;
}
async function x(e) {
  const t = typeof e == "string" ? O(e) : (() => {
    const r = new ArrayBuffer(e.byteLength), s = new Uint8Array(r);
    return s.set(e), s;
  })(), n = await globalThis.crypto.subtle.digest("SHA-256", t);
  return q(new Uint8Array(n));
}
function ve(e) {
  if (typeof e != "object" || e === null) throw new Error("Invalid Ed25519 JWK: expected object");
  const t = e;
  if (t.kty !== "OKP" || t.crv !== "Ed25519" || typeof t.x != "string") throw new Error("Invalid Ed25519 public JWK fields");
  if (typeof t.kid != "string" || t.kid.length === 0) throw new Error("Ed25519 JWK requires a non-empty kid");
  return {
    kty: "OKP",
    crv: "Ed25519",
    x: t.x,
    kid: t.kid,
    use: "sig",
    alg: "EdDSA"
  };
}
async function _e(e) {
  return globalThis.crypto.subtle.importKey("jwk", {
    kty: e.kty,
    crv: e.crv,
    x: e.x,
    ext: !0
  }, { name: "Ed25519" }, !1, ["verify"]);
}
function De(e) {
  const t = {};
  for (const [n, r] of Object.entries(e))
    n !== "signatures" && (t[n] = r);
  return t;
}
function Pe(e) {
  try {
    const t = JSON.parse(Ae.decode(U(e)));
    if (typeof t != "object" || t === null) return null;
    const n = t;
    return n.alg !== "EdDSA" || n.typ !== "JWS" || n.canon !== "jcs-rfc8785" || typeof n.kid != "string" || typeof n.iat != "string" ? null : {
      alg: "EdDSA",
      kid: n.kid,
      typ: "JWS",
      canon: "jcs-rfc8785",
      iat: n.iat
    };
  } catch {
    return null;
  }
}
function Te(e) {
  const t = e.signatures;
  if (!Array.isArray(t) || t.length === 0) return null;
  const n = t[0];
  if (typeof n != "object" || n === null) return null;
  const r = n;
  return typeof r.protected != "string" || typeof r.signature != "string" ? null : {
    protected: r.protected,
    signature: r.signature
  };
}
async function ee(e, t) {
  if (typeof e != "object" || e === null || Array.isArray(e)) return {
    ok: !1,
    reason: "Manifest is not a JSON object"
  };
  const n = e, r = Te(n);
  if (!r) return {
    ok: !1,
    reason: "Missing JWS signatures array"
  };
  const s = Pe(r.protected);
  if (!s) return {
    ok: !1,
    reason: "Invalid or unsupported JWS protected header"
  };
  if (!t || !Array.isArray(t.keys)) return {
    ok: !1,
    kid: s.kid,
    alg: s.alg,
    reason: "Invalid JWKS document"
  };
  const o = t.keys.find((i) => i.kid === s.kid);
  if (!o) return {
    ok: !1,
    kid: s.kid,
    alg: s.alg,
    reason: `Unknown key id '${s.kid}' in JWKS`
  };
  try {
    const i = ve(o), a = De(n), c = $(a), d = K(O(c)), y = O(`${r.protected}.${d}`), p = U(r.signature), u = await _e(i), g = await globalThis.crypto.subtle.verify({ name: "Ed25519" }, u, p, y), l = await x(c);
    return g ? {
      ok: !0,
      kid: s.kid,
      alg: s.alg,
      payloadSha256: l
    } : {
      ok: !1,
      kid: s.kid,
      alg: s.alg,
      payloadSha256: l,
      reason: "Ed25519 signature verification failed"
    };
  } catch (i) {
    return {
      ok: !1,
      kid: s.kid,
      alg: s.alg,
      reason: i instanceof Error ? i.message : "Unexpected signature verification error"
    };
  }
}
var Ie = "1.0.0";
var Me = "2026-12-20T00:00:00Z", Ee = [
  {
    id: "prod_edge_node_x4",
    sku: "AFS-EN-X400",
    name: "NeuroNode Edge X4 Compute Kit",
    category: "compute",
    tagline: "Silent 64 TOPS desk node tuned for local agent runtimes",
    description: "Fanless aluminum edge workstation with 32 GB unified memory, dual 2.5 GbE ports, and hardware TPM 2.0 for signed local tool execution and Otari self-hosting.",
    priceCents: 34900,
    minFloorCents: 29600,
    stock: 14,
    weightGrams: 920,
    bundleTags: [
      "creator-desk",
      "edge-ai",
      "otari-host"
    ],
    specs: {
      NPU: "64 TOPS INT8",
      Memory: "32 GB LPDDR5X",
      Power: "18 W USB-PD",
      Security: "TPM 2.0 / Ed25519"
    },
    artworkVariant: "compute-cube"
  },
  {
    id: "prod_edge_mini_s2",
    sku: "AFS-EN-S200",
    name: "MicroSan Pocket Node S2",
    category: "compute",
    tagline: "Palm-sized NPU gateway for portable MCP servers",
    description: "Pocketable aluminum compute bridge with 16 GB RAM, 512 GB NVMe storage, and Wi-Fi 7. Pre-flashed with a minimal container runtime for home lab agents.",
    priceCents: 19900,
    minFloorCents: 16900,
    stock: 28,
    weightGrams: 310,
    bundleTags: [
      "edge-ai",
      "portable",
      "otari-host"
    ],
    specs: {
      NPU: "28 TOPS INT8",
      Memory: "16 GB LPDDR5",
      Storage: "512 GB NVMe",
      Ports: "2x USB4, 1x 2.5GbE"
    },
    artworkVariant: "pocket-node"
  },
  {
    id: "prod_array_mic_m1",
    sku: "AFS-AU-M100",
    name: "PulseArray Beamforming Desk Mic",
    category: "audio",
    tagline: "Four-capsule voice front-end with hardware mute latch",
    description: "Low-latency USB-C beamforming microphone engineered for hands-free agent conversations. Physical relay disconnects capsule power with an amber indicator.",
    priceCents: 12900,
    minFloorCents: 10800,
    stock: 22,
    weightGrams: 440,
    bundleTags: [
      "creator-desk",
      "voice",
      "studio"
    ],
    specs: {
      Capsules: "4x MEMS Cardioid",
      "Sample Rate": "48 kHz / 24-bit",
      Mute: "Physical Relay",
      Mount: "1/4-20 + Weighted Base"
    },
    artworkVariant: "beam-mic"
  },
  {
    id: "prod_studio_dac_h2",
    sku: "AFS-AU-H200",
    name: "ClearCue Studio Monitor DAC",
    category: "audio",
    tagline: "Balanced desk DAC with instant voice-ducking dial",
    description: "CNC-anodized DAC and headphone amplifier with dual-output switching and tactile rotary detent for live audio monitoring during voice sessions.",
    priceCents: 15900,
    minFloorCents: 13500,
    stock: 17,
    weightGrams: 510,
    bundleTags: ["creator-desk", "studio"],
    specs: {
      SNR: "124 dB A-weighted",
      Outputs: "4.4 mm Bal / 6.35 mm",
      Input: "USB-C Class 2",
      Chassis: "Milled 6061 Aluminum"
    },
    artworkVariant: "studio-dac"
  },
  {
    id: "prod_eink_deck_d1",
    sku: "AFS-IN-D100",
    name: "GlyphPad E-Ink Agent Console",
    category: "input",
    tagline: "Glare-free 7-inch status slate with 6 hardware approve keys",
    description: "Reflective monochrome E-Ink desk companion that surfaces pending approvals, budget caps, and active agent hops with zero blue-light distraction.",
    priceCents: 17900,
    minFloorCents: 15200,
    stock: 12,
    weightGrams: 380,
    bundleTags: [
      "creator-desk",
      "security",
      "studio"
    ],
    specs: {
      Display: "7.0 in 300 PPI E-Ink",
      Keys: "6x Hot-Swap Tactile",
      Battery: "30-day Standby",
      Link: "USB-C / BLE 5.4"
    },
    artworkVariant: "eink-console"
  },
  {
    id: "prod_split_mech_k7",
    sku: "AFS-IN-K700",
    name: "KeyBridge 75 Low-Profile Mechanical",
    category: "input",
    tagline: "Silent tactile board with dedicated mandate-sign chord",
    description: "Gasket-mounted 75% mechanical keyboard featuring PBT keycaps, programmable QMK firmware, and a recessed side key dedicated to human confirmation prompts.",
    priceCents: 14900,
    minFloorCents: 12600,
    stock: 19,
    weightGrams: 780,
    bundleTags: ["creator-desk", "studio"],
    specs: {
      Layout: "75% ANSI (84 keys)",
      Switches: "Tactile Silent 45g",
      Firmware: "QMK / VIA Open",
      Connection: "USB-C / 2.4 GHz"
    },
    artworkVariant: "mech-board"
  },
  {
    id: "prod_fido_key_p2",
    sku: "AFS-SE-P200",
    name: "VaultSig AP2 Hardware Signer",
    category: "security",
    tagline: "FIDO2 + Ed25519 authenticator for checkout mandates",
    description: "Waterproof USB-C and NFC security key engineered to sign AP2 Checkout and Payment Mandates locally with a required capacitive human touch.",
    priceCents: 6900,
    minFloorCents: 5800,
    stock: 45,
    weightGrams: 18,
    bundleTags: [
      "security",
      "portable",
      "edge-ai"
    ],
    specs: {
      Algorithms: "Ed25519, ES256, FIDO2",
      Interface: "USB-C + NFC",
      Rating: "IP68 Sealed",
      Verification: "Touch Presence"
    },
    artworkVariant: "fido-key"
  },
  {
    id: "prod_privacy_cam_v1",
    sku: "AFS-SE-V100",
    name: "ShutterLock 4K Desk Camera",
    category: "security",
    tagline: "Auto-sliding steel privacy leaf with onboard person blur",
    description: "Precision 4K webcam featuring a motorized anodized shutter synced to active microphone/camera grants and on-sensor HDR processing.",
    priceCents: 13900,
    minFloorCents: 11800,
    stock: 15,
    weightGrams: 240,
    bundleTags: [
      "creator-desk",
      "security",
      "studio"
    ],
    specs: {
      Sensor: "1/1.5 in CMOS 4K30",
      Shutter: "Motorized Steel Leaf",
      FOV: "82 deg Low-Distortion",
      Mount: "Magnetic Clamp"
    },
    artworkVariant: "privacy-cam"
  },
  {
    id: "prod_dock_tb5_c1",
    sku: "AFS-AC-C100",
    name: "LinkHub 140W Desk Power Dock",
    category: "power",
    tagline: "Single-cable Thunderbolt 5 hub with per-port watt meter",
    description: "Consolidate compute nodes, audio, and displays with 140 W EPR charging and live telemetry exposed over USB HID for local power-budget agents.",
    priceCents: 21900,
    minFloorCents: 18600,
    stock: 11,
    weightGrams: 680,
    bundleTags: [
      "creator-desk",
      "edge-ai",
      "otari-host"
    ],
    specs: {
      "Power Delivery": "140 W Host + 3x 30 W",
      Bandwidth: "120 Gbps Asymmetric",
      Ethernet: "2.5 GbE RJ45",
      Telemetry: "HID Wattage Stream"
    },
    artworkVariant: "power-dock"
  },
  {
    id: "prod_ups_pack_b3",
    sku: "AFS-AC-B300",
    name: "HoldFast LiFePO4 Mini UPS",
    category: "power",
    tagline: "3-hour silent failover battery for edge gateways",
    description: "Zero-transfer-time DC backup pack keeping NeuroNode routers and home Otari gateways online through brownouts and ISP resets.",
    priceCents: 9900,
    minFloorCents: 8400,
    stock: 21,
    weightGrams: 1150,
    bundleTags: ["edge-ai", "otari-host"],
    specs: {
      Chemistry: "LiFePO4 96 Wh",
      Cycles: "3000+ to 80%",
      Switchover: "0 ms Inline DC",
      Outputs: "USB-C PD 100 W / 12 V"
    },
    artworkVariant: "mini-ups"
  },
  {
    id: "prod_braid_kit_w1",
    sku: "AFS-AC-W100",
    name: "SignalWeave USB4 Braided Loom",
    category: "accessories",
    tagline: "Three color-coded 240 W cables with magnetic desk anchors",
    description: "Shielded 40 Gbps data cables wrapped in aramid-reinforced jacket with anodized strain reliefs and reusable magnetic cable combs.",
    priceCents: 4900,
    minFloorCents: 3900,
    stock: 60,
    weightGrams: 190,
    bundleTags: [
      "creator-desk",
      "portable",
      "studio"
    ],
    specs: {
      Lengths: "0.5 m, 1.0 m, 1.8 m",
      Power: "240 W EPR Certified",
      Data: "40 Gbps USB4 Gen 3",
      Anchors: "3x Silicone/Mag"
    },
    artworkVariant: "cable-loom"
  },
  {
    id: "prod_acoustic_tile_a6",
    sku: "AFS-ST-A600",
    name: "QuietFrame Acoustic Desk Divider",
    category: "accessories",
    tagline: "Recycled felt baffle reducing desk echo for voice agents",
    description: "Freestanding clamp-free acoustic wing crafted from 60% recycled PET felt. Cuts desktop reflections so beamforming mics stay crisp in open offices.",
    priceCents: 7900,
    minFloorCents: 6500,
    stock: 26,
    weightGrams: 1020,
    bundleTags: [
      "voice",
      "studio",
      "creator-desk"
    ],
    specs: {
      "NRC Rating": "0.80 @ 1 kHz",
      Dimensions: "60 x 36 x 2.4 cm",
      Material: "Recycled PET Felt",
      Finish: "Slate / Emerald Edge"
    },
    artworkVariant: "acoustic-panel"
  }
], Ne = {
  schemaVersion: Ie,
  currency: "USD",
  updatedAt: Me,
  products: Ee
};
function Oe(e) {
  return /^prod_[a-z0-9_]+$/.test(e);
}
function xe(e) {
  return /^AFS-[A-Z]{2}-[A-Z0-9]{4}$/.test(e);
}
function $e(e) {
  if (!/^ord_[a-zA-Z0-9_-]+$/.test(e)) throw new Error(`Invalid OrderId: '${e}'`);
  return e;
}
function Fe(e) {
  if (!/^mnd_[a-zA-Z0-9_-]+$/.test(e)) throw new Error(`Invalid MandateId: '${e}'`);
  return e;
}
function Re(e) {
  if (!/^[a-f0-9]{64}$/.test(e)) throw new Error(`Invalid QuoteHash: '${e}'`);
  return e;
}
function je(e) {
  if (e.trim().length === 0) throw new Error("TraceId cannot be empty");
  return e;
}
function _(e) {
  const t = e < 0 ? "-" : "", n = Math.abs(Math.round(e)), r = Math.floor(n / 100), s = n % 100;
  return `${t}$${r.toLocaleString("en-US")}.${s.toString().padStart(2, "0")}`;
}
var Ue = /* @__PURE__ */ new Set([
  "compute",
  "audio",
  "input",
  "security",
  "power",
  "accessories"
]), Le = /* @__PURE__ */ new Set([
  "compute-cube",
  "pocket-node",
  "beam-mic",
  "studio-dac",
  "eink-console",
  "mech-board",
  "fido-key",
  "privacy-cam",
  "power-dock",
  "mini-ups",
  "cable-loom",
  "acoustic-panel"
]);
function He(e) {
  if (!Ue.has(e)) throw new Error(`Unknown product category '${e}'`);
  return e;
}
function Be(e) {
  if (!Le.has(e)) throw new Error(`Unknown artwork variant '${e}'`);
  return e;
}
function Ve() {
  return Ne.products.map((e) => {
    if (!Oe(e.id)) throw new Error(`Invalid catalog product id '${e.id}'`);
    if (!xe(e.sku)) throw new Error(`Invalid catalog sku '${e.sku}'`);
    if (!Number.isInteger(e.priceCents) || !Number.isInteger(e.minFloorCents) || e.minFloorCents <= 0 || e.minFloorCents > e.priceCents) throw new Error(`Invalid integer-cent pricing on '${e.id}'`);
    if (!Number.isInteger(e.stock) || e.stock < 0) throw new Error(`Invalid stock count on '${e.id}'`);
    const t = {};
    for (const [n, r] of Object.entries(e.specs)) typeof r == "string" && (t[n] = r);
    return {
      id: e.id,
      sku: e.sku,
      name: e.name,
      category: He(e.category),
      tagline: e.tagline,
      description: e.description,
      priceCents: e.priceCents,
      minFloorCents: e.minFloorCents,
      stock: e.stock,
      weightGrams: e.weightGrams,
      bundleTags: e.bundleTags,
      specs: t,
      artworkVariant: Be(e.artworkVariant)
    };
  });
}
var ne = Ve();
function J(e) {
  const { minFloorCents: t, ...n } = e;
  return n;
}
var ht = ne.map(J);
function z(e) {
  return ne.find((t) => t.id === e);
}
function V(e = {}) {
  const t = e.query?.trim().toLowerCase() ?? "", n = t.length > 0 ? t.split(/\s+/) : [], r = [...ne.filter((s) => {
    if (e.category && e.category !== "all" && s.category !== e.category || e.maxPriceCents !== void 0 && s.priceCents > e.maxPriceCents || e.bundleTag && !s.bundleTags.includes(e.bundleTag)) return !1;
    if (n.length > 0) {
      const o = [
        s.name,
        s.sku,
        s.tagline,
        s.description,
        s.category,
        ...s.bundleTags,
        ...Object.keys(s.specs),
        ...Object.values(s.specs)
      ].join(" ").toLowerCase();
      if (!n.every((i) => o.includes(i))) return !1;
    }
    return !0;
  })];
  switch (e.sort ?? "featured") {
    case "price_asc":
      r.sort((s, o) => s.priceCents - o.priceCents);
      break;
    case "price_desc":
      r.sort((s, o) => o.priceCents - s.priceCents);
      break;
    case "name":
      r.sort((s, o) => s.name.localeCompare(o.name));
  }
  return r.map(J);
}
function ie(e) {
  const t = [...new Set(e)].slice(0, 4), n = [];
  for (const r of t) {
    const s = z(r);
    s && n.push(J(s));
  }
  return n;
}
var L = {
  id: "standard_store",
  label: "Standard Ground Shipping",
  provider: "AgentifyStore Direct",
  etaDays: 5,
  priceCents: 900,
  carbonGrams: 340,
  source: "default_store"
};
function Ke(e, t, n = 1) {
  const r = z(t);
  if (!r) return {
    items: e,
    clamped: !1,
    error: `Unknown product '${t}'`
  };
  if (!Number.isInteger(n) || n <= 0) return {
    items: e,
    clamped: !1,
    error: "Quantity must be a positive integer"
  };
  const s = e.find((c) => c.productId === r.id), o = (s?.quantity ?? 0) + n, i = Math.min(o, r.stock), a = i !== o;
  return i === 0 ? {
    items: e,
    clamped: !0,
    error: `${r.name} is currently out of stock`
  } : s ? {
    items: e.map((c) => c.productId === r.id ? {
      productId: c.productId,
      quantity: i
    } : c),
    clamped: a
  } : {
    items: [...e, {
      productId: r.id,
      quantity: i
    }],
    clamped: a
  };
}
function Ge(e, t, n) {
  const r = z(t);
  if (!r) return {
    items: e,
    clamped: !1,
    error: `Unknown product '${t}'`
  };
  if (!Number.isInteger(n)) return {
    items: e,
    clamped: !1,
    error: "Quantity must be an integer"
  };
  if (n <= 0) return {
    items: pe(e, t),
    clamped: !1
  };
  const s = Math.min(n, r.stock);
  return e.some((o) => o.productId === t) ? {
    items: e.map((o) => o.productId === t ? {
      productId: t,
      quantity: s
    } : o),
    clamped: s !== n
  } : {
    items: [...e, {
      productId: t,
      quantity: s
    }],
    clamped: s !== n
  };
}
function pe(e, t) {
  return e.filter((n) => n.productId !== t);
}
function qe() {
  return [];
}
function Je(e) {
  return [...e].filter((t) => t.quantity > 0).sort((t, n) => t.productId.localeCompare(n.productId)).map((t) => `${t.productId}:${t.quantity}`).join("|") || "empty";
}
function N(e, t = 0, n = L) {
  const r = [], s = /* @__PURE__ */ new Set();
  let o = 0, i = 0, a = 0, c = 0;
  for (const S of e) {
    if (S.quantity <= 0) continue;
    const b = z(S.productId);
    if (!b) continue;
    const A = Math.min(S.quantity, b.stock);
    if (A <= 0) continue;
    const v = b.priceCents * A, T = b.minFloorCents * A, I = b.weightGrams * A;
    s.add(b.category), o += A, i += v, a += T, c += I, r.push({
      product: J(b),
      quantity: A,
      unitPriceCents: b.priceCents,
      lineSubtotalCents: v,
      lineFloorCents: T,
      lineWeightGrams: I
    });
  }
  const d = Math.max(0, i - a), y = o >= 3 || s.size >= 2 ? Math.floor(i * 500 / 1e4) : 0, p = Math.min(y, d), u = Number.isFinite(t) ? Math.max(0, Math.round(t)) : 0, g = Math.max(0, d - p), l = Math.min(u, g), f = p + l, C = Math.max(0, i - f), h = C > 0 ? Math.round(C * 825 / 1e4) : 0, w = o === 0 ? 0 : Math.max(0, Math.round(n.priceCents)), m = C + h + w;
  return {
    items: r,
    itemCount: o,
    uniqueCategories: s.size,
    subtotalCents: i,
    floorTotalCents: a,
    bundleDiscountCents: p,
    negotiatedDiscountCents: l,
    totalDiscountCents: f,
    taxableCents: C,
    taxCents: h,
    shippingCents: w,
    totalCents: m,
    totalWeightGrams: c,
    cartFingerprint: Je(e)
  };
}
var oe = new TextDecoder(), he = 6e5, ae = 5e3;
async function ze() {
  const e = await globalThis.crypto.subtle.generateKey({
    name: "ECDSA",
    namedCurve: "P-256"
  }, !0, ["sign", "verify"]), t = await globalThis.crypto.subtle.exportKey("jwk", e.publicKey);
  if (t.kty !== "EC" || t.crv !== "P-256" || typeof t.x != "string" || typeof t.y != "string") throw new Error("Failed to export ECDSA P-256 public JWK for AP2 mandate");
  return {
    privateKey: e.privateKey,
    publicJwk: {
      kty: "EC",
      crv: "P-256",
      x: t.x,
      y: t.y
    }
  };
}
function ce(e) {
  const t = new Uint8Array(e);
  return globalThis.crypto.getRandomValues(t), q(t);
}
function We(e) {
  return {
    version: e.version,
    currency: e.currency,
    lines: e.lines,
    subtotalCents: e.subtotalCents,
    bundleDiscountCents: e.bundleDiscountCents,
    negotiatedDiscountCents: e.negotiatedDiscountCents,
    shippingOptionId: e.shippingOptionId,
    shippingLabel: e.shippingLabel,
    shippingCents: e.shippingCents,
    taxCents: e.taxCents,
    totalCents: e.totalCents,
    cartFingerprint: e.cartFingerprint,
    issuedAt: e.issuedAt,
    expiresAt: e.expiresAt
  };
}
function Q(e, t) {
  if (typeof e != "object" || e === null) return !1;
  const n = e;
  return n.kty === "EC" && n.crv === "P-256" && n.x === t.x && n.y === t.y;
}
async function Qe(e, t = 0, n = L, r = Date.now()) {
  const s = N(e, t, n);
  if (s.itemCount === 0) throw new Error("Cannot build checkout quote for an empty cart");
  const o = s.items.map((d) => ({
    productId: d.product.id,
    sku: d.product.sku,
    name: d.product.name,
    quantity: d.quantity,
    unitPriceCents: d.unitPriceCents,
    lineSubtotalCents: d.lineSubtotalCents
  })), i = {
    version: "ap2-quote-v1",
    currency: "USD",
    lines: o,
    subtotalCents: s.subtotalCents,
    bundleDiscountCents: s.bundleDiscountCents,
    negotiatedDiscountCents: s.negotiatedDiscountCents,
    shippingOptionId: n.id,
    shippingLabel: n.label,
    shippingCents: s.shippingCents,
    taxCents: s.taxCents,
    totalCents: s.totalCents,
    cartFingerprint: s.cartFingerprint,
    issuedAt: new Date(r).toISOString(),
    expiresAt: new Date(r + he).toISOString()
  }, a = Re(await x($(i))), c = await x($(o));
  return {
    ...i,
    quoteHash: a,
    lineItemsHash: c
  };
}
async function de(e, t, n) {
  const r = K(O($({
    alg: "ES256",
    typ: n
  }))), s = K(O($(e))), o = O(`${r}.${s}`), i = await globalThis.crypto.subtle.sign({
    name: "ECDSA",
    hash: { name: "SHA-256" }
  }, t, o);
  return `${r}.${s}.${K(new Uint8Array(i))}`;
}
async function le(e, t, n) {
  if (typeof e != "string" || typeof t != "object" || t === null) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: `Malformed ${n} token or public key`
  };
  const r = t;
  if (r.kty !== "EC" || r.crv !== "P-256" || typeof r.x != "string" || typeof r.y != "string") return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "Invalid ECDSA P-256 buyerPublicJwk"
  };
  const s = e.split(".");
  if (s.length !== 3) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: `Malformed ${n} token`
  };
  const [o, i, a] = s;
  if (!o || !i || !a) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: `Empty segment in ${n} token`
  };
  try {
    const c = JSON.parse(oe.decode(U(o)));
    if (typeof c != "object" || c === null) return {
      ok: !1,
      code: "INVALID_FORMAT",
      message: "Invalid AP2 JWT header object"
    };
    const d = c;
    if (d.alg !== "ES256" || d.typ !== n) return {
      ok: !1,
      code: "INVALID_FORMAT",
      message: `Unexpected AP2 JWT header for ${n}`
    };
    const y = await globalThis.crypto.subtle.importKey("jwk", {
      kty: "EC",
      crv: "P-256",
      x: r.x,
      y: r.y,
      ext: !0
    }, {
      name: "ECDSA",
      namedCurve: "P-256"
    }, !1, ["verify"]);
    if (!await globalThis.crypto.subtle.verify({
      name: "ECDSA",
      hash: { name: "SHA-256" }
    }, y, U(a), O(`${o}.${i}`))) return {
      ok: !1,
      code: "SIGNATURE_INVALID",
      message: `ECDSA P-256 signature failed for ${n}`
    };
    const p = JSON.parse(oe.decode(U(i)));
    return typeof p != "object" || p === null || Array.isArray(p) ? {
      ok: !1,
      code: "INVALID_FORMAT",
      message: "AP2 payload must be a JSON object"
    } : {
      ok: !0,
      payload: p
    };
  } catch (c) {
    return {
      ok: !1,
      code: "SIGNATURE_INVALID",
      message: c instanceof Error ? c.message : "AP2 verification error"
    };
  }
}
async function ft(e, t, n, r = Date.now(), s = he) {
  const o = n ?? await ze(), i = Fe(`mnd_${ce(8)}`), a = ce(16), c = new Date(r).toISOString(), d = new Date(r + s).toISOString(), y = await de({
    jti: i,
    quoteHash: e.quoteHash,
    lineItemsHash: e.lineItemsHash,
    totalCents: e.totalCents,
    currency: e.currency,
    nonce: a,
    iat: c,
    exp: d,
    cnf: { jwk: o.publicJwk },
    human_presence: !0
  }, o.privateKey, "ap2+checkout+sd-jwt"), p = await x(y);
  return {
    mandateId: i,
    checkoutMandateSdJwt: y,
    paymentMandateSdJwt: await de({
      jti: `${i}_pay`,
      checkoutMandateHash: p,
      quoteHash: e.quoteHash,
      maxAmountCents: e.totalCents,
      currency: e.currency,
      paymentRail: t,
      nonce: a,
      iat: c,
      exp: d,
      cnf: { jwk: o.publicJwk }
    }, o.privateKey, "ap2+payment+sd-jwt"),
    buyerPublicJwk: o.publicJwk,
    paymentMethodLabel: t,
    nonce: a,
    issuedAt: c,
    expiresAt: d
  };
}
async function Xe(e, t, n, r = Date.now(), s) {
  if (!t) return {
    ok: !1,
    code: "MISSING_MANDATE",
    message: "Checkout requires human-signed AP2 Checkout and Payment Mandates."
  };
  if (s && !Q(t.buyerPublicJwk, s)) return {
    ok: !1,
    code: "SIGNATURE_INVALID",
    message: "AP2 mandate key does not match the trusted buyer session key."
  };
  const o = await le(t.checkoutMandateSdJwt, t.buyerPublicJwk, "ap2+checkout+sd-jwt");
  if (!o.ok) return o;
  const i = await le(t.paymentMandateSdJwt, t.buyerPublicJwk, "ap2+payment+sd-jwt");
  if (!i.ok) return i;
  const a = o.payload, c = i.payload, d = a.nonce;
  if (typeof d != "string" || d.length < 8 || c.nonce !== d || t.nonce !== d) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate nonce mismatch"
  };
  if (n.has(d)) return {
    ok: !1,
    code: "REPLAYED_NONCE",
    message: "AP2 mandate nonce has already been consumed"
  };
  const y = a.cnf, p = c.cnf;
  if (!Q(y?.jwk, t.buyerPublicJwk) || !Q(p?.jwk, t.buyerPublicJwk)) return {
    ok: !1,
    code: "SIGNATURE_INVALID",
    message: "AP2 cnf.jwk does not match buyerPublicJwk"
  };
  if (a.human_presence !== !0) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 CheckoutMandate requires human_presence: true"
  };
  if (a.jti !== t.mandateId || c.jti !== `${t.mandateId}_pay` || c.paymentRail !== t.paymentMethodLabel) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate identifier or payment rail mismatch"
  };
  const u = typeof a.iat == "string" ? Date.parse(a.iat) : NaN, g = typeof c.iat == "string" ? Date.parse(c.iat) : NaN, l = typeof a.exp == "string" ? Date.parse(a.exp) : NaN, f = typeof c.exp == "string" ? Date.parse(c.exp) : NaN, C = typeof e.expiresAt == "string" ? Date.parse(e.expiresAt) : NaN;
  if (!Number.isFinite(u) || !Number.isFinite(g) || !Number.isFinite(l) || !Number.isFinite(f) || !Number.isFinite(C)) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate or quote contains an invalid timestamp"
  };
  if (u > r + ae || g > r + ae || u > l || g > f) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate issuedAt timestamp is invalid"
  };
  if (r > l || r > f || r > C) return {
    ok: !1,
    code: "EXPIRED",
    message: "AP2 mandate or checkout quote has expired"
  };
  const h = await x($(We(e))), w = await x($(e.lines));
  if (h !== e.quoteHash || a.quoteHash !== h || c.quoteHash !== h || a.lineItemsHash !== w) return {
    ok: !1,
    code: "QUOTE_HASH_MISMATCH",
    message: "Cart or quote payload changed after the buyer signed the AP2 mandate."
  };
  const m = await x(t.checkoutMandateSdJwt);
  if (c.checkoutMandateHash !== m) return {
    ok: !1,
    code: "SIGNATURE_INVALID",
    message: "Payment mandate is not cryptographically bound to the checkout mandate."
  };
  const S = c.maxAmountCents, b = a.totalCents;
  return !Number.isInteger(e.totalCents) || e.totalCents <= 0 || !Number.isInteger(S) || !Number.isInteger(b) || b !== e.totalCents || S < e.totalCents || a.currency !== e.currency || c.currency !== e.currency ? {
    ok: !1,
    code: "AMOUNT_EXCEEDED",
    message: "Authorized AP2 payment mandate amount does not cover the checkout quote total."
  } : {
    ok: !0,
    mandateId: t.mandateId,
    nonce: d,
    quoteHash: e.quoteHash,
    verifiedAt: new Date(r).toISOString()
  };
}
var X = /* @__PURE__ */ new Set();
function Ye() {
  const e = /* @__PURE__ */ new Uint8Array(6);
  return globalThis.crypto.getRandomValues(e), `ord_${q(e)}`;
}
async function Ze(e, t, n, r = Date.now(), s) {
  if (!t) return {
    ok: !1,
    code: "MISSING_MANDATE",
    message: "Checkout requires human-signed AP2 Checkout and Payment Mandates."
  };
  const o = typeof t.nonce == "string" ? t.nonce : "";
  if (o.length > 0 && (n.has(o) || X.has(o))) return {
    ok: !1,
    code: "REPLAYED_NONCE",
    message: "AP2 mandate nonce has already been consumed or is being processed."
  };
  o.length > 0 && X.add(o);
  try {
    const i = await Xe(e, t, n, r, s);
    return i.ok ? n.has(i.nonce) ? {
      ok: !1,
      code: "REPLAYED_NONCE",
      message: "AP2 mandate nonce has already been consumed."
    } : (n.add(i.nonce), {
      ok: !0,
      receipt: {
        orderId: $e(Ye()),
        quoteHash: e.quoteHash,
        mandateId: i.mandateId,
        paymentMethodLabel: t.paymentMethodLabel,
        lines: e.lines,
        subtotalCents: e.subtotalCents,
        totalDiscountCents: e.bundleDiscountCents + e.negotiatedDiscountCents,
        shippingLabel: e.shippingLabel,
        shippingCents: e.shippingCents,
        taxCents: e.taxCents,
        totalCents: e.totalCents,
        createdAt: i.verifiedAt,
        mandateBundle: t
      }
    }) : {
      ok: !1,
      code: i.code,
      message: i.message
    };
  } finally {
    o.length > 0 && X.delete(o);
  }
}
function et(e, t, n = [], r = (/* @__PURE__ */ new Date()).toISOString()) {
  const s = N(e, 0), o = n.length + 1;
  if (s.itemCount === 0 || s.subtotalCents <= 0) {
    const m = {
      round: o,
      requestedDiscountCents: 0,
      offeredDiscountCents: 0,
      outcome: "rejected",
      rationale: "Cart is empty. Add at least one item before negotiating.",
      timestamp: r
    };
    return {
      kind: "rejected",
      round: o,
      rationale: m.rationale,
      maxRoundsReached: !1,
      roundRecord: m
    };
  }
  if (n.length >= 3) {
    const m = {
      round: o,
      requestedDiscountCents: 0,
      offeredDiscountCents: 0,
      outcome: "rejected",
      rationale: "Maximum of 3 negotiation rounds reached for this cart.",
      timestamp: r
    };
    return {
      kind: "rejected",
      round: o,
      rationale: m.rationale,
      maxRoundsReached: !0,
      roundRecord: m
    };
  }
  let i = 0;
  if (t.targetTotalCents !== void 0) {
    if (!Number.isFinite(t.targetTotalCents) || t.targetTotalCents <= 0) {
      const m = {
        round: o,
        requestedDiscountCents: 0,
        offeredDiscountCents: 0,
        outcome: "rejected",
        rationale: "Target subtotal must be a positive amount in cents.",
        timestamp: r
      };
      return {
        kind: "rejected",
        round: o,
        rationale: m.rationale,
        maxRoundsReached: !1,
        roundRecord: m
      };
    }
    i = Math.max(0, s.subtotalCents - Math.round(t.targetTotalCents));
  } else if (t.requestedDiscountPct !== void 0) {
    if (!Number.isFinite(t.requestedDiscountPct) || t.requestedDiscountPct <= 0) {
      const m = {
        round: o,
        requestedDiscountCents: 0,
        offeredDiscountCents: 0,
        outcome: "rejected",
        rationale: "Requested discount percentage must be greater than zero.",
        timestamp: r
      };
      return {
        kind: "rejected",
        round: o,
        rationale: m.rationale,
        maxRoundsReached: !1,
        roundRecord: m
      };
    }
    i = Math.round(s.subtotalCents * t.requestedDiscountPct / 100);
  } else i = Math.round(s.subtotalCents * 10 / 100);
  const a = Math.max(0, s.subtotalCents - s.floorTotalCents), c = Math.max(0, a - s.bundleDiscountCents), d = s.itemCount >= 4 ? 200 : s.itemCount >= 2 ? 100 : 0, y = o === 1 ? 0.72 : o === 2 ? 0.88 : 1, p = t.reason && /bundle|studio|team|startup|student|judge|demo/i.test(t.reason) ? Math.round(s.subtotalCents * 0.01) : 0, u = Math.min(a, Math.floor(s.subtotalCents * (850 + d) / 1e4) + p);
  if (i <= u || i <= s.bundleDiscountCents) {
    const m = Math.min(c, Math.max(0, i - s.bundleDiscountCents)), S = s.bundleDiscountCents + m, b = Number((S / s.subtotalCents * 100).toFixed(1)), A = s.subtotalCents - S, v = m > 0 ? `Accepted! Combined ${_(s.bundleDiscountCents)} studio bundle + ${_(m)} negotiated savings (${b}% off).` : `Your automatic studio bundle discount (${_(s.bundleDiscountCents)}) already meets your target.`;
    return {
      kind: "accepted",
      round: o,
      appliedDiscountCents: m,
      effectiveDiscountPct: b,
      newSubtotalAfterDiscountCents: A,
      rationale: v,
      roundRecord: {
        round: o,
        requestedDiscountCents: i,
        offeredDiscountCents: m,
        outcome: "accepted",
        rationale: v,
        timestamp: r
      }
    };
  }
  const g = Math.min(a, Math.max(s.bundleDiscountCents, Math.floor(a * y) + Math.min(p, a))), l = Math.min(a, g), f = Math.max(0, l - s.bundleDiscountCents), C = Number((l / s.subtotalCents * 100).toFixed(1)), h = s.subtotalCents - l, w = o === 3 ? `Final merchant offer applied: ${_(l)} total off (${C}% off, subtotal ${_(h)}). Cannot discount lower while preserving hardware sustainability margin.` : `Round ${o} counter-offer applied: ${_(l)} total off (${C}% off, subtotal ${_(h)}). You may proceed or counter again in round ${o + 1}.`;
  return {
    kind: "counter_offer",
    round: o,
    offeredDiscountCents: f,
    effectiveDiscountPct: C,
    counterSubtotalCents: h,
    rationale: w,
    roundRecord: {
      round: o,
      requestedDiscountCents: i,
      offeredDiscountCents: f,
      outcome: "counter_offer",
      rationale: w,
      timestamp: r
    }
  };
}
var ue = [
  "otariApiKey",
  "paymentToken",
  "shippingAddress",
  "customerEmail",
  "signingPrivateKey",
  "apiKey",
  "authorization",
  "bearer",
  "cardNumber",
  "creditCard",
  "cvv",
  "privateKey",
  "secret",
  "password",
  "passwd",
  "token",
  "accessToken",
  "refreshToken",
  "cookie",
  "email",
  "address",
  "phone",
  "ssn",
  "d"
], tt = /* @__PURE__ */ new Set([
  "__proto__",
  "constructor",
  "prototype"
]);
function G(e) {
  return e.toLowerCase().replace(/[^a-z0-9]/g, "");
}
var te = class {
  store = /* @__PURE__ */ new Map();
  forbiddenNormalized;
  constructor(e = ue) {
    this.forbiddenNormalized = new Set([...ue, ...e].map(G));
  }
  set(e, t) {
    if (t == null || t === "") {
      this.store.delete(e);
      return;
    }
    this.store.set(e, t);
  }
  get(e) {
    return this.store.get(e);
  }
  delete(e) {
    this.store.delete(e);
  }
  isForbiddenKey(e) {
    const t = G(e);
    return this.forbiddenNormalized.has(t) ? !0 : t.includes("apikey") || t.includes("paymenttoken") || t.includes("privatekey") || t.includes("shippingaddress") || t.includes("customeremail") || t.includes("accesstoken") || t.includes("refreshtoken") || t.includes("creditcard") || t.includes("password") || t === "authorization" || t === "cardnumber" || t === "cvv";
  }
  listSecretStrings() {
    const e = /* @__PURE__ */ new Set(), t = /* @__PURE__ */ new WeakSet(), n = (r) => {
      if (typeof r == "string") {
        const s = r.trim();
        s.length >= 3 && e.add(s);
        return;
      }
      if (!(typeof r != "object" || r === null) && !t.has(r)) {
        if (t.add(r), Array.isArray(r)) {
          for (const s of r) n(s);
          return;
        }
        for (const s of Object.values(r)) n(s);
      }
    };
    for (const r of this.store.values()) n(r);
    return [...e];
  }
};
function se(e, t, n = [], r = []) {
  const s = t instanceof te ? t : (() => {
    const u = new te(n);
    for (const [g, l] of Object.entries(t)) u.set(g, l);
    return u;
  })(), o = new Set(n.map(G)), i = [.../* @__PURE__ */ new Set([...s.listSecretStrings(), ...r.map((u) => u.trim()).filter((u) => u.length >= 3)])], a = [];
  let c = 0;
  const d = /* @__PURE__ */ new WeakSet();
  function y(u) {
    let g = u;
    for (const l of i) g.includes(l) && (c += 1, g = g.split(l).join("[REDACTED_SLY_DATA]"));
    return g;
  }
  function p(u, g) {
    if (u == null) return u;
    if (typeof u == "string") return y(u);
    if (typeof u != "object") return u;
    if (u instanceof Date) return u.toISOString();
    if (ArrayBuffer.isView(u)) return "[BINARY_OMITTED]";
    if (d.has(u)) return "[CIRCULAR_OMITTED]";
    if (d.add(u), Array.isArray(u)) return u.map((f, C) => p(f, `${g}[${C}]`));
    const l = /* @__PURE__ */ Object.create(null);
    for (const [f, C] of Object.entries(u)) {
      if (tt.has(f)) continue;
      const h = g ? `${g}.${f}` : f;
      if (s.isForbiddenKey(f) || o.has(G(f))) {
        a.push(h);
        continue;
      }
      l[f] = p(C, h);
    }
    return l;
  }
  return {
    sanitized: p(e, ""),
    redactedKeys: a,
    secretValueHits: c
  };
}
var nt = {
  local_deterministic: "",
  otari_us: "https://api.otari.ai/api",
  otari_eu: "https://eu.api.otari.ai/api",
  otari_self_hosted: "http://localhost:8000/api",
  custom_openai: "https://api.openai.com/v1"
}, st = {
  preset: "local_deterministic",
  baseUrl: nt.otari_us,
  primaryModel: "otari/auto-router",
  fallbackModels: ["gpt-4.1-mini", "claude-3.5-haiku"],
  budgetCapCents: 200,
  timeoutMs: 12e3,
  cacheEnabled: !0
}, rt = 64, fe = class extends Error {
  spentCents;
  estimatedCostCents;
  capCents;
  constructor(e, t, n) {
    super(`Otari pre-flight budget exceeded: spent ${e}c + est ${t}c > cap ${n}c`), this.name = "BudgetExceededError", this.spentCents = e, this.estimatedCostCents = t, this.capCents = n;
  }
};
function it(e, t) {
  const n = e.trim().replace(/\/+$/g, "");
  if (!n) throw new Error("Otari base URL cannot be empty");
  let r;
  n.endsWith("/chat/completions") ? r = n : n.endsWith("/api/v1") ? r = `${n}/chat/completions` : n.endsWith("/api") ? r = `${n}/v1/chat/completions` : n.endsWith("/v1") ? t === "otari_us" || t === "otari_eu" || t === "otari_self_hosted" ? r = `${n.slice(0, -3)}/api/v1/chat/completions` : r = `${n}/chat/completions` : t === "otari_us" || t === "otari_eu" || t === "otari_self_hosted" ? r = `${n}/api/v1/chat/completions` : r = `${n}/v1/chat/completions`;
  const s = new URL(r), o = s.protocol === "http:" && (s.hostname === "localhost" || s.hostname === "127.0.0.1");
  if (s.protocol !== "https:" && !o) throw new Error(`Disallowed Otari endpoint protocol '${s.protocol}'; HTTPS is required`);
  return s.toString();
}
function ot(e, t = 256) {
  const n = Math.max(16, Math.ceil(e / 4)) + t;
  return Math.max(1, Math.ceil(n / 1e3));
}
function at(e, t) {
  return Math.max(0, Math.ceil((e * 0.15 + t * 0.6) / 1e3));
}
function Y(e, t) {
  return typeof e == "number" && Number.isFinite(e) && e >= 0 ? Math.round(e) : t;
}
var ct = class {
  config;
  virtualKey;
  cache = /* @__PURE__ */ new Map();
  sessionSpendCents = 0;
  reservedSpendCents = 0;
  totalTokens = 0;
  callCount = 0;
  cacheHits = 0;
  fetchImpl;
  constructor(e = st, t = "", n = globalThis.fetch.bind(globalThis)) {
    this.config = e, this.virtualKey = t.trim(), this.fetchImpl = n;
  }
  updateConfig(e, t) {
    this.config = e, t !== void 0 && (this.virtualKey = t.trim());
  }
  getStats() {
    return {
      sessionSpendCents: this.sessionSpendCents,
      budgetCapCents: this.config.budgetCapCents,
      totalTokens: this.totalTokens,
      callCount: this.callCount,
      cacheHits: this.cacheHits,
      configured: this.isLiveConfigured()
    };
  }
  isLiveConfigured() {
    return this.config.preset !== "local_deterministic" && this.virtualKey.length > 0 && this.config.baseUrl.trim().length > 0;
  }
  async chatCompletions(e, t, n = {}) {
    if (!this.isLiveConfigured()) throw new Error("Otari live gateway is not configured (set preset and virtual key)");
    const r = this.virtualKey ? [this.virtualKey] : [], s = se({ messages: e }, t, [], r).sanitized, o = JSON.stringify(s.messages).length, i = n.maxTokens ?? 512, a = n.temperature ?? 0.2, c = ot(o, n.maxTokens ?? 256), d = [this.config.primaryModel, ...this.config.fallbackModels].filter((u, g, l) => u.trim().length > 0 && l.indexOf(u) === g), y = JSON.stringify({
      baseUrl: this.config.baseUrl,
      models: d,
      messages: s.messages,
      maxTokens: i,
      temperature: a
    });
    if (this.config.cacheEnabled && n.cacheable) {
      const u = this.cache.get(y);
      if (u)
        return this.cacheHits += 1, {
          content: u.content,
          metrics: {
            ...u.metrics,
            latencyMs: 0,
            costCents: 0,
            cacheHit: !0,
            attempts: 0
          }
        };
    }
    const p = this.sessionSpendCents + this.reservedSpendCents;
    if (p + c > this.config.budgetCapCents) throw new fe(p, c, this.config.budgetCapCents);
    this.reservedSpendCents += c;
    try {
      const u = it(this.config.baseUrl, this.config.preset), g = [], l = performance.now();
      for (const [f, C] of d.entries()) try {
        const h = await this.fetchImpl(u, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.virtualKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: C,
            messages: s.messages,
            temperature: a,
            max_tokens: i
          }),
          signal: AbortSignal.timeout(this.config.timeoutMs)
        });
        if (!h.ok) {
          if (g.push(`${C}: HTTP ${h.status}`), h.status === 401 || h.status === 403 || h.status === 400) break;
          continue;
        }
        const w = await h.json(), m = w.choices?.[0]?.message?.content;
        if (typeof m != "string" || m.trim().length === 0) {
          g.push(`${C}: empty completion`);
          continue;
        }
        const S = Y(w.usage?.prompt_tokens, Math.ceil(o / 4)), b = Y(w.usage?.completion_tokens, Math.ceil(m.length / 4)), A = Y(w.usage?.total_tokens, S + b), v = at(S, b), T = Math.max(1, Math.round(performance.now() - l));
        this.sessionSpendCents += v, this.totalTokens += A, this.callCount += 1;
        const I = {
          content: m,
          metrics: {
            model: typeof w.model == "string" && w.model.length > 0 ? w.model : C,
            promptTokens: S,
            completionTokens: b,
            totalTokens: A,
            costCents: v,
            latencyMs: T,
            cacheHit: !1,
            attempts: f + 1,
            endpoint: u
          }
        };
        if (this.config.cacheEnabled && n.cacheable) {
          if (this.cache.size >= rt) {
            const R = this.cache.keys().next().value;
            R !== void 0 && this.cache.delete(R);
          }
          this.cache.set(y, I);
        }
        return I;
      } catch (h) {
        g.push(`${C}: ${h instanceof Error ? h.message : "network error"}`);
      }
      throw new Error(`Otari request failed across all models (${g.join("; ")})`);
    } finally {
      this.reservedSpendCents = Math.max(0, this.reservedSpendCents - c);
    }
  }
  async testConnection(e) {
    return this.chatCompletions([{
      role: "user",
      content: "Respond with OK only."
    }], e, {
      cacheable: !1,
      maxTokens: 8,
      temperature: 0
    });
  }
}, dt = class extends Error {
  peerId;
  constructor(e) {
    super(`Explicit visitor consent is required before calling peer network '${e}'`), this.name = "PeerConsentRequiredError", this.peerId = e;
  }
}, M = class extends Error {
  constructor(e) {
    super(e), this.name = "PeerSecurityError";
  }
};
function E(e, t = []) {
  const n = e.trim();
  if (n.includes("\\")) throw new M("Peer URL must not contain backslashes");
  if (n.startsWith("//")) throw new M("Protocol-relative peer URLs are disallowed");
  if (n.startsWith("/")) return n;
  const r = new URL(n), s = r.hostname === "localhost" || r.hostname === "127.0.0.1", o = typeof window < "u" && window.location?.protocol === "https:";
  if (r.protocol !== "https:" && !(r.protocol === "http:" && s && !o)) throw new M(`Disallowed peer URL protocol '${r.protocol}'`);
  if (t.includes(r.origin)) throw new M(`Peer origin '${r.origin}' is blocked by guardrail policy`);
  return r.toString();
}
var lt = class {
  peers = /* @__PURE__ */ new Map();
  consents = /* @__PURE__ */ new Map();
  verifications = /* @__PURE__ */ new Map();
  denyOrigins;
  fetchImpl;
  lastFirewallReport = null;
  originBase;
  customPeerSeq = 0;
  constructor(e = {}) {
    this.originBase = (e.originBase ?? "").replace(/\/+$/g, ""), this.denyOrigins = e.denyOrigins ?? [], this.fetchImpl = e.fetchImpl ?? globalThis.fetch.bind(globalThis);
    for (const t of e.initialConsents ?? []) this.consents.set(t.peerId, t);
  }
  setDenyOrigins(e) {
    this.denyOrigins = e;
  }
  resolveUrl(e) {
    const t = E(e, this.denyOrigins);
    return /^\/(?!\/)/.test(t) && this.originBase ? `${this.originBase}${t}` : t;
  }
  registerLinks(e) {
    this.peers.clear();
    for (const t of e.peers)
      E(t.manifest_url, this.denyOrigins), t.jwks_url && E(t.jwks_url, this.denyOrigins), t.data_url && E(t.data_url, this.denyOrigins), this.peers.set(t.id, t);
  }
  listPeers() {
    return [...this.peers.values()];
  }
  getConsent(e) {
    return this.consents.get(e);
  }
  listConsents() {
    return [...this.consents.values()];
  }
  hydrateConsents(e) {
    for (const t of e) t.manifestSignatureOk && this.consents.set(t.peerId, t);
  }
  getVerification(e) {
    return this.verifications.get(e);
  }
  getLastFirewallReport() {
    return this.lastFirewallReport;
  }
  async inspectPeerManifest(e, t) {
    const n = this.resolveUrl(e), r = await this.fetchImpl(n);
    if (!r.ok) throw new Error(`Failed to fetch peer manifest (${r.status}): ${e}`);
    const s = await r.json(), o = t ?? (typeof s.jwks_url == "string" ? s.jwks_url : void 0);
    if (!o) return {
      manifest: s,
      verification: {
        ok: !1,
        reason: "Peer manifest missing jwks_url"
      }
    };
    const i = this.resolveUrl(o);
    if (!/^\/(?!\/)/.test(e) && !/^\/(?!\/)/.test(o) && new URL(n).origin !== new URL(i).origin)
      return {
        manifest: s,
        verification: {
          ok: !1,
          reason: "Peer jwks_url origin must match manifest origin"
        }
      };
    const a = await this.fetchImpl(i);
    if (!a.ok) return {
      manifest: s,
      verification: {
        ok: !1,
        reason: `Failed to fetch peer JWKS (${a.status})`
      }
    };
    const c = await a.json(), d = await ee(s, c), y = d.ok ? c.keys?.find((p) => p.kid === d.kid)?.x : void 0;
    return {
      manifest: s,
      verification: d,
      ...y !== void 0 ? { keyX: y } : {}
    };
  }
  async addCustomPeer(e) {
    const t = E(e, this.denyOrigins), { manifest: n, verification: r } = await this.inspectPeerManifest(t);
    this.customPeerSeq += 1;
    const s = `custom_${this.customPeerSeq}`, o = n.capabilities?.tools, i = Array.isArray(o) ? o.filter((y) => typeof y == "string") : ["ping"], a = typeof n.data_endpoint == "string" ? E(n.data_endpoint, this.denyOrigins) : void 0, c = typeof n.jwks_url == "string" ? E(n.jwks_url, this.denyOrigins) : void 0, d = {
      id: s,
      name: typeof n.name == "string" ? n.name : t,
      description: typeof n.description == "string" ? n.description : "Custom external peer network.",
      manifest_url: t,
      ...c !== void 0 ? { jwks_url: c } : {},
      ...a !== void 0 ? { data_url: a } : {},
      origin: /^\/(?!\/)/.test(t) ? "same-origin" : new URL(t).origin,
      requested_scopes: i.map((y) => `tool:${y}`),
      capabilities: i,
      trust_level: r.ok ? "verified_external" : "unverified_external"
    };
    return this.peers.set(d.id, d), this.verifications.set(d.id, r), {
      peer: d,
      verification: r
    };
  }
  async grantConsent(e) {
    const t = this.peers.get(e);
    if (!t) throw new Error(`Unknown peer '${e}'`);
    const { verification: n, keyX: r } = await this.inspectPeerManifest(t.manifest_url, t.jwks_url);
    if (this.verifications.set(e, n), !n.ok) throw new M(`Cannot approve peer '${e}': Ed25519 signature check failed (${n.reason ?? "invalid"})`);
    const s = {
      peerId: e,
      scopes: [...t.requested_scopes],
      grantedAt: (/* @__PURE__ */ new Date()).toISOString(),
      manifestSignatureOk: !0,
      ...r !== void 0 ? { pinnedKeyX: r } : {}
    };
    return this.consents.set(e, s), s;
  }
  revokeConsent(e) {
    this.consents.delete(e);
  }
  async invokeCapability(e, t, n, r) {
    const s = this.consents.get(e);
    if (!s || !s.manifestSignatureOk) throw new dt(e);
    const o = this.peers.get(e);
    if (!o) throw new Error(`Unknown peer '${e}'`);
    if (!o.capabilities.includes(t)) throw new M(`Capability '${t}' is not declared by peer '${e}'`);
    const { verification: i, keyX: a } = await this.inspectPeerManifest(o.manifest_url, o.jwks_url);
    if (this.verifications.set(e, i), !i.ok) throw new M(`Peer '${e}' signature changed or failed verification`);
    if (s.pinnedKeyX && a && s.pinnedKeyX !== a) throw new M(`Peer '${e}' signing key changed since visitor consent was granted`);
    const { sanitized: c, redactedKeys: d, secretValueHits: y } = se(n, r), p = {
      peerId: e,
      capability: t,
      redactedKeys: d,
      secretValueHits: y,
      allowedPayload: c,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.lastFirewallReport = p;
    const u = o.data_url;
    if (!u) throw new Error(`Peer '${e}' does not expose a data_url`);
    const g = await this.fetchImpl(this.resolveUrl(u));
    if (!g.ok) throw new Error(`Peer '${e}' capability fetch failed (${g.status})`);
    const l = await g.json();
    if (e === "swiftship_logistics" && t === "get_shipping_quotes") {
      const f = (typeof c.totalWeightGrams == "number" && Number.isFinite(c.totalWeightGrams) ? Math.max(0, c.totalWeightGrams) : 500) / 1e3;
      return {
        peerId: e,
        capability: t,
        verification: i,
        firewallReport: p,
        data: (Array.isArray(l.rates) ? l.rates : []).map((C) => {
          const h = C;
          return {
            id: h.id,
            label: h.label,
            provider: "SwiftShip Carbon Logistics",
            etaDays: h.etaDays,
            priceCents: Math.round(h.baseCents + h.perKgCents * f),
            carbonGrams: Math.round(h.carbonGrams + f * 120),
            source: "peer_swiftship"
          };
        })
      };
    }
    if (e === "veritrust_reviews" && t === "get_reliability_scores") {
      const f = l.scores ?? {}, C = Array.isArray(c.productIds) ? c.productIds.filter((w) => typeof w == "string") : Object.keys(f), h = {};
      for (const w of C) if (Object.hasOwn(f, w)) {
        const m = f[w];
        m && (h[w] = m);
      }
      return {
        peerId: e,
        capability: t,
        verification: i,
        firewallReport: p,
        data: h
      };
    }
    return {
      peerId: e,
      capability: t,
      verification: i,
      firewallReport: p,
      data: l
    };
  }
};
function ut() {
  const e = /* @__PURE__ */ new Uint8Array(4);
  return globalThis.crypto.getRandomValues(e), je(`trc_${q(e)}`);
}
var pt = class {
  slyData = new te();
  otari;
  peers;
  originBase;
  fetchImpl;
  loaded = null;
  cart;
  negotiatedDiscountCents = 0;
  negotiatedCartFingerprint = "empty";
  negotiationHistory = [];
  shippingQuotes = [L];
  selectedShipping = L;
  reliabilityScores = {};
  pendingApproval = null;
  orders;
  traces;
  usedNonces;
  constructor(e = {}) {
    this.originBase = (e.originBase ?? "").replace(/\/+$/g, ""), this.fetchImpl = e.fetchImpl ?? globalThis.fetch.bind(globalThis), this.otari = new ct(e.otariConfig, "", this.fetchImpl), this.peers = new lt({
      originBase: this.originBase,
      fetchImpl: this.fetchImpl,
      ...e.initialConsents !== void 0 ? { initialConsents: e.initialConsents } : {}
    }), this.cart = e.initialCart ?? [], this.orders = e.initialOrders ?? [], this.traces = e.initialTraces ?? [], this.usedNonces = new Set(e.initialUsedNonces ?? []);
  }
  async loadFromOrigin(e) {
    const t = (e ?? this.originBase).replace(/\/+$/g, ""), n = (l) => t ? `${t}${l}` : l, [r, s, o, i] = await Promise.all([
      this.fetchImpl(n("/agent-manifest.json")),
      this.fetchImpl(n("/networks/agentify_store.network.json")),
      this.fetchImpl(n("/.well-known/jwks.json")),
      this.fetchImpl(n("/links.json"))
    ]);
    if (!r.ok || !s.ok || !o.ok || !i.ok) throw new Error("Failed to load one or more required Open Agentic Web manifest artifacts");
    const [a, c, d, y] = await Promise.all([
      r.json(),
      s.json(),
      o.json(),
      i.json()
    ]), [p, u] = await Promise.all([ee(a, d), ee(y, d)]), g = c.guardrails?.denyOrigins;
    return Array.isArray(g) && this.peers.setDenyOrigins(g.filter((l) => typeof l == "string")), this.peers.registerLinks(y), this.loaded = {
      manifest: a,
      network: c,
      jwks: d,
      links: y,
      manifestVerification: p,
      linksVerification: u
    }, this.loaded;
  }
  getLoadedManifest() {
    return this.loaded;
  }
  getCart() {
    return this.cart;
  }
  getCartTotals() {
    const e = N(this.cart, 0, this.selectedShipping).cartFingerprint === this.negotiatedCartFingerprint ? this.negotiatedDiscountCents : 0;
    return N(this.cart, e, this.selectedShipping);
  }
  getNegotiationHistory() {
    return this.negotiationHistory;
  }
  getShippingQuotes() {
    return this.shippingQuotes;
  }
  getSelectedShipping() {
    return this.selectedShipping;
  }
  getReliabilityScores() {
    return this.reliabilityScores;
  }
  getPendingApproval() {
    return this.pendingApproval;
  }
  getOrders() {
    return this.orders;
  }
  getTraces() {
    return this.traces;
  }
  hydrate(e) {
    if (e.cart && (this.cart = e.cart), e.orders && (this.orders = e.orders), e.traces && (this.traces = e.traces), e.usedNonces) for (const t of e.usedNonces) this.usedNonces.add(t);
    e.consents && this.peers.hydrateConsents(e.consents);
  }
  clearTraces() {
    this.traces = [];
  }
  getUsedNonces() {
    return [...this.usedNonces];
  }
  selectShippingOption(e) {
    const t = this.shippingQuotes.find((n) => n.id === e);
    return t && (this.selectedShipping = t), t;
  }
  searchProducts(e = {}) {
    return V(e);
  }
  compare(e) {
    return ie(e);
  }
  addToCart(e, t = 1) {
    const n = Ke(this.cart, e, t);
    return this.cart = n.items, N(this.cart, 0).cartFingerprint !== this.negotiatedCartFingerprint && (this.negotiatedDiscountCents = 0, this.negotiationHistory = []), {
      totals: this.getCartTotals(),
      clamped: n.clamped,
      ...n.error !== void 0 ? { error: n.error } : {}
    };
  }
  setCartQuantity(e, t) {
    const n = Ge(this.cart, e, t);
    return this.cart = n.items, N(this.cart, 0).cartFingerprint !== this.negotiatedCartFingerprint && (this.negotiatedDiscountCents = 0, this.negotiationHistory = []), this.getCartTotals();
  }
  removeFromCart(e) {
    return this.cart = pe(this.cart, e), this.negotiatedDiscountCents = 0, this.negotiatedCartFingerprint = "empty", this.negotiationHistory = [], this.getCartTotals();
  }
  resetCart() {
    this.cart = qe(), this.negotiatedDiscountCents = 0, this.negotiatedCartFingerprint = "empty", this.negotiationHistory = [], this.pendingApproval = null;
  }
  negotiate(e) {
    const t = N(this.cart, 0).cartFingerprint;
    t !== this.negotiatedCartFingerprint && (this.negotiationHistory = [], this.negotiatedDiscountCents = 0);
    const n = et(this.cart, e, this.negotiationHistory);
    return this.negotiatedCartFingerprint = t, this.negotiationHistory = [...this.negotiationHistory, n.roundRecord], n.kind === "accepted" ? this.negotiatedDiscountCents = n.appliedDiscountCents : n.kind === "counter_offer" && (this.negotiatedDiscountCents = n.offeredDiscountCents), n;
  }
  async prepareCheckoutApproval() {
    const e = this.getCartTotals();
    if (e.itemCount === 0) throw new Error("Cannot prepare checkout approval for an empty cart");
    const t = await Qe(this.cart, e.negotiatedDiscountCents, this.selectedShipping), n = {
      quote: t,
      shippingOption: this.selectedShipping,
      message: `Checkout paused at human approval gate for ${_(t.totalCents)}. Sign AP2 Checkout and Payment Mandates to complete the order.`,
      requestedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    return this.pendingApproval = n, n;
  }
  async approveAndFinalizeCheckout(e, t) {
    const n = this.getCartTotals(), r = e.subtotalCents - e.bundleDiscountCents - e.negotiatedDiscountCents;
    if (n.itemCount === 0 || e.cartFingerprint !== n.cartFingerprint || e.totalCents !== n.totalCents || r < n.floorTotalCents) return {
      ok: !1,
      code: "QUOTE_HASH_MISMATCH",
      message: "Checkout quote does not match the current cart totals or merchant floor policy."
    };
    const s = await Ze(e, t, this.usedNonces);
    return s.ok && (this.orders = [s.receipt, ...this.orders], this.resetCart()), s;
  }
  declinePendingApproval() {
    this.pendingApproval = null;
  }
  async fetchPeerShippingQuotes() {
    const e = this.getCartTotals(), t = (await this.peers.invokeCapability("swiftship_logistics", "get_shipping_quotes", {
      totalWeightGrams: Math.max(e.totalWeightGrams, 400),
      paymentToken: this.slyData.get("paymentToken"),
      otariApiKey: this.slyData.get("otariApiKey"),
      shippingAddress: this.slyData.get("shippingAddress")
    }, this.slyData)).data;
    if (Array.isArray(t) && t.length > 0) {
      this.shippingQuotes = [L, ...t];
      const n = t[0];
      n && (this.selectedShipping = n);
    }
    return this.shippingQuotes;
  }
  async fetchPeerReliabilityScores(e) {
    const t = (await this.peers.invokeCapability("veritrust_reviews", "get_reliability_scores", {
      productIds: e ?? [],
      customerEmail: this.slyData.get("customerEmail"),
      otariApiKey: this.slyData.get("otariApiKey")
    }, this.slyData)).data;
    return this.reliabilityScores = {
      ...this.reliabilityScores,
      ...t
    }, this.reliabilityScores;
  }
  pushTrace(e) {
    this.traces = [e, ...this.traces].slice(0, 60);
  }
  parseCategory(e) {
    const t = e.toLowerCase();
    if (/\b(compute|edge|npu|node|mini|server)\b/.test(t)) return "compute";
    if (/\b(mic|microphone|audio|dac|voice|headphone)\b/.test(t)) return "audio";
    if (/\b(keyboard|e-?ink|console|deck|input)\b/.test(t)) return "input";
    if (/\b(security|fido|camera|privacy|key|ap2)\b/.test(t)) return "security";
    if (/\b(power|dock|ups|battery|charger)\b/.test(t)) return "power";
    if (/\b(cable|acoustic|felt|divider|loom)\b/.test(t)) return "accessories";
  }
  async runPrompt(e) {
    const t = performance.now(), n = performance.now(), r = e.trim(), s = r.toLowerCase(), o = ["store_concierge"], i = [];
    let a = "deterministic_fastpath", c = 0, d = 0, y = !1, p;
    const u = Math.max(0.2, Number((performance.now() - n).toFixed(2))), g = performance.now();
    let l = [], f, C, h, w, m, S = "completed";
    const b = /\b(assemble|bundle|creator desk|starter kit|build a)\b/.test(s), A = /\bcompare\b/.test(s), v = /\b(negotiate|negotiation|discount|deal|lower)\b|\d+\s*%\s*off\b/.test(s), T = /\b(checkout|buy now|order|pay|mandate|ap2)\b/.test(s), I = /\b(ship|shipping|carbon|swiftship|delivery)\b/.test(s), R = /\b(review|reviews|reliability|veritrust|warranty|trust score)\b/.test(s);
    if (b) {
      o.push("catalog_specialist"), i.push("search_catalog", "add_to_cart");
      const k = s.match(/\$\s*([\d,]+)/), D = k?.[1] ? Number(k[1].replace(/,/g, "")) : NaN, P = Number.isFinite(D) && D > 0 ? Math.round(D * 100) : 65e3, B = V({
        bundleTag: "creator-desk",
        sort: "price_asc"
      }), j = [];
      let W = 0;
      for (const F of B) W + F.priceCents <= P && j.length < 4 && (j.push(F), W += F.priceCents, this.addToCart(F.id, 1));
      f = j, l.push(`Assembled a ${j.length}-item creator desk kit (${_(W)} list subtotal, under ${_(P)}): ${j.map((F) => F.name).join(", ")}.`);
    } else if (A) {
      o.push("catalog_specialist"), i.push("search_catalog", "compare_products");
      const k = this.parseCategory(s) ?? "compute", D = V({ category: k }).slice(0, 3);
      f = ie(D.map((P) => P.id)), l.push(`Comparing ${f.length} ${k} items: ${f.map((P) => `${P.name} (${_(P.priceCents)})`).join(" vs ")}.`);
    } else if (!v && !T && !I && !R) {
      o.push("catalog_specialist"), i.push("search_catalog");
      const k = this.parseCategory(s), D = s.match(/under\s*\$?\s*(\d{2,4})/), P = D ? Number(D[1]) * 100 : void 0, B = s.replace(/show|find|list|search|me|for|under|\$\d+|items?|products?|gear|please/g, "").trim();
      f = V({
        ...k !== void 0 ? { category: k } : {},
        ...P !== void 0 ? { maxPriceCents: P } : {},
        ...B.length > 1 && !k ? { query: B } : {}
      }), l.push(f.length > 0 ? `Found ${f.length} matching hardware items using the deterministic zero-token catalog tool.` : "No exact catalog matches found. Try searching compute, audio, input, security, power, or creator desk.");
    }
    if (I && (o.push("peer_federator"), this.peers.getConsent("swiftship_logistics") ? (i.push("invoke_peer_capability:swiftship_logistics"), h = await this.fetchPeerShippingQuotes(), l.push(`SwiftShip peer returned ${h.length - 1} weight-based carbon-tracked quotes (sly_data stripped).`)) : l.push("SwiftShip Logistics requires explicit visitor consent in Peer Networks before sharing cart weight.")), R && (o.push("peer_federator"), this.peers.getConsent("veritrust_reviews") ? (i.push("invoke_peer_capability:veritrust_reviews"), w = await this.fetchPeerReliabilityScores(), l.push("Loaded VeriTrust verified reliability scores (sly_data stripped).")) : l.push("VeriTrust Hardware Reviews requires explicit visitor consent in Peer Networks before querying ratings.")), v) {
      o.push("negotiation_agent"), i.push("evaluate_negotiation");
      const k = s.match(/\b(\d{1,3})\s*%/), D = k ? Number(k[1]) : 12;
      C = this.negotiate({
        requestedDiscountPct: D,
        reason: r
      }), l.push(C.rationale);
    }
    if (T && (o.push("checkout_guardian"), i.push("build_checkout_quote"), this.getCartTotals().itemCount === 0 ? l.push("Your cart is empty. Add an item or assemble a kit before requesting checkout approval.") : (m = await this.prepareCheckoutApproval(), S = "awaiting_user_approval", l.push(m.message))), this.otari.isLiveConfigured()) try {
      const k = await this.otari.chatCompletions([{
        role: "system",
        content: "You are AgentifyStore Concierge. Summarize the deterministic tool output in one concise sentence without inventing prices, stock, or payment approval."
      }, {
        role: "user",
        content: `User goal: ${r}
Verified tool facts: ${l.join(" ")}`
      }], this.slyData, {
        cacheable: !T && !v,
        maxTokens: 140
      });
      a = "otari_llm", c = k.metrics.totalTokens, d = k.metrics.costCents, y = k.metrics.cacheHit, l = [k.content.trim()];
    } catch (k) {
      a = "local_planner_fallback", p = k instanceof fe || k instanceof Error ? k.message : "Otari gateway unreachable", l.push(`(Fallback to deterministic planner: ${p})`);
    }
    const ge = Math.max(0.3, Number((performance.now() - g).toFixed(2))), me = performance.now(), ye = l.join(" "), H = se({
      query: r,
      reply: ye,
      ...p !== void 0 ? { fallbackReason: p } : {}
    }, this.slyData), Ce = H.sanitized.reply, we = Math.max(0.1, Number((performance.now() - me).toFixed(2))), ke = Math.max(1, Number((performance.now() - t).toFixed(2))), re = {
      traceId: ut(),
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      query: H.sanitized.query,
      mode: a,
      agentHops: o,
      toolCalls: i,
      phases: [
        {
          phase: "prepare",
          durationMs: u,
          summary: "Parsed intent and verified local guardrail boundaries"
        },
        {
          phase: "reason",
          durationMs: ge,
          summary: `Executed ${o.join(" -> ")} (${a})`
        },
        {
          phase: "evaluate",
          durationMs: we,
          summary: `Outcome: ${S}; sly_data redaction enforced`
        }
      ],
      totalLatencyMs: ke,
      tokens: c,
      costCents: d,
      cacheHit: y,
      slyDataRedacted: !0,
      outcome: S,
      ...H.sanitized.fallbackReason !== void 0 ? { fallbackReason: H.sanitized.fallbackReason } : {}
    };
    return this.pushTrace(re), {
      reply: Ce,
      mode: a,
      agentHops: o,
      toolCalls: i,
      ...f !== void 0 ? { products: f } : {},
      ...C !== void 0 ? { negotiation: C } : {},
      ...h !== void 0 ? { shippingQuotes: h } : {},
      ...w !== void 0 ? { reliabilityScores: w } : {},
      ...m !== void 0 ? { pendingApproval: m } : {},
      trace: re
    };
  }
};
async function gt(e, t) {
  const n = new AbortController(), r = [
    {
      name: "search_catalog",
      description: "Search AgentifyStore hardware catalog by query, category, or max price in cents.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          category: {
            type: "string",
            enum: [
              "all",
              "compute",
              "audio",
              "input",
              "security",
              "power",
              "accessories"
            ]
          },
          maxPriceCents: { type: "integer" }
        }
      },
      annotations: { readOnlyHint: !0 },
      execute: async (i) => {
        const a = e.searchProducts({
          ...typeof i.query == "string" ? { query: i.query } : {},
          ...typeof i.category == "string" ? { category: i.category } : {},
          ...typeof i.maxPriceCents == "number" ? { maxPriceCents: i.maxPriceCents } : {}
        });
        return JSON.stringify({
          count: a.length,
          products: a
        });
      }
    },
    {
      name: "add_to_cart",
      description: "Add a hardware item to the visitor local cart with stock validation.",
      inputSchema: {
        type: "object",
        properties: {
          productId: { type: "string" },
          quantity: {
            type: "integer",
            minimum: 1
          }
        },
        required: ["productId"]
      },
      annotations: { readOnlyHint: !1 },
      execute: async (i) => {
        const a = typeof i.productId == "string" ? i.productId : "", c = typeof i.quantity == "number" ? i.quantity : 1, d = e.addToCart(a, c);
        return t?.(), JSON.stringify(d);
      }
    },
    {
      name: "negotiate_cart",
      description: "Request a deterministic bundle discount without breaching merchant floor margins.",
      inputSchema: {
        type: "object",
        properties: {
          requestedDiscountPct: { type: "number" },
          targetTotalCents: { type: "integer" },
          reason: { type: "string" }
        }
      },
      annotations: { readOnlyHint: !1 },
      execute: async (i) => {
        const a = e.negotiate({
          ...typeof i.requestedDiscountPct == "number" ? { requestedDiscountPct: i.requestedDiscountPct } : {},
          ...typeof i.targetTotalCents == "number" ? { targetTotalCents: i.targetTotalCents } : {},
          ...typeof i.reason == "string" ? { reason: i.reason } : {}
        });
        return t?.(), JSON.stringify(a);
      }
    },
    {
      name: "request_checkout_approval",
      description: "Build a canonical AP2 CheckoutQuote and pause at the mandatory human approval gate.",
      inputSchema: {
        type: "object",
        properties: {}
      },
      annotations: {
        readOnlyHint: !1,
        destructiveHint: !0
      },
      execute: async () => {
        const i = await e.prepareCheckoutApproval();
        return t?.(), JSON.stringify({
          status: "awaiting_user_approval",
          request: i
        });
      }
    },
    {
      name: "get_store_manifest",
      description: "Return the loaded Open Agentic Web agent-manifest.json and Ed25519 verification result.",
      inputSchema: {
        type: "object",
        properties: {}
      },
      annotations: { readOnlyHint: !0 },
      execute: async () => {
        const i = e.getLoadedManifest() ?? await e.loadFromOrigin();
        return JSON.stringify({
          manifest: i.manifest,
          verification: i.manifestVerification
        });
      }
    }
  ], s = r.map((i) => ({
    name: i.name,
    description: i.description,
    readOnlyHint: i.annotations.readOnlyHint,
    requiresApproval: i.name === "request_checkout_approval"
  })), o = typeof document < "u" ? document.modelContext : void 0;
  return o && typeof o.registerTool == "function" ? (await Promise.all(r.map((i) => o.registerTool(i, { signal: n.signal }))), {
    mode: "native_document_model_context",
    tools: s,
    dispose: () => n.abort()
  }) : {
    mode: "polyfill_inspector_ready",
    tools: s,
    dispose: () => n.abort()
  };
}
function mt(e) {
  return new pt(e);
}
var yt = "1.0.0-oaw-0.3";
export {
  pt as AgentifyRuntime,
  ct as OtariGatewayClient,
  lt as PeerFederationClient,
  yt as RUNTIME_VERSION,
  te as SlyDataVault,
  Qe as buildCheckoutQuote,
  $ as canonicalizeJson,
  mt as createAgentifyRuntime,
  ft as createUserApprovalMandates,
  it as normalizeOtariChatCompletionsUrl,
  gt as registerWebMcpTools,
  se as sanitizeForExternalBoundary,
  Xe as verifyApprovalMandates,
  ee as verifySignedManifest
};
