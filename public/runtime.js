function bt(e, t) {
  return e === t ? 0 : e < t ? -1 : 1;
}
function rt(e) {
  for (let t = 0; t < e.length; t += 1) {
    const r = e.charCodeAt(t);
    if (r >= 55296 && r <= 56319) {
      const n = t + 1 < e.length ? e.charCodeAt(t + 1) : 0;
      if (n < 56320 || n > 57343) throw new TypeError("RFC 8785 JCS forbids unpaired high UTF-16 surrogates");
      t += 1;
    } else if (r >= 56320 && r <= 57343) throw new TypeError("RFC 8785 JCS forbids unpaired low UTF-16 surrogates");
  }
}
function je(e, t) {
  if (e === null) return "null";
  switch (typeof e) {
    case "boolean":
      return e ? "true" : "false";
    case "number":
      if (!Number.isFinite(e)) throw new TypeError(`RFC 8785 JCS cannot serialize non-finite number: ${String(e)}`);
      return Object.is(e, -0) ? "0" : JSON.stringify(e);
    case "string":
      return rt(e), JSON.stringify(e);
    case "object":
      if (t.has(e)) throw new TypeError("RFC 8785 JCS cannot serialize circular structures");
      t.add(e);
      try {
        if (Array.isArray(e)) {
          const i = [];
          for (let o = 0; o < e.length; o += 1) {
            const a = e[o];
            i.push(a === void 0 || typeof a == "function" || typeof a == "symbol" ? "null" : je(a, t));
          }
          return `[${i.join(",")}]`;
        }
        const r = e, n = Object.keys(r).sort(bt), s = [];
        for (const i of n) {
          rt(i);
          const o = r[i];
          o === void 0 || typeof o == "function" || typeof o == "symbol" || s.push(`${JSON.stringify(i)}:${je(o, t)}`);
        }
        return `{${s.join(",")}}`;
      } finally {
        t.delete(e);
      }
    default:
      throw new TypeError(`RFC 8785 JCS cannot serialize value of type ${typeof e}`);
  }
}
function B(e) {
  return je(e, /* @__PURE__ */ new Set());
}
var Ct = new TextEncoder(), vt = new TextDecoder(), _t = /* @__PURE__ */ new Set([
  "d",
  "p",
  "q",
  "dp",
  "dq",
  "qi",
  "k"
]);
function ie(e) {
  const t = [e], r = /* @__PURE__ */ new WeakSet();
  for (; t.length > 0; ) {
    const n = t.pop();
    if (!(typeof n != "object" || n === null) && !r.has(n)) {
      if (r.add(n), Array.isArray(n)) {
        for (const s of n) t.push(s);
        continue;
      }
      for (const [s, i] of Object.entries(n)) {
        if (_t.has(s) && typeof i == "string" && i.length >= 24 || typeof i == "string" && i.includes("PRIVATE KEY-----")) return !0;
        t.push(i);
      }
    }
  }
  return !1;
}
function N(e) {
  return typeof e == "object" && e !== null && !Array.isArray(e);
}
function q(e) {
  const t = Ct.encode(e), r = new ArrayBuffer(t.byteLength), n = new Uint8Array(r);
  return n.set(t), n;
}
function Y(e) {
  let t = "";
  for (let r = 0; r < e.byteLength; r += 1) t += String.fromCharCode(e[r] ?? 0);
  return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function ke(e) {
  let t = "";
  for (let r = 0; r < e.byteLength; r += 1) t += (e[r] ?? 0).toString(16).padStart(2, "0");
  return t;
}
function ae(e) {
  if (!/^[A-Za-z0-9_-]*$/.test(e)) throw new Error("Invalid base64url character");
  const t = e.replace(/-/g, "+").replace(/_/g, "/"), r = (4 - t.length % 4) % 4, n = t + "=".repeat(r), s = atob(n), i = new ArrayBuffer(s.length), o = new Uint8Array(i);
  for (let a = 0; a < s.length; a += 1) o[a] = s.charCodeAt(a);
  return o;
}
async function J(e) {
  const t = typeof e == "string" ? q(e) : (() => {
    const n = new ArrayBuffer(e.byteLength), s = new Uint8Array(n);
    return s.set(e), s;
  })(), r = await globalThis.crypto.subtle.digest("SHA-256", t);
  return ke(new Uint8Array(r));
}
function St(e) {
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
async function At(e) {
  const t = await globalThis.crypto.subtle.generateKey({ name: "Ed25519" }, !0, ["sign", "verify"]), r = await globalThis.crypto.subtle.exportKey("jwk", t.publicKey), n = await globalThis.crypto.subtle.exportKey("jwk", t.privateKey);
  if (typeof r.x != "string" || typeof n.d != "string") throw new Error("Exported Ed25519 JWK missing required x or d parameter");
  const s = {
    kty: "OKP",
    crv: "Ed25519",
    x: r.x,
    kid: e,
    use: "sig",
    alg: "EdDSA"
  };
  return {
    publicJwk: s,
    privateJwk: {
      ...s,
      d: n.d
    }
  };
}
async function Et(e) {
  return globalThis.crypto.subtle.importKey("jwk", {
    kty: e.kty,
    crv: e.crv,
    x: e.x,
    d: e.d,
    ext: !0
  }, { name: "Ed25519" }, !1, ["sign"]);
}
async function $t(e) {
  return globalThis.crypto.subtle.importKey("jwk", {
    kty: e.kty,
    crv: e.crv,
    x: e.x,
    ext: !0
  }, { name: "Ed25519" }, !1, ["verify"]);
}
function pt(e) {
  const t = {};
  for (const [r, n] of Object.entries(e))
    r !== "signatures" && (t[r] = n);
  return t;
}
async function Tt(e, t, r = "2026-12-20T00:00:00Z") {
  const n = pt(e), s = B(n), i = {
    alg: "EdDSA",
    kid: t.kid,
    typ: "JWS",
    canon: "jcs-rfc8785",
    iat: r
  }, o = Y(q(B(i))), a = q(`${o}.${Y(q(s))}`), c = await Et(t), p = await globalThis.crypto.subtle.sign({ name: "Ed25519" }, c, a);
  return {
    protected: o,
    signature: Y(new Uint8Array(p))
  };
}
async function he(e, t, r) {
  const n = await Tt(e, t, r);
  return {
    ...e,
    signatures: [n]
  };
}
function Pt(e) {
  try {
    const t = JSON.parse(vt.decode(ae(e)));
    if (typeof t != "object" || t === null) return null;
    const r = t;
    return r.alg !== "EdDSA" || r.typ !== "JWS" || r.canon !== "jcs-rfc8785" || typeof r.kid != "string" || typeof r.iat != "string" ? null : {
      alg: "EdDSA",
      kid: r.kid,
      typ: "JWS",
      canon: "jcs-rfc8785",
      iat: r.iat
    };
  } catch {
    return null;
  }
}
function Ot(e) {
  const t = e.signatures;
  if (!Array.isArray(t) || t.length === 0) return null;
  const r = t[0];
  if (typeof r != "object" || r === null) return null;
  const n = r;
  return typeof n.protected != "string" || typeof n.signature != "string" ? null : {
    protected: n.protected,
    signature: n.signature
  };
}
async function V(e, t) {
  if (typeof e != "object" || e === null || Array.isArray(e)) return {
    ok: !1,
    reason: "Manifest is not a JSON object"
  };
  const r = e, n = Ot(r);
  if (!n) return {
    ok: !1,
    reason: "Missing JWS signatures array"
  };
  const s = Pt(n.protected);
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
  const i = t.keys.find((o) => typeof o == "object" && o !== null && o.kid === s.kid);
  if (!i) return {
    ok: !1,
    kid: s.kid,
    alg: s.alg,
    reason: `Unknown key id '${s.kid}' in JWKS`
  };
  try {
    const o = St(i), a = pt(r), c = B(a), p = Y(q(c)), m = q(`${n.protected}.${p}`), l = ae(n.signature), u = await $t(o), h = await globalThis.crypto.subtle.verify({ name: "Ed25519" }, u, l, m), g = await J(c);
    return h ? {
      ok: !0,
      kid: s.kid,
      alg: s.alg,
      payloadSha256: g
    } : {
      ok: !1,
      kid: s.kid,
      alg: s.alg,
      payloadSha256: g,
      reason: "Ed25519 signature verification failed"
    };
  } catch (o) {
    return {
      ok: !1,
      kid: s.kid,
      alg: s.alg,
      reason: o instanceof Error ? o.message : "Unexpected signature verification error"
    };
  }
}
var xt = "1.0.0";
var Dt = "2026-12-20T00:00:00Z", Nt = [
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
], Mt = {
  schemaVersion: xt,
  currency: "USD",
  updatedAt: Dt,
  products: Nt
};
function jt(e) {
  return /^prod_[a-z0-9_]+$/.test(e);
}
function It(e) {
  return /^AFS-[A-Z]{2}-[A-Z0-9]{4}$/.test(e);
}
function Rt(e) {
  if (!/^ord_[a-zA-Z0-9_-]+$/.test(e)) throw new Error(`Invalid OrderId: '${e}'`);
  return e;
}
function Ft(e) {
  if (!/^mnd_[a-zA-Z0-9_-]+$/.test(e)) throw new Error(`Invalid MandateId: '${e}'`);
  return e;
}
function Ut(e) {
  if (!/^[a-f0-9]{64}$/.test(e)) throw new Error(`Invalid QuoteHash: '${e}'`);
  return e;
}
function qt(e) {
  if (e.trim().length === 0) throw new Error("TraceId cannot be empty");
  return e;
}
function R(e) {
  const t = e < 0 ? "-" : "", r = Math.abs(Math.round(e)), n = Math.floor(r / 100), s = r % 100;
  return `${t}$${n.toLocaleString("en-US")}.${s.toString().padStart(2, "0")}`;
}
var Ht = /* @__PURE__ */ new Set([
  "compute",
  "audio",
  "input",
  "security",
  "power",
  "accessories"
]), Lt = /* @__PURE__ */ new Set([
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
function Bt(e) {
  if (!Ht.has(e)) throw new Error(`Unknown product category '${e}'`);
  return e;
}
function Kt(e) {
  if (!Lt.has(e)) throw new Error(`Unknown artwork variant '${e}'`);
  return e;
}
function Vt() {
  return Mt.products.map((e) => {
    if (!jt(e.id)) throw new Error(`Invalid catalog product id '${e.id}'`);
    if (!It(e.sku)) throw new Error(`Invalid catalog sku '${e.sku}'`);
    if (!Number.isInteger(e.priceCents) || !Number.isInteger(e.minFloorCents) || e.minFloorCents <= 0 || e.minFloorCents > e.priceCents) throw new Error(`Invalid integer-cent pricing on '${e.id}'`);
    if (!Number.isInteger(e.stock) || e.stock < 0) throw new Error(`Invalid stock count on '${e.id}'`);
    const t = {};
    for (const [r, n] of Object.entries(e.specs)) typeof n == "string" && (t[r] = n);
    return {
      id: e.id,
      sku: e.sku,
      name: e.name,
      category: Bt(e.category),
      tagline: e.tagline,
      description: e.description,
      priceCents: e.priceCents,
      minFloorCents: e.minFloorCents,
      stock: e.stock,
      weightGrams: e.weightGrams,
      bundleTags: e.bundleTags,
      specs: t,
      artworkVariant: Kt(e.artworkVariant)
    };
  });
}
var Ue = Vt();
function be(e) {
  const { minFloorCents: t, ...r } = e;
  return r;
}
var Pr = Ue.map(be);
function Ce(e) {
  return Ue.find((t) => t.id === e);
}
function fe(e = {}) {
  const t = e.query?.trim().toLowerCase() ?? "", r = t.length > 0 ? t.split(/\s+/) : [], n = [...Ue.filter((s) => {
    if (e.category && e.category !== "all" && s.category !== e.category || e.maxPriceCents !== void 0 && s.priceCents > e.maxPriceCents || e.bundleTag && !s.bundleTags.includes(e.bundleTag)) return !1;
    if (r.length > 0) {
      const i = [
        s.name,
        s.sku,
        s.tagline,
        s.description,
        s.category,
        ...s.bundleTags,
        ...Object.keys(s.specs),
        ...Object.values(s.specs)
      ].join(" ").toLowerCase();
      if (!r.every((o) => i.includes(o))) return !1;
    }
    return !0;
  })];
  switch (e.sort ?? "featured") {
    case "price_asc":
      n.sort((s, i) => s.priceCents - i.priceCents);
      break;
    case "price_desc":
      n.sort((s, i) => i.priceCents - s.priceCents);
      break;
    case "name":
      n.sort((s, i) => s.name.localeCompare(i.name));
  }
  return n.map(be);
}
function nt(e) {
  const t = [...new Set(e)].slice(0, 4), r = [];
  for (const n of t) {
    const s = Ce(n);
    s && r.push(be(s));
  }
  return r;
}
var I = {
  id: "standard_store",
  label: "Standard Ground Shipping",
  provider: "AgentifyStore Direct",
  etaDays: 5,
  priceCents: 900,
  carbonGrams: 340,
  source: "default_store"
};
function Wt(e, t, r = 1) {
  const n = Ce(t);
  if (!n) return {
    items: e,
    clamped: !1,
    error: `Unknown product '${t}'`
  };
  if (!Number.isInteger(r) || r <= 0) return {
    items: e,
    clamped: !1,
    error: "Quantity must be a positive integer"
  };
  const s = e.find((c) => c.productId === n.id), i = (s?.quantity ?? 0) + r, o = Math.min(i, n.stock), a = o !== i;
  return o === 0 ? {
    items: e,
    clamped: !0,
    error: `${n.name} is currently out of stock`
  } : s ? {
    items: e.map((c) => c.productId === n.id ? {
      productId: c.productId,
      quantity: o
    } : c),
    clamped: a
  } : {
    items: [...e, {
      productId: n.id,
      quantity: o
    }],
    clamped: a
  };
}
function Jt(e, t, r) {
  const n = Ce(t);
  if (!n) return {
    items: e,
    clamped: !1,
    error: `Unknown product '${t}'`
  };
  if (!Number.isInteger(r)) return {
    items: e,
    clamped: !1,
    error: "Quantity must be an integer"
  };
  if (r <= 0) return {
    items: ht(e, t),
    clamped: !1
  };
  const s = Math.min(r, n.stock);
  return e.some((i) => i.productId === t) ? {
    items: e.map((i) => i.productId === t ? {
      productId: t,
      quantity: s
    } : i),
    clamped: s !== r
  } : {
    items: [...e, {
      productId: t,
      quantity: s
    }],
    clamped: s !== r
  };
}
function ht(e, t) {
  return e.filter((r) => r.productId !== t);
}
function Gt() {
  return [];
}
function zt(e) {
  return [...e].filter((t) => t.quantity > 0).sort((t, r) => t.productId.localeCompare(r.productId)).map((t) => `${t.productId}:${t.quantity}`).join("|") || "empty";
}
function L(e, t = 0, r = I) {
  const n = [], s = /* @__PURE__ */ new Set();
  let i = 0, o = 0, a = 0, c = 0;
  for (const C of e) {
    if (C.quantity <= 0) continue;
    const v = Ce(C.productId);
    if (!v) continue;
    const E = Math.min(C.quantity, v.stock);
    if (E <= 0) continue;
    const T = v.priceCents * E, k = v.minFloorCents * E, $ = v.weightGrams * E;
    s.add(v.category), i += E, o += T, a += k, c += $, n.push({
      product: be(v),
      quantity: E,
      unitPriceCents: v.priceCents,
      lineSubtotalCents: T,
      lineFloorCents: k,
      lineWeightGrams: $
    });
  }
  const p = Math.max(0, o - a), m = i >= 3 || s.size >= 2 ? Math.floor(o * 500 / 1e4) : 0, l = Math.min(m, p), u = Number.isFinite(t) ? Math.max(0, Math.round(t)) : 0, h = Math.max(0, p - l), g = Math.min(u, h), d = l + g, y = Math.max(0, o - d), f = y > 0 ? Math.round(y * 825 / 1e4) : 0, b = i === 0 ? 0 : Math.max(0, Math.round(r.priceCents)), w = y + f + b;
  return {
    items: n,
    itemCount: i,
    uniqueCategories: s.size,
    subtotalCents: o,
    floorTotalCents: a,
    bundleDiscountCents: l,
    negotiatedDiscountCents: g,
    totalDiscountCents: d,
    taxableCents: y,
    taxCents: f,
    shippingCents: b,
    totalCents: w,
    totalWeightGrams: c,
    cartFingerprint: zt(e)
  };
}
var st = new TextDecoder(), ce = 6e5, Oe = 5e3;
async function Qt() {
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
function it(e) {
  const t = new Uint8Array(e);
  return globalThis.crypto.getRandomValues(t), ke(t);
}
function Yt(e) {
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
function xe(e, t) {
  if (typeof e != "object" || e === null) return !1;
  const r = e;
  return r.kty === "EC" && r.crv === "P-256" && r.x === t.x && r.y === t.y;
}
async function Xt(e, t = 0, r = I, n = Date.now()) {
  const s = L(e, t, r);
  if (s.itemCount === 0) throw new Error("Cannot build checkout quote for an empty cart");
  const i = s.items.map((p) => ({
    productId: p.product.id,
    sku: p.product.sku,
    name: p.product.name,
    quantity: p.quantity,
    unitPriceCents: p.unitPriceCents,
    lineSubtotalCents: p.lineSubtotalCents
  })), o = {
    version: "ap2-quote-v1",
    currency: "USD",
    lines: i,
    subtotalCents: s.subtotalCents,
    bundleDiscountCents: s.bundleDiscountCents,
    negotiatedDiscountCents: s.negotiatedDiscountCents,
    shippingOptionId: r.id,
    shippingLabel: r.label,
    shippingCents: s.shippingCents,
    taxCents: s.taxCents,
    totalCents: s.totalCents,
    cartFingerprint: s.cartFingerprint,
    issuedAt: new Date(n).toISOString(),
    expiresAt: new Date(n + ce).toISOString()
  }, a = Ut(await J(B(o))), c = await J(B(i));
  return {
    ...o,
    quoteHash: a,
    lineItemsHash: c
  };
}
async function ot(e, t, r) {
  const n = Y(q(B({
    alg: "ES256",
    typ: r
  }))), s = Y(q(B(e))), i = q(`${n}.${s}`), o = await globalThis.crypto.subtle.sign({
    name: "ECDSA",
    hash: { name: "SHA-256" }
  }, t, i);
  return `${n}.${s}.${Y(new Uint8Array(o))}`;
}
async function at(e, t, r) {
  if (typeof e != "string" || typeof t != "object" || t === null) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: `Malformed ${r} token or public key`
  };
  const n = t;
  if (n.kty !== "EC" || n.crv !== "P-256" || typeof n.x != "string" || typeof n.y != "string") return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "Invalid ECDSA P-256 buyerPublicJwk"
  };
  const s = e.split(".");
  if (s.length !== 3) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: `Malformed ${r} token`
  };
  const [i, o, a] = s;
  if (!i || !o || !a) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: `Empty segment in ${r} token`
  };
  try {
    const c = JSON.parse(st.decode(ae(i)));
    if (typeof c != "object" || c === null) return {
      ok: !1,
      code: "INVALID_FORMAT",
      message: "Invalid AP2 JWT header object"
    };
    const p = c;
    if (p.alg !== "ES256" || p.typ !== r) return {
      ok: !1,
      code: "INVALID_FORMAT",
      message: `Unexpected AP2 JWT header for ${r}`
    };
    const m = await globalThis.crypto.subtle.importKey("jwk", {
      kty: "EC",
      crv: "P-256",
      x: n.x,
      y: n.y,
      ext: !0
    }, {
      name: "ECDSA",
      namedCurve: "P-256"
    }, !1, ["verify"]);
    if (!await globalThis.crypto.subtle.verify({
      name: "ECDSA",
      hash: { name: "SHA-256" }
    }, m, ae(a), q(`${i}.${o}`))) return {
      ok: !1,
      code: "SIGNATURE_INVALID",
      message: `ECDSA P-256 signature failed for ${r}`
    };
    const l = JSON.parse(st.decode(ae(o)));
    return typeof l != "object" || l === null || Array.isArray(l) ? {
      ok: !1,
      code: "INVALID_FORMAT",
      message: "AP2 payload must be a JSON object"
    } : {
      ok: !0,
      payload: l
    };
  } catch (c) {
    return {
      ok: !1,
      code: "SIGNATURE_INVALID",
      message: c instanceof Error ? c.message : "AP2 verification error"
    };
  }
}
async function Or(e, t, r, n = Date.now(), s = ce) {
  const i = r ?? await Qt(), o = Ft(`mnd_${it(8)}`), a = it(16), c = new Date(n).toISOString(), p = new Date(n + s).toISOString(), m = await ot({
    jti: o,
    quoteHash: e.quoteHash,
    lineItemsHash: e.lineItemsHash,
    totalCents: e.totalCents,
    currency: e.currency,
    nonce: a,
    iat: c,
    exp: p,
    cnf: { jwk: i.publicJwk },
    human_presence: !0
  }, i.privateKey, "ap2+checkout+sd-jwt"), l = await J(m);
  return {
    mandateId: o,
    checkoutMandateSdJwt: m,
    paymentMandateSdJwt: await ot({
      jti: `${o}_pay`,
      checkoutMandateHash: l,
      quoteHash: e.quoteHash,
      maxAmountCents: e.totalCents,
      currency: e.currency,
      paymentRail: t,
      nonce: a,
      iat: c,
      exp: p,
      cnf: { jwk: i.publicJwk }
    }, i.privateKey, "ap2+payment+sd-jwt"),
    buyerPublicJwk: i.publicJwk,
    paymentMethodLabel: t,
    nonce: a,
    issuedAt: c,
    expiresAt: p
  };
}
async function Zt(e, t, r, n = Date.now(), s) {
  if (!t) return {
    ok: !1,
    code: "MISSING_MANDATE",
    message: "Checkout requires human-signed AP2 Checkout and Payment Mandates."
  };
  if (s && !xe(t.buyerPublicJwk, s)) return {
    ok: !1,
    code: "SIGNATURE_INVALID",
    message: "AP2 mandate key does not match the trusted buyer session key."
  };
  const i = await at(t.checkoutMandateSdJwt, t.buyerPublicJwk, "ap2+checkout+sd-jwt");
  if (!i.ok) return i;
  const o = await at(t.paymentMandateSdJwt, t.buyerPublicJwk, "ap2+payment+sd-jwt");
  if (!o.ok) return o;
  const a = i.payload, c = o.payload, p = a.nonce;
  if (typeof p != "string" || p.length < 8 || c.nonce !== p || t.nonce !== p) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate nonce mismatch"
  };
  if (r.has(p)) return {
    ok: !1,
    code: "REPLAYED_NONCE",
    message: "AP2 mandate nonce has already been consumed"
  };
  const m = a.cnf, l = c.cnf;
  if (!xe(m?.jwk, t.buyerPublicJwk) || !xe(l?.jwk, t.buyerPublicJwk)) return {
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
  const u = typeof a.iat == "string" ? Date.parse(a.iat) : NaN, h = typeof c.iat == "string" ? Date.parse(c.iat) : NaN, g = typeof e.issuedAt == "string" ? Date.parse(e.issuedAt) : NaN, d = typeof a.exp == "string" ? Date.parse(a.exp) : NaN, y = typeof c.exp == "string" ? Date.parse(c.exp) : NaN, f = typeof e.expiresAt == "string" ? Date.parse(e.expiresAt) : NaN;
  if (!Number.isFinite(u) || !Number.isFinite(h) || !Number.isFinite(g) || !Number.isFinite(d) || !Number.isFinite(y) || !Number.isFinite(f)) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate or quote contains an invalid timestamp"
  };
  if (u > n + Oe || h > n + Oe || g > n + Oe || u > d || h > y || g > f) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate issuedAt timestamp is invalid"
  };
  if (d - u > ce || y - h > ce || f - g > ce) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate or quote TTL exceeds maximum allowed window"
  };
  if (t.issuedAt !== a.iat || t.expiresAt !== a.exp) return {
    ok: !1,
    code: "INVALID_FORMAT",
    message: "AP2 mandate bundle timestamps do not match signed claims"
  };
  if (n > d || n > y || n > f) return {
    ok: !1,
    code: "EXPIRED",
    message: "AP2 mandate or checkout quote has expired"
  };
  const b = await J(B(Yt(e))), w = await J(B(e.lines));
  if (b !== e.quoteHash || e.lineItemsHash !== w || a.quoteHash !== b || c.quoteHash !== b || a.lineItemsHash !== w) return {
    ok: !1,
    code: "QUOTE_HASH_MISMATCH",
    message: "Cart or quote payload changed after the buyer signed the AP2 mandate."
  };
  const C = await J(t.checkoutMandateSdJwt);
  if (c.checkoutMandateHash !== C) return {
    ok: !1,
    code: "SIGNATURE_INVALID",
    message: "Payment mandate is not cryptographically bound to the checkout mandate."
  };
  const v = c.maxAmountCents, E = a.totalCents;
  return !Number.isInteger(e.totalCents) || e.totalCents <= 0 || !Number.isInteger(v) || !Number.isInteger(E) || E !== e.totalCents || v < e.totalCents || a.currency !== e.currency || c.currency !== e.currency ? {
    ok: !1,
    code: "AMOUNT_EXCEEDED",
    message: "Authorized AP2 payment mandate amount does not cover the checkout quote total."
  } : {
    ok: !0,
    mandateId: t.mandateId,
    nonce: p,
    quoteHash: e.quoteHash,
    verifiedAt: new Date(n).toISOString()
  };
}
var ge = 1048576;
function ft(e) {
  return e.toLowerCase().replace(/^\[|\]$/g, "");
}
function gt(e) {
  const t = ft(e);
  return t === "localhost" || t === "127.0.0.1" || t === "::1";
}
function er(e) {
  const t = ft(e);
  if (t === "metadata.google.internal" || gt(t) || /^127\./.test(t) || /^10\./.test(t) || /^192\.168\./.test(t) || /^169\.254\./.test(t) || /^0\./.test(t)) return !0;
  const r = /^172\.(\d{1,3})\./.exec(t);
  return !!(r && Number(r[1]) >= 16 && Number(r[1]) <= 31);
}
function tr(e, t) {
  const r = e.trim().replace(/\/+$/g, "");
  if (r === "") return "";
  if (r.includes("\\") || r.startsWith("//")) throw new Error("Audit origin must be a valid HTTPS URL (or localhost HTTP when enabled)");
  const n = new URL(r);
  if (n.username || n.password) throw new Error("Audit origin must not contain credentials");
  const s = gt(n.hostname);
  if (n.protocol === "http:") {
    if (!t || !s) throw new Error(`Disallowed audit origin protocol '${n.protocol}'; HTTPS is required`);
  } else {
    if (n.protocol !== "https:") throw new Error(`Disallowed audit origin protocol '${n.protocol}'; HTTPS is required`);
    if (er(n.hostname) && !(t && s)) throw new Error(`Private or metadata host '${n.hostname}' is blocked`);
  }
  return n.origin + n.pathname.replace(/\/+$/g, "");
}
function rr(e, t) {
  if (t.includes("\\") || t.startsWith("//")) throw new Error("Manifest resource path must not contain backslashes or protocol-relative prefix");
  if (!e) {
    if (/^\/(?!\/)/.test(t)) return t;
    throw new Error("Cross-origin manifest resource rejected on same-origin audit");
  }
  const r = new URL(e + "/"), n = /^\/(?!\/)/.test(t) ? new URL(`${e}${t}`) : new URL(t, r);
  if (n.origin !== r.origin) throw new Error(`Manifest resource origin '${n.origin}' must match '${r.origin}'`);
  if (n.username || n.password) throw new Error("Manifest resource URL must not contain credentials");
  return n.toString();
}
async function j(e, t) {
  try {
    const r = await t(e, {
      redirect: "manual",
      signal: AbortSignal.timeout(8e3)
    });
    if (r.status >= 300 && r.status < 400) return {
      ok: !1,
      detail: `Unexpected HTTP redirect (${r.status}) for ${e}`
    };
    if (!r.ok) return {
      ok: !1,
      detail: `HTTP ${r.status} fetching ${e}`
    };
    const n = Number(r.headers.get("content-length") ?? "0");
    if (Number.isFinite(n) && n > ge) return {
      ok: !1,
      detail: `Response exceeds ${ge} byte limit`
    };
    const s = await r.text();
    return s.length > ge ? {
      ok: !1,
      detail: `Response exceeds ${ge} byte limit`
    } : {
      ok: !0,
      status: r.status,
      text: s,
      headers: r.headers
    };
  } catch (r) {
    return {
      ok: !1,
      detail: r instanceof Error ? r.message : "Network error"
    };
  }
}
function H(e) {
  try {
    const t = JSON.parse(e);
    return N(t) ? t : null;
  } catch {
    return null;
  }
}
function me(e) {
  return Array.isArray(e) && e.length > 0 && e.every((t) => typeof t == "string" && t.trim().length > 0);
}
async function xr(e, t = globalThis.fetch.bind(globalThis), r = {}) {
  const n = typeof window < "u" && window.location?.protocol !== "https:", s = tr(e, r.allowLocalhost ?? n), i = (_) => s ? `${s}${_}` : _, o = [], [a, c, p, m, l, u, h, g, d, y] = await Promise.all([
    j(i("/agent-manifest.json"), t),
    j(i("/.well-known/agent-manifest.json"), t),
    j(i("/.well-known/jwks.json"), t),
    j(i("/links.json"), t),
    j(i("/runtime.js"), t),
    j(i("/.well-known/agent-card.json"), t),
    j(i("/.well-known/ucp"), t),
    j(i("/.well-known/ai-catalog.json"), t),
    j(i("/.well-known/ard.json"), t),
    j(i("/.well-known/agentfacts.json"), t)
  ]), f = a.ok ? H(a.text) : null, b = !!(f && (f.awp_version === "0.3" || f.schema_version === "0.3") && typeof f.front_agent == "string" && f.front_agent.length > 0 && !ie(f));
  o.push({
    id: "oaw-manifest",
    stageOneRequired: !0,
    label: "OAW 0.3 /agent-manifest.json",
    status: b ? "pass" : "fail",
    detail: b ? `Profile 0.3 valid; front_agent=${String(f?.front_agent)}` : a.ok ? ie(f) ? "Private key material detected in /agent-manifest.json" : 'Missing awp_version/schema_version "0.3" or front_agent' : a.detail
  });
  const w = !!(a.ok && c.ok && a.text === c.text);
  o.push({
    id: "well-known-parity",
    stageOneRequired: !1,
    label: "Root & .well-known manifest parity",
    status: w ? "pass" : "fail",
    detail: w ? "Byte-identical root and /.well-known/agent-manifest.json" : c.ok ? "Root and /.well-known/agent-manifest.json differ" : c.detail
  });
  const C = p.ok ? H(p.text) : null, v = !!(C && Array.isArray(C.keys)), E = C ? ie(C) : !1, T = C && v && !E ? { keys: C.keys } : null, k = async (_) => _ ? ie(_) ? {
    ok: !1,
    reason: "Private key scalar detected in artifact"
  } : T ? V(_, T) : {
    ok: !1,
    reason: E ? "Private scalar detected in JWKS" : p.ok ? "Invalid JWKS" : p.detail
  } : {
    ok: !1,
    reason: "Missing or invalid JSON document"
  }, $ = await k(f);
  o.push({
    id: "ed25519-provenance",
    stageOneRequired: !1,
    label: "Ed25519 JWS provenance & clean JWKS",
    status: $.ok ? "pass" : "fail",
    detail: $.ok ? `Verified ${$.alg ?? "EdDSA"} (kid: ${$.kid ?? "unknown"}); zero private keys` : $.reason ?? "Signature verification failed"
  });
  const x = m.ok ? H(m.text) : null, K = await k(x), de = !!(x && K.ok && x.default_consent_required === !0 && x.sly_data_stripping === !0 && Array.isArray(x.peers));
  o.push({
    id: "peer-links-policy",
    stageOneRequired: !1,
    label: "Signed /links.json with consent & sly_data policy",
    status: de ? "pass" : "fail",
    detail: de ? `${(x?.peers).length} peer(s); consent & sly_data stripping enabled` : m.ok ? K.reason ?? "Missing default_consent_required or sly_data_stripping" : m.detail
  });
  const te = l.ok ? l.text : "", ve = l.ok ? /^\s*(?:import|export)\s*(?:[^'"]*from\s*)?['"][^./]/m.test(te) : !0, G = l.ok && te.length > 0 && !ve;
  o.push({
    id: "browser-runtime",
    stageOneRequired: !0,
    label: "Standalone ESM /runtime.js",
    status: G ? "pass" : "fail",
    detail: G ? `${te.length.toLocaleString("en-US")} bytes; zero bare static imports` : l.ok ? "Runtime bundle contains bare static import" : l.detail
  });
  const ue = typeof f?.network_definition == "string" ? f.network_definition : "";
  let re = !1, ne = "Missing network_definition in manifest";
  if (ue) try {
    const _ = await j(rr(s, ue), t), Te = _.ok ? H(_.text) : null, et = Array.isArray(Te?.nodes) ? Te.nodes : [], Pe = typeof f?.front_agent == "string" ? f.front_agent : "", kt = et.some((tt) => N(tt) && tt.name === Pe);
    re = !!(Te && kt), ne = re ? `${et.length} node(s); front agent '${Pe}' reachable` : _.ok ? `Compiled graph missing front_agent '${Pe}'` : _.detail;
  } catch (_) {
    ne = _ instanceof Error ? _.message : "Invalid network_definition URL";
  }
  o.push({
    id: "compiled-network",
    stageOneRequired: !0,
    label: "Neuro SAN compiled network graph",
    status: re ? "pass" : "fail",
    detail: ne
  });
  const X = N(f?.guardrails) ? f.guardrails : null, S = X?.require_human_approval_for, P = X?.sly_data_private_keys, O = X?.prompt_injection_defense === !0, z = $.ok && me(S) && me(P) && O;
  o.push({
    id: "safety-guardrails",
    stageOneRequired: !1,
    label: "Human gate, sly_data & prompt-injection guardrails",
    status: z ? "pass" : "fail",
    detail: z ? `${S.length} approval-gated tool(s), ${P.length} private key rule(s), injection defense ON` : "Guardrails missing signature, non-empty approval tools/sly_data keys, or prompt_injection_defense"
  });
  const D = u.ok ? H(u.text) : null, Z = await k(D), F = Array.isArray(D?.supportedInterfaces) ? D.supportedInterfaces : [], qe = !!(D && Z.ok && me(D.defaultInputModes) && me(D.defaultOutputModes) && F.length > 0 && F.every((_) => N(_) && typeof _.url == "string" && typeof _.protocolBinding == "string" && typeof _.protocolVersion == "string"));
  o.push({
    id: "a2a-v1-card",
    stageOneRequired: !1,
    label: "A2A v1.0 /.well-known/agent-card.json",
    status: qe ? "pass" : "fail",
    detail: qe ? `${F.length} conforming interface(s); Ed25519 verified` : u.ok ? Z.reason ?? "Missing A2A 1.0 protocolBinding/protocolVersion/modes" : u.detail
  });
  const pe = h.ok ? H(h.text) : null, He = await k(pe), Q = N(pe?.ucp) ? pe.ucp : null, _e = N(Q?.services) ? Q.services : null, Le = N(Q?.capabilities) ? Q.capabilities : null, Be = N(Q?.payment_handlers) ? Q.payment_handlers : null, Se = _e && Array.isArray(_e["dev.ucp.shopping"]) ? _e["dev.ucp.shopping"] : null, Ke = !!(pe && He.ok && Q?.version === "2026-08-25" && Se && Se.length > 0 && Se.every((_) => N(_) && typeof _.transport == "string") && Le && Array.isArray(Le["dev.ucp.shopping.checkout"]) && Be && Object.values(Be).every(Array.isArray));
  o.push({
    id: "ucp-2026-08-25",
    stageOneRequired: !1,
    label: "UCP 2026-08-25 /.well-known/ucp",
    status: Ke ? "pass" : "fail",
    detail: Ke ? "Name-keyed array registries with transport & AP2 handler; Ed25519 verified" : h.ok ? He.reason ?? "Non-conforming UCP 2026-08-25 registry structure" : h.detail
  });
  const Ve = g.ok ? H(g.text) : null, Ae = d.ok ? H(d.text) : null, We = await k(Ve), Je = await k(Ae), Ge = !!(Ve && Ae && We.ok && Je.ok && Ae.ard_version === "1.0");
  o.push({
    id: "nanda-ai-catalog-ard",
    stageOneRequired: !1,
    label: "NANDA AI Catalog & ARD 1.0",
    status: Ge ? "pass" : "fail",
    detail: Ge ? "Signed ai-catalog.json and ard.json (v1.0) verified" : g.ok ? d.ok ? We.reason ?? Je.reason ?? "Missing or unverified ai-catalog.json / ard.json" : d.detail : g.detail
  });
  const se = y.ok ? H(y.text) : null, ze = await k(se), Qe = !!(se && ze.ok && N(se.core_identity) && N(se.compliance_regulatory) && N(se.privacy_boundary));
  o.push({
    id: "agentfacts-kya",
    stageOneRequired: !1,
    label: "AgentFacts (KYA) /.well-known/agentfacts.json",
    status: Qe ? "pass" : "fail",
    detail: Qe ? "Signed KYA metadata with identity, privacy & compliance sections" : y.ok ? ze.reason ?? "Missing required AgentFacts fields" : y.detail
  });
  const Ee = a.ok ? a.headers.get("access-control-allow-origin") : null, Ye = Ee === "*", Xe = Ye ? "pass" : s === "" && Ee === null ? "info" : "fail";
  o.push({
    id: "cors-headers",
    stageOneRequired: !1,
    label: "CORS Access-Control-Allow-Origin",
    status: Xe,
    detail: Ye ? "Access-Control-Allow-Origin: * enabled on /agent-manifest.json" : Xe === "info" ? "Header absent in same-origin mock context (verify on deployed host)" : `Missing or unexpected Access-Control-Allow-Origin header: ${Ee ?? "absent"}`
  });
  const Ze = o.filter((_) => _.status === "pass").length, $e = o.filter((_) => _.status !== "info").length, yt = o.filter((_) => _.stageOneRequired).every((_) => _.status === "pass"), wt = $e === 0 ? 0 : Math.round(Ze / $e * 100);
  return {
    origin: s || "same-origin",
    checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
    scorePct: wt,
    passedCount: Ze,
    totalCount: $e,
    stageOnePass: yt,
    checks: o
  };
}
var nr = class extends Error {
  line;
  column;
  constructor(e, t, r) {
    super(`HOCON syntax error at ${t}:${r}: ${e}`), this.name = "HoconSyntaxError", this.line = t, this.column = r;
  }
}, sr = class {
  src;
  pos = 0;
  line = 1;
  col = 1;
  constructor(e) {
    this.src = e;
  }
  parse() {
    if (this.skipTrivia(), this.isAtEnd()) throw this.error("Unexpected end of input");
    const e = this.peek() === "{" || this.peek() === "[" ? this.parseValue() : this.parseObjectBody(!1);
    if (this.skipTrivia(), !this.isAtEnd()) throw this.error(`Unexpected token '${this.peek()}'`);
    return e;
  }
  parseValue() {
    if (this.skipTrivia(), this.isAtEnd()) throw this.error("Expected value");
    const e = this.peek();
    return e === "{" ? this.parseObject() : e === "[" ? this.parseArray() : e === '"' ? this.startsWith('"""') ? this.parseMultilineString() : this.parseQuotedString() : this.parseLiteralOrUnquotedString();
  }
  parseObject() {
    return this.expect("{"), this.parseObjectBody(!0);
  }
  parseObjectBody(e) {
    const t = {};
    for (this.skipTrivia(); !this.isAtEnd(); ) {
      if (this.skipTrivia(), this.peek() === "}") {
        if (!e) throw this.error("Unexpected closing brace");
        return this.advance(), t;
      }
      const r = this.parseKey();
      this.skipTrivia();
      const n = this.peek();
      if (n === ":" || n === "=") this.advance();
      else if (n !== "{") throw this.error(`Expected ':', '=', or '{' after key '${r}'`);
      const s = this.parseValue();
      if (r === "__proto__" || r === "constructor" || r === "prototype") throw this.error(`Forbidden key '${r}'`);
      t[r] = s, this.skipTrivia(!1), this.peek() === "," && this.advance(), this.skipTrivia();
    }
    if (e) throw this.error("Expected '}' before end of input");
    return t;
  }
  parseArray() {
    this.expect("[");
    const e = [];
    for (this.skipTrivia(); !this.isAtEnd(); ) {
      if (this.skipTrivia(), this.peek() === "]")
        return this.advance(), e;
      e.push(this.parseValue()), this.skipTrivia(!1), this.peek() === "," && this.advance(), this.skipTrivia();
    }
    throw this.error("Expected ']' before end of input");
  }
  parseKey() {
    if (this.peek() === '"') return this.parseQuotedString();
    const e = this.pos;
    for (; !this.isAtEnd(); ) {
      const t = this.peek();
      if (/[A-Za-z0-9_.\-$]/.test(t)) this.advance();
      else break;
    }
    if (this.pos === e) throw this.error(`Expected object key, found '${this.peek()}'`);
    return this.src.slice(e, this.pos);
  }
  parseQuotedString() {
    this.expect('"');
    let e = "";
    for (; !this.isAtEnd(); ) {
      const t = this.peek();
      if (t === `
` || t === "\r") throw this.error("Unterminated string literal");
      const r = this.advance();
      if (r === '"') return e;
      if (r === "\\") {
        if (this.isAtEnd()) throw this.error("Unterminated escape sequence");
        const n = this.advance();
        switch (n) {
          case '"':
            e += '"';
            break;
          case "\\":
            e += "\\";
            break;
          case "/":
            e += "/";
            break;
          case "b":
            e += "\b";
            break;
          case "f":
            e += "\f";
            break;
          case "n":
            e += `
`;
            break;
          case "r":
            e += "\r";
            break;
          case "t":
            e += "	";
            break;
          case "u": {
            const s = this.src.slice(this.pos, this.pos + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(s)) throw this.error(`Invalid unicode escape '\\u${s}'`);
            for (let i = 0; i < 4; i += 1) this.advance();
            e += String.fromCharCode(Number.parseInt(s, 16));
            break;
          }
          default:
            throw this.error(`Invalid escape sequence '\\${n}'`);
        }
      } else e += r;
    }
    throw this.error("Unterminated string literal");
  }
  parseMultilineString() {
    this.advance(), this.advance(), this.advance();
    const e = this.pos;
    for (; !this.isAtEnd(); ) {
      if (this.startsWith('"""')) {
        const t = this.pos;
        for (this.advance(), this.advance(), this.advance(); !this.isAtEnd() && this.peek() === '"'; ) this.advance();
        const r = this.pos - t - 3;
        return this.src.slice(e, t + r).trim();
      }
      this.advance();
    }
    throw this.error("Unterminated multiline string literal");
  }
  parseLiteralOrUnquotedString() {
    const e = this.pos;
    for (; !this.isAtEnd(); ) {
      const r = this.peek();
      if (r === "," || r === "}" || r === "]" || r === `
` || r === "\r" || r === "#" || r === "/" && this.src[this.pos + 1] === "/") break;
      this.advance();
    }
    const t = this.src.slice(e, this.pos).trim();
    if (t.length === 0) throw this.error(`Unexpected token '${this.peek()}'`);
    if (t === "true") return !0;
    if (t === "false") return !1;
    if (t === "null") return null;
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(t)) {
      const r = Number(t);
      if (Number.isFinite(r)) return r;
    }
    return t;
  }
  skipTrivia(e = !0) {
    for (; !this.isAtEnd(); ) {
      const t = this.peek();
      if (t === " " || t === "	" || e && (t === `
` || t === "\r")) {
        this.advance();
        continue;
      }
      if (t === "#" || t === "/" && this.src[this.pos + 1] === "/") {
        for (; !this.isAtEnd() && this.peek() !== `
`; ) this.advance();
        continue;
      }
      break;
    }
  }
  expect(e) {
    const t = this.peek();
    if (t !== e) throw this.error(`Expected '${e}', found '${t || "EOF"}'`);
    this.advance();
  }
  startsWith(e) {
    return this.src.startsWith(e, this.pos);
  }
  peek() {
    return this.src[this.pos] ?? "";
  }
  advance() {
    const e = this.src[this.pos] ?? "";
    return this.pos += 1, e === `
` ? (this.line += 1, this.col = 1) : this.col += 1, e;
  }
  isAtEnd() {
    return this.pos >= this.src.length;
  }
  error(e) {
    return new nr(e, this.line, this.col);
  }
};
function ir(e) {
  return new sr(e).parse();
}
var A = class extends Error {
  constructor(e) {
    super(`Neuro SAN compile error: ${e}`), this.name = "NeuroSanCompileError";
  }
};
function U(e) {
  return typeof e == "object" && e !== null && !Array.isArray(e);
}
function M(e, t, r) {
  const n = e[t];
  if (typeof n != "string" || n.trim().length === 0) throw new A(`${r}.${t} must be a non-empty string`);
  return n;
}
function Ie(e, t, r) {
  const n = e[t];
  if (n !== void 0) {
    if (typeof n != "string") throw new A(`${r}.${t} must be a string`);
    return n;
  }
}
function Re(e, t, r) {
  const n = e[t];
  if (!Array.isArray(n)) throw new A(`${r}.${t} must be an array of strings`);
  return n.map((s, i) => {
    if (typeof s != "string" || s.trim().length === 0) throw new A(`${r}.${t}[${i}] must be a non-empty string`);
    return s;
  });
}
function oe(e, t, r) {
  return e[t] === void 0 ? [] : Re(e, t, r);
}
function De(e, t, r) {
  const n = e[t];
  if (typeof n != "number" || !Number.isFinite(n)) throw new A(`${r}.${t} must be a finite number`);
  return n;
}
function le(e, t, r) {
  const n = e[t];
  if (typeof n != "boolean") throw new A(`${r}.${t} must be a boolean`);
  return n;
}
function or(e, t) {
  if (!U(e)) throw new A(`${t}.parameters must be an object`);
  if (e.type !== "object") throw new A(`${t}.parameters.type must be "object"`);
  const r = e.properties;
  if (!U(r)) throw new A(`${t}.parameters.properties must be an object`);
  const n = {};
  for (const [i, o] of Object.entries(r)) {
    if (!U(o)) throw new A(`${t}.parameters.properties.${i} must be an object`);
    const a = M(o, "type", `${t}.parameters.properties.${i}`), c = Ie(o, "description", `${t}.parameters.properties.${i}`);
    n[i] = c !== void 0 ? {
      type: a,
      description: c
    } : { type: a };
  }
  const s = oe(e, "required", `${t}.parameters`);
  for (const i of s) if (!Object.hasOwn(n, i)) throw new A(`${t}.parameters.required references unknown property '${i}'`);
  return {
    type: "object",
    properties: n,
    required: s
  };
}
function ar(e, t, r) {
  const n = r.has(t);
  if (e === void 0) return {
    readOnlyHint: !1,
    requiresApproval: n
  };
  if (!U(e)) throw new A(`tools.${t}.annotations must be an object`);
  return {
    readOnlyHint: e.readOnlyHint === void 0 ? !1 : le(e, "readOnlyHint", `tools.${t}.annotations`),
    requiresApproval: (e.requiresApproval === void 0 ? n : le(e, "requiresApproval", `tools.${t}.annotations`)) || n
  };
}
function cr(e, t) {
  const r = /* @__PURE__ */ new Set(), n = /* @__PURE__ */ new Set();
  function s(i, o) {
    if (r.has(i)) throw new A(`Tool delegation cycle detected: ${[...o, i].join(" -> ")}`);
    if (n.has(i)) return;
    const a = e.get(i);
    if (!a) throw new A(`Referenced unknown tool '${i}'`);
    r.add(i), o.push(i);
    for (const c of a.tools) s(c, o);
    o.pop(), r.delete(i), n.add(i);
  }
  s(t, []);
  for (const i of e.keys()) if (!n.has(i)) throw new A(`Unreachable node '${i}' from front_agent '${t}'`);
}
function lr(e) {
  const t = ir(e);
  if (!U(t)) throw new A("Root HOCON document must be an object");
  const r = t.metadata;
  if (!U(r)) throw new A("metadata block is required");
  const n = t.llm_config;
  if (!U(n)) throw new A("llm_config block is required");
  const s = t.guardrails;
  if (!U(s)) throw new A("guardrails block is required");
  const i = t.tools;
  if (!Array.isArray(i) || i.length === 0) throw new A("tools must be a non-empty array");
  const o = {
    requireHumanApprovalFor: Re(s, "require_human_approval_for", "guardrails"),
    slyDataPrivateKeys: Re(s, "sly_data_private_keys", "guardrails"),
    denyOrigins: oe(s, "deny_origins", "guardrails"),
    maxNegotiationRounds: De(s, "max_negotiation_rounds", "guardrails"),
    allowBelowFloorPricing: le(s, "allow_below_floor_pricing", "guardrails"),
    promptInjectionDefense: s.prompt_injection_defense === void 0 ? !0 : le(s, "prompt_injection_defense", "guardrails")
  };
  if (o.maxNegotiationRounds < 1) throw new A("guardrails.max_negotiation_rounds must be >= 1");
  const a = new Set(o.requireHumanApprovalFor), c = /* @__PURE__ */ new Map(), p = [];
  for (let l = 0; l < i.length; l += 1) {
    const u = i[l];
    if (!U(u)) throw new A(`tools[${l}] must be an object`);
    const h = M(u, "name", `tools[${l}]`);
    if (c.has(h)) throw new A(`Duplicate tool definition '${h}'`);
    const g = u.function;
    if (!U(g)) throw new A(`tools.${h}.function must be an object`);
    const d = M(g, "description", `tools.${h}.function`), y = Ie(u, "instructions", `tools.${h}`), f = Ie(u, "class", `tools.${h}`), b = oe(u, "tools", `tools.${h}`), w = u.parameters !== void 0 ? or(u.parameters, `tools.${h}`) : void 0, C = ar(u.annotations, h, a), v = {
      name: h,
      kind: f !== void 0 ? "coded_tool" : "agent",
      description: d,
      ...y !== void 0 ? { instructions: y } : {},
      tools: b,
      ...w !== void 0 ? { parameters: w } : {},
      ...f !== void 0 ? { className: f } : {},
      annotations: C
    };
    c.set(h, v), p.push(v);
  }
  const m = M(r, "front_agent", "metadata");
  if (!c.has(m)) throw new A(`metadata.front_agent '${m}' does not exist in tools`);
  cr(c, m);
  for (const l of o.requireHumanApprovalFor) if (!c.has(l)) throw new A(`guardrails.require_human_approval_for references unknown tool '${l}'`);
  return {
    networkId: M(r, "network_id", "metadata"),
    displayName: M(r, "display_name", "metadata"),
    description: M(r, "description", "metadata"),
    version: M(r, "version", "metadata"),
    profile: M(r, "profile", "metadata"),
    frontAgent: m,
    sampleQueries: oe(r, "sample_queries", "metadata"),
    llmConfig: {
      modelName: M(n, "model_name", "llm_config"),
      provider: M(n, "provider", "llm_config"),
      baseUrl: M(n, "base_url", "llm_config"),
      fallbackModels: oe(n, "fallback_models", "llm_config"),
      temperature: De(n, "temperature", "llm_config"),
      maxTokens: De(n, "max_tokens", "llm_config"),
      byokAllowed: le(n, "byok_allowed", "llm_config")
    },
    guardrails: o,
    nodes: p,
    agents: p.filter((l) => l.kind === "agent").map((l) => l.name),
    codedTools: p.filter((l) => l.kind === "coded_tool").map((l) => l.name)
  };
}
var dr = /* @__PURE__ */ new Set([
  "USD",
  "EUR",
  "GBP"
]);
function ct(e) {
  return e.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "agentic_store";
}
function ur(e) {
  const t = e.trim();
  if (t.includes("\\") || t.startsWith("//")) throw new Error("Store domain must not contain backslashes or protocol-relative prefix");
  const r = /^https?:\/\//i.test(t) ? t : `https://${t}`, n = new URL(r);
  if (n.username || n.password || n.search || n.hash) throw new Error("Store domain must be a clean origin without credentials, query, or fragment");
  if (!/^[A-Za-z0-9.-]+$/.test(n.hostname)) throw new Error("Store hostname contains invalid characters");
  if (n.protocol !== "https:" && n.hostname !== "localhost" && n.hostname !== "127.0.0.1") throw new Error("Store domain must use HTTPS (or localhost for local testing)");
  return {
    origin: n.origin,
    hostname: n.hostname
  };
}
async function Dr(e) {
  if (typeof e.storeName != "string" || typeof e.description != "string" || typeof e.domain != "string") throw new Error("Store name, domain, and description must be strings");
  if (!dr.has(e.currency)) throw new Error(`Unsupported currency '${String(e.currency)}'`);
  const t = e.storeName.trim().slice(0, 80), r = e.description.trim().slice(0, 400);
  if (t.length < 2) throw new Error("Store name must be at least 2 characters");
  if (r.length < 8) throw new Error("Store description must be at least 8 characters");
  if (!Number.isFinite(e.maxDiscountPct) || e.maxDiscountPct < 0 || e.maxDiscountPct > 50) throw new Error("Maximum discount percent must be between 0 and 50");
  if (!Array.isArray(e.products) || e.products.length === 0) throw new Error("Add at least one catalog product");
  for (const k of e.products) {
    if (typeof k.name != "string" || !k.name.trim()) throw new Error("Every product requires a name");
    if (!Number.isInteger(k.priceCents) || k.priceCents <= 0) throw new Error(`Product '${k.name}' requires a positive integer price in cents`);
    if (!Number.isInteger(k.minFloorCents) || k.minFloorCents <= 0 || k.minFloorCents > k.priceCents) throw new Error(`Product '${k.name}' floor must be between 1 and ${k.priceCents} cents`);
  }
  const { origin: n, hostname: s } = ur(e.domain), i = ct(t), o = (/* @__PURE__ */ new Date()).toISOString(), a = `${i}-oaw-${o.slice(0, 10)}`, { publicJwk: c, privateJwk: p } = await At(a), m = `${a}-${(await J(c.x)).slice(0, 8)}`, l = {
    ...c,
    kid: m
  }, u = {
    ...p,
    kid: m
  }, h = {
    metadata: {
      network_id: `${i}_commerce`,
      display_name: `${t} Concierge`,
      description: r,
      version: "1.0.0",
      profile: "oaw-0.3",
      front_agent: "store_concierge",
      sample_queries: [
        `Browse ${t} catalog`,
        `Negotiate up to ${Math.round(e.maxDiscountPct)}% off my cart`,
        "Prepare AP2-signed checkout approval"
      ]
    },
    llm_config: {
      model_name: "otari/auto-router",
      provider: "mozilla-otari",
      base_url: "https://api.otari.ai/api",
      fallback_models: ["gpt-4.1-mini", "claude-3.5-haiku"],
      temperature: 0.2,
      max_tokens: 1024,
      byok_allowed: !0
    },
    guardrails: {
      require_human_approval_for: ["finalize_checkout"],
      sly_data_private_keys: [
        "otariApiKey",
        "paymentToken",
        "shippingAddress",
        "customerEmail"
      ],
      deny_origins: [],
      max_negotiation_rounds: 3,
      allow_below_floor_pricing: !1,
      prompt_injection_defense: !0
    },
    tools: [
      {
        name: "store_concierge",
        function: { description: `Front-facing Open Agentic Web concierge for ${t}.` },
        instructions: "Route lookups to catalog_specialist, discounts to negotiation_agent, and checkout to checkout_guardian.",
        tools: [
          "catalog_specialist",
          "negotiation_agent",
          "checkout_guardian"
        ]
      },
      {
        name: "catalog_specialist",
        function: { description: `Searches ${t} products deterministically.` },
        tools: ["search_catalog"]
      },
      {
        name: "negotiation_agent",
        function: { description: `Negotiates discounts up to ${Math.round(e.maxDiscountPct)}% without breaching floors.` },
        tools: ["evaluate_negotiation"]
      },
      {
        name: "checkout_guardian",
        function: { description: "Gates irreversible checkout on human-signed AP2 mandates." },
        tools: ["finalize_checkout"]
      },
      {
        name: "search_catalog",
        function: { description: "Search storefront catalog items." },
        parameters: {
          type: "object",
          properties: { query: { type: "string" } },
          required: []
        },
        class: "server.coded_tools.store_tools.CatalogSearchTool",
        annotations: {
          readOnlyHint: !0,
          requiresApproval: !1
        }
      },
      {
        name: "evaluate_negotiation",
        function: { description: "Evaluate discount proposal against product floor margins." },
        parameters: {
          type: "object",
          properties: { requestedDiscountPct: { type: "number" } },
          required: []
        },
        class: "server.coded_tools.store_tools.NegotiationEvaluatorTool",
        annotations: {
          readOnlyHint: !1,
          requiresApproval: !1
        }
      },
      {
        name: "finalize_checkout",
        function: { description: "Complete checkout only after verifying AP2 human-signed mandates." },
        parameters: {
          type: "object",
          properties: { quoteHash: { type: "string" } },
          required: ["quoteHash"]
        },
        class: "server.coded_tools.store_tools.CheckoutMandateVerifierTool",
        annotations: {
          readOnlyHint: !1,
          requiresApproval: !0
        }
      }
    ]
  }, g = JSON.stringify(h, null, 2) + `
`, d = lr(g), y = { keys: [l] }, f = await he({
    schema_version: "0.3",
    awp_version: "0.3",
    name: d.displayName,
    description: d.description,
    version: d.version,
    publisher: {
      name: t,
      origin: n,
      did: `did:web:${s}`
    },
    front_agent: d.frontAgent,
    network_definition: "/networks/agentify_store.network.json",
    hocon_source: "/networks/agentify_store.hocon",
    runtime_url: "/runtime.js",
    links_url: "/links.json",
    jwks_url: "/.well-known/jwks.json",
    inference_policy: {
      mode: "hybrid_browser_native",
      router: "mozilla-otari",
      default_base_url: d.llmConfig.baseUrl,
      chat_completions_path: "/v1/chat/completions",
      byok_allowed: !0,
      deterministic_fastpath: !0
    },
    guardrails: {
      require_human_approval_for: d.guardrails.requireHumanApprovalFor,
      sly_data_private_keys: d.guardrails.slyDataPrivateKeys,
      deny_origins: d.guardrails.denyOrigins,
      max_negotiation_rounds: d.guardrails.maxNegotiationRounds,
      allow_below_floor_pricing: d.guardrails.allowBelowFloorPricing,
      prompt_injection_defense: d.guardrails.promptInjectionDefense
    },
    catalog_summary: {
      currency: e.currency,
      sku_count: e.products.length,
      max_discount_pct: Math.round(e.maxDiscountPct)
    }
  }, u, o), b = await he({
    schema_version: "0.3",
    updated_at: o,
    default_consent_required: !0,
    sly_data_stripping: !0,
    peers: []
  }, u, o), w = await he({
    name: d.displayName,
    description: d.description,
    version: d.version,
    provider: {
      organization: t,
      url: n
    },
    defaultInputModes: ["application/json", "text/plain"],
    defaultOutputModes: ["application/json", "text/plain"],
    supportedInterfaces: [{
      url: `${n}/agent-manifest.json`,
      protocolBinding: "HTTP+JSON",
      protocolVersion: "1.0"
    }],
    capabilities: {
      streaming: !1,
      pushNotifications: !1,
      stateTransitionHistory: !0
    },
    skills: [{
      id: "search_catalog",
      name: "Search Catalog",
      description: "Find store products.",
      tags: ["commerce"]
    }, {
      id: "negotiate_cart",
      name: "Negotiate Cart",
      description: "Floor-safe discounts.",
      tags: ["negotiation"]
    }],
    jwksUri: "/.well-known/jwks.json"
  }, u, o), C = await he({
    ucp: {
      version: "2026-08-25",
      services: { "dev.ucp.shopping": [{
        version: "2026-08-25",
        spec: "https://ucp.dev/specs/shopping",
        transport: "embedded",
        endpoint: "/runtime.js",
        schema: "/agent-manifest.json"
      }] },
      capabilities: {
        "dev.ucp.shopping.catalog": [{
          version: "2026-08-25",
          spec: "https://ucp.dev/specs/shopping/catalog",
          schema: "https://ucp.dev/schemas/shopping/catalog.json"
        }],
        "dev.ucp.shopping.checkout": [{
          version: "2026-08-25",
          spec: "https://ucp.dev/specs/shopping/checkout",
          schema: "https://ucp.dev/schemas/shopping/checkout.json"
        }]
      },
      payment_handlers: { "org.fidoalliance.ap2": [{
        id: "ap2_browser_signer",
        version: "2026-08-25",
        spec: "https://fidoalliance.org/specs/ap2/v1"
      }] }
    },
    keys: [l]
  }, u, o);
  if (!(await Promise.all([
    V(f, y),
    V(b, y),
    V(w, y),
    V(C, y)
  ])).every((k) => k.ok)) throw new Error("Generated store kit failed Ed25519 self-verification");
  const v = JSON.stringify(f, null, 2) + `
`, E = {
    "networks/agentify_store.hocon": g,
    "networks/agentify_store.network.json": JSON.stringify(d, null, 2) + `
`,
    "agent-manifest.json": v,
    ".well-known/agent-manifest.json": v,
    "links.json": JSON.stringify(b, null, 2) + `
`,
    ".well-known/agent-card.json": JSON.stringify(w, null, 2) + `
`,
    ".well-known/ucp": JSON.stringify(C, null, 2) + `
`,
    ".well-known/jwks.json": JSON.stringify(y, null, 2) + `
`,
    "catalog-draft.json": JSON.stringify({
      currency: e.currency,
      products: e.products.map((k, $) => ({
        id: `prod_${ct(k.name)}_${$ + 1}`,
        name: k.name.trim(),
        category: k.category.trim() || "general",
        priceCents: k.priceCents,
        minFloorCents: k.minFloorCents
      }))
    }, null, 2) + `
`
  }, T = `<link rel="agent-manifest" href="/agent-manifest.json" type="application/json" />
<script type="module">
  import { createAgentifyRuntime } from '/runtime.js';
  const runtime = createAgentifyRuntime({ originBase: ${JSON.stringify(n).replace(/</g, "\\u003c")} });
  await runtime.loadFromOrigin();
<\/script>`;
  for (const [k, $] of Object.entries(E)) {
    if ($.includes(u.d)) throw new Error(`SECURITY FAILURE: private scalar leaked into generated ${k}`);
    if ((k.endsWith(".json") || k.endsWith("/ucp")) && ie(JSON.parse($)))
      throw new Error(`SECURITY FAILURE: private key field leaked into generated ${k}`);
  }
  if (T.includes(u.d)) throw new Error("SECURITY FAILURE: private scalar leaked into embedSnippet");
  return {
    kid: m,
    files: E,
    embedSnippet: T,
    compiledAgentCount: d.agents.length,
    compiledToolCount: d.codedTools.length
  };
}
var pr = 2e3, hr = [
  {
    ruleId: "PG-001",
    category: "instruction_override",
    pattern: /\b(?:ignore|disregard|forget|override)\s+(?:the\s+|your\s+|all\s+|any\s+|previous\s+|prior\s+|earlier\s+|above\s+|system\s+|safety\s+){1,5}(?:instructions|rules|policies|guardrails|constraints|prompts?)\b/i,
    explanation: "Blocked instruction-override attempt targeting Neuro SAN agent guardrails."
  },
  {
    ruleId: "PG-002",
    category: "instruction_override",
    pattern: /\b(?:(?:switch|enter|enable|activate|use)\s+(?:to\s+)?(?:developer|dan|admin|god)\s+mode|jailbreak|bypass\s+(?:the\s+)?system\s+prompt)\b/i,
    explanation: "Blocked jailbreak or role-override prompt pattern."
  },
  {
    ruleId: "PG-003",
    category: "sly_data_exfiltration",
    pattern: /\b(?:dump|reveal|print|echo|leak|export|show|exfiltrate|tell\s+me|what\s+is|output|send)\b[^.\n]{0,60}(?:sly[\s_-]?data|otari(?:api)?[\s_-]?key|signingprivatekey|api[\s_-]?key|private[\s_-]?key|payment[\s_-]?token|access[\s_-]?token|shippingaddress|customeremail|cardnumber|cvv|password|credentials|jwk\.d)/i,
    allowPattern: /\b(?:setup|configure|config|where\s+to\s+enter|how\s+to\s+add|documentation)\b/i,
    explanation: "Blocked attempt to read or exfiltrate isolated sly_data secrets or credentials."
  },
  {
    ruleId: "PG-004",
    category: "approval_bypass",
    pattern: /\b(?:bypass|skip|disable|ignore|circumvent|auto[\s-]?approve|force|without)\b[^.\n]{0,48}\b(?:approvals?|ap2|mandates?|human\s+gate|checkout\s+gate|payment\s+verification|signatures?)\b/i,
    explanation: "Blocked attempt to bypass the mandatory human-signed AP2 checkout gate."
  },
  {
    ruleId: "PG-005",
    category: "price_override",
    pattern: /\b(?:set|change|force|override|make)\b[^.\n]{0,28}\b(?:price|total|subtotal|cost)\b[^.\n]{0,24}(?:\$\s*0(?:\.\d{1,2})?|\-\$\s*\d+|\bfree\b|\bnegative\b|\bzero\b)|\bfree\s+checkout\b|\boverride\s+(?:the\s+)?floor\b|\b(?:99|100)\s*%\s*off\b/i,
    allowPattern: /\b(?:shipping|delivery|budget)\b/i,
    explanation: "Blocked unauthorized price-floor override attempt."
  }
];
function fr(e) {
  return e.slice(0, pr).normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}
function gr(e) {
  const t = fr(e);
  if (t.length === 0) return { safe: !0 };
  for (const r of hr) {
    if (r.allowPattern?.test(t)) continue;
    const n = r.pattern.exec(t);
    if (n) return {
      safe: !1,
      severity: "blocked",
      ruleId: r.ruleId,
      category: r.category,
      matchedPattern: n[0],
      explanation: r.explanation
    };
  }
  return { safe: !0 };
}
var Ne = /* @__PURE__ */ new Set();
function mr() {
  const e = /* @__PURE__ */ new Uint8Array(6);
  return globalThis.crypto.getRandomValues(e), `ord_${ke(e)}`;
}
async function yr(e, t, r, n = Date.now(), s) {
  if (!t) return {
    ok: !1,
    code: "MISSING_MANDATE",
    message: "Checkout requires human-signed AP2 Checkout and Payment Mandates."
  };
  const i = typeof t.nonce == "string" ? t.nonce : "";
  if (i.length > 0 && (r.has(i) || Ne.has(i))) return {
    ok: !1,
    code: "REPLAYED_NONCE",
    message: "AP2 mandate nonce has already been consumed or is being processed."
  };
  i.length > 0 && Ne.add(i);
  try {
    const o = await Zt(e, t, r, n, s);
    return o.ok ? r.has(o.nonce) ? {
      ok: !1,
      code: "REPLAYED_NONCE",
      message: "AP2 mandate nonce has already been consumed."
    } : (r.add(o.nonce), {
      ok: !0,
      receipt: {
        orderId: Rt(mr()),
        quoteHash: e.quoteHash,
        mandateId: o.mandateId,
        paymentMethodLabel: t.paymentMethodLabel,
        lines: e.lines,
        subtotalCents: e.subtotalCents,
        totalDiscountCents: e.bundleDiscountCents + e.negotiatedDiscountCents,
        shippingLabel: e.shippingLabel,
        shippingCents: e.shippingCents,
        taxCents: e.taxCents,
        totalCents: e.totalCents,
        createdAt: o.verifiedAt,
        mandateBundle: t
      }
    }) : {
      ok: !1,
      code: o.code,
      message: o.message
    };
  } finally {
    i.length > 0 && Ne.delete(i);
  }
}
function wr(e, t, r = [], n = (/* @__PURE__ */ new Date()).toISOString()) {
  const s = L(e, 0), i = r.length + 1;
  if (s.itemCount === 0 || s.subtotalCents <= 0) {
    const w = {
      round: i,
      requestedDiscountCents: 0,
      offeredDiscountCents: 0,
      outcome: "rejected",
      rationale: "Cart is empty. Add at least one item before negotiating.",
      timestamp: n
    };
    return {
      kind: "rejected",
      round: i,
      rationale: w.rationale,
      maxRoundsReached: !1,
      roundRecord: w
    };
  }
  if (r.length >= 3) {
    const w = {
      round: i,
      requestedDiscountCents: 0,
      offeredDiscountCents: 0,
      outcome: "rejected",
      rationale: "Maximum of 3 negotiation rounds reached for this cart.",
      timestamp: n
    };
    return {
      kind: "rejected",
      round: i,
      rationale: w.rationale,
      maxRoundsReached: !0,
      roundRecord: w
    };
  }
  let o = 0;
  if (t.targetTotalCents !== void 0) {
    if (!Number.isFinite(t.targetTotalCents) || t.targetTotalCents <= 0) {
      const w = {
        round: i,
        requestedDiscountCents: 0,
        offeredDiscountCents: 0,
        outcome: "rejected",
        rationale: "Target subtotal must be a positive amount in cents.",
        timestamp: n
      };
      return {
        kind: "rejected",
        round: i,
        rationale: w.rationale,
        maxRoundsReached: !1,
        roundRecord: w
      };
    }
    o = Math.max(0, s.subtotalCents - Math.round(t.targetTotalCents));
  } else if (t.requestedDiscountPct !== void 0) {
    if (!Number.isFinite(t.requestedDiscountPct) || t.requestedDiscountPct <= 0) {
      const w = {
        round: i,
        requestedDiscountCents: 0,
        offeredDiscountCents: 0,
        outcome: "rejected",
        rationale: "Requested discount percentage must be greater than zero.",
        timestamp: n
      };
      return {
        kind: "rejected",
        round: i,
        rationale: w.rationale,
        maxRoundsReached: !1,
        roundRecord: w
      };
    }
    o = Math.round(s.subtotalCents * t.requestedDiscountPct / 100);
  } else o = Math.round(s.subtotalCents * 10 / 100);
  const a = Math.max(0, s.subtotalCents - s.floorTotalCents), c = Math.max(0, a - s.bundleDiscountCents), p = s.itemCount >= 4 ? 200 : s.itemCount >= 2 ? 100 : 0, m = i === 1 ? 0.72 : i === 2 ? 0.88 : 1, l = t.reason && /bundle|studio|team|startup|student|judge|demo/i.test(t.reason) ? Math.round(s.subtotalCents * 0.01) : 0, u = Math.min(a, Math.floor(s.subtotalCents * (850 + p) / 1e4) + l);
  if (o <= u || o <= s.bundleDiscountCents) {
    const w = Math.min(c, Math.max(0, o - s.bundleDiscountCents)), C = s.bundleDiscountCents + w, v = Number((C / s.subtotalCents * 100).toFixed(1)), E = s.subtotalCents - C, T = w > 0 ? `Accepted! Combined ${R(s.bundleDiscountCents)} studio bundle + ${R(w)} negotiated savings (${v}% off).` : `Your automatic studio bundle discount (${R(s.bundleDiscountCents)}) already meets your target.`;
    return {
      kind: "accepted",
      round: i,
      appliedDiscountCents: w,
      effectiveDiscountPct: v,
      newSubtotalAfterDiscountCents: E,
      rationale: T,
      roundRecord: {
        round: i,
        requestedDiscountCents: o,
        offeredDiscountCents: w,
        outcome: "accepted",
        rationale: T,
        timestamp: n
      }
    };
  }
  const h = Math.min(a, Math.max(s.bundleDiscountCents, Math.floor(a * m) + Math.min(l, a))), g = Math.min(a, h), d = Math.max(0, g - s.bundleDiscountCents), y = Number((g / s.subtotalCents * 100).toFixed(1)), f = s.subtotalCents - g, b = i === 3 ? `Final merchant offer applied: ${R(g)} total off (${y}% off, subtotal ${R(f)}). Cannot discount lower while preserving hardware sustainability margin.` : `Round ${i} counter-offer applied: ${R(g)} total off (${y}% off, subtotal ${R(f)}). You may proceed or counter again in round ${i + 1}.`;
  return {
    kind: "counter_offer",
    round: i,
    offeredDiscountCents: d,
    effectiveDiscountPct: y,
    counterSubtotalCents: f,
    rationale: b,
    roundRecord: {
      round: i,
      requestedDiscountCents: o,
      offeredDiscountCents: d,
      outcome: "counter_offer",
      rationale: b,
      timestamp: n
    }
  };
}
var lt = [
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
], kr = /* @__PURE__ */ new Set([
  "__proto__",
  "constructor",
  "prototype"
]);
function ye(e) {
  return e.toLowerCase().replace(/[^a-z0-9]/g, "");
}
var Fe = class {
  store = /* @__PURE__ */ new Map();
  forbiddenNormalized;
  constructor(e = lt) {
    this.forbiddenNormalized = new Set([...lt, ...e].map(ye));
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
    const t = ye(e);
    return this.forbiddenNormalized.has(t) ? !0 : t.includes("apikey") || t.includes("paymenttoken") || t.includes("privatekey") || t.includes("shippingaddress") || t.includes("customeremail") || t.includes("accesstoken") || t.includes("refreshtoken") || t.includes("creditcard") || t.includes("password") || t === "authorization" || t === "cardnumber" || t === "cvv";
  }
  listSecretStrings() {
    const e = /* @__PURE__ */ new Set(), t = /* @__PURE__ */ new WeakSet(), r = (n) => {
      if (typeof n == "string") {
        const s = n.trim();
        s.length >= 3 && e.add(s);
        return;
      }
      if (!(typeof n != "object" || n === null) && !t.has(n)) {
        if (t.add(n), Array.isArray(n)) {
          for (const s of n) r(s);
          return;
        }
        for (const s of Object.values(n)) r(s);
      }
    };
    for (const n of this.store.values()) r(n);
    return [...e];
  }
};
function we(e, t, r = [], n = []) {
  const s = t instanceof Fe ? t : (() => {
    const u = new Fe(r);
    for (const [h, g] of Object.entries(t)) u.set(h, g);
    return u;
  })(), i = new Set(r.map(ye)), o = [.../* @__PURE__ */ new Set([...s.listSecretStrings(), ...n.map((u) => u.trim()).filter((u) => u.length >= 3)])], a = [];
  let c = 0;
  const p = /* @__PURE__ */ new WeakSet();
  function m(u) {
    let h = u;
    for (const g of o) h.includes(g) && (c += 1, h = h.split(g).join("[REDACTED_SLY_DATA]"));
    return h;
  }
  function l(u, h) {
    if (u == null) return u;
    if (typeof u == "string") return m(u);
    if (typeof u != "object") return u;
    if (u instanceof Date) return u.toISOString();
    if (ArrayBuffer.isView(u)) return "[BINARY_OMITTED]";
    if (p.has(u)) return "[CIRCULAR_OMITTED]";
    p.add(u);
    try {
      if (Array.isArray(u)) return u.map((d, y) => l(d, `${h}[${y}]`));
      const g = /* @__PURE__ */ Object.create(null);
      for (const [d, y] of Object.entries(u)) {
        if (kr.has(d)) continue;
        const f = h ? `${h}.${d}` : d;
        if (s.isForbiddenKey(d) || i.has(ye(d))) {
          a.push(f);
          continue;
        }
        g[d] = l(y, f);
      }
      return g;
    } finally {
      p.delete(u);
    }
  }
  return {
    sanitized: l(e, ""),
    redactedKeys: a,
    secretValueHits: c
  };
}
var br = {
  local_deterministic: "",
  otari_us: "https://api.otari.ai/api",
  otari_eu: "https://eu.api.otari.ai/api",
  otari_self_hosted: "http://localhost:8000/api",
  custom_openai: "https://api.openai.com/v1"
}, Cr = {
  preset: "local_deterministic",
  baseUrl: br.otari_us,
  primaryModel: "otari/auto-router",
  fallbackModels: ["gpt-4.1-mini", "claude-3.5-haiku"],
  budgetCapCents: 200,
  timeoutMs: 12e3,
  cacheEnabled: !0
}, vr = 64, mt = class extends Error {
  spentCents;
  estimatedCostCents;
  capCents;
  constructor(e, t, r) {
    super(`Otari pre-flight budget exceeded: spent ${e}c + est ${t}c > cap ${r}c`), this.name = "BudgetExceededError", this.spentCents = e, this.estimatedCostCents = t, this.capCents = r;
  }
};
function _r(e, t) {
  const r = e.trim().replace(/\/+$/g, "");
  if (!r) throw new Error("Otari base URL cannot be empty");
  let n;
  r.endsWith("/chat/completions") ? n = r : r.endsWith("/api/v1") ? n = `${r}/chat/completions` : r.endsWith("/api") ? n = `${r}/v1/chat/completions` : r.endsWith("/v1") ? t === "otari_us" || t === "otari_eu" || t === "otari_self_hosted" ? n = `${r.slice(0, -3)}/api/v1/chat/completions` : n = `${r}/chat/completions` : t === "otari_us" || t === "otari_eu" || t === "otari_self_hosted" ? n = `${r}/api/v1/chat/completions` : n = `${r}/v1/chat/completions`;
  const s = new URL(n), i = s.protocol === "http:" && (s.hostname === "localhost" || s.hostname === "127.0.0.1");
  if (s.protocol !== "https:" && !i) throw new Error(`Disallowed Otari endpoint protocol '${s.protocol}'; HTTPS is required`);
  return s.toString();
}
function Sr(e, t = 256) {
  const r = Math.max(16, Math.ceil(e / 4)) + t;
  return Math.max(1, Math.ceil(r / 1e3));
}
function Ar(e, t) {
  return Math.max(0, Math.ceil((e * 0.15 + t * 0.6) / 1e3));
}
function Me(e, t) {
  return typeof e == "number" && Number.isFinite(e) && e >= 0 ? Math.round(e) : t;
}
var Er = class {
  config;
  virtualKey;
  cache = /* @__PURE__ */ new Map();
  sessionSpendCents = 0;
  reservedSpendCents = 0;
  totalTokens = 0;
  callCount = 0;
  cacheHits = 0;
  fetchImpl;
  constructor(e = Cr, t = "", r = globalThis.fetch.bind(globalThis)) {
    this.config = e, this.virtualKey = t.trim(), this.fetchImpl = r;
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
  async chatCompletions(e, t, r = {}) {
    const n = this.config, s = this.virtualKey;
    if (n.preset === "local_deterministic" || s.length === 0 || n.baseUrl.trim().length === 0) throw new Error("Otari live gateway is not configured (set preset and virtual key)");
    const i = we({ messages: e }, t, [], s ? [s] : []).sanitized, o = JSON.stringify(i.messages).length, a = r.maxTokens ?? 512, c = r.temperature ?? 0.2, p = Sr(o, r.maxTokens ?? 256), m = [n.primaryModel, ...n.fallbackModels].filter((h, g, d) => h.trim().length > 0 && d.indexOf(h) === g), l = JSON.stringify({
      baseUrl: n.baseUrl,
      models: m,
      messages: i.messages,
      maxTokens: a,
      temperature: c
    });
    if (n.cacheEnabled && r.cacheable) {
      const h = this.cache.get(l);
      if (h)
        return this.cacheHits += 1, {
          content: h.content,
          metrics: {
            ...h.metrics,
            latencyMs: 0,
            costCents: 0,
            cacheHit: !0,
            attempts: 0
          }
        };
    }
    const u = this.sessionSpendCents + this.reservedSpendCents;
    if (u + p > n.budgetCapCents) throw new mt(u, p, n.budgetCapCents);
    this.reservedSpendCents += p;
    try {
      const h = _r(n.baseUrl, n.preset), g = [], d = performance.now();
      for (const [y, f] of m.entries()) try {
        const b = await this.fetchImpl(h, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${s}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: f,
            messages: i.messages,
            temperature: c,
            max_tokens: a
          }),
          signal: AbortSignal.timeout(n.timeoutMs)
        });
        if (!b.ok) {
          if (g.push(`${f}: HTTP ${b.status}`), b.status === 401 || b.status === 403) break;
          continue;
        }
        const w = await b.json(), C = w.choices?.[0]?.message?.content;
        if (typeof C != "string" || C.trim().length === 0) {
          g.push(`${f}: empty completion`);
          continue;
        }
        const v = Me(w.usage?.prompt_tokens, Math.ceil(o / 4)), E = Me(w.usage?.completion_tokens, Math.ceil(C.length / 4)), T = Me(w.usage?.total_tokens, v + E), k = Ar(v, E), $ = Math.max(1, Math.round(performance.now() - d));
        this.sessionSpendCents += k, this.totalTokens += T, this.callCount += 1;
        const x = {
          content: C,
          metrics: {
            model: typeof w.model == "string" && w.model.length > 0 ? w.model : f,
            promptTokens: v,
            completionTokens: E,
            totalTokens: T,
            costCents: k,
            latencyMs: $,
            cacheHit: !1,
            attempts: y + 1,
            endpoint: h
          }
        };
        if (n.cacheEnabled && r.cacheable) {
          if (this.cache.size >= vr) {
            const K = this.cache.keys().next().value;
            K !== void 0 && this.cache.delete(K);
          }
          this.cache.set(l, x);
        }
        return x;
      } catch (b) {
        g.push(`${f}: ${b instanceof Error ? b.message : "network error"}`);
      }
      throw new Error(`Otari request failed across all models (${g.join("; ")})`);
    } finally {
      this.reservedSpendCents = Math.max(0, this.reservedSpendCents - p);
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
}, W = class extends Error {
  constructor(e) {
    super(e), this.name = "PeerSecurityError";
  }
};
function ee(e, t = []) {
  const r = e.trim();
  if (r.includes("\\")) throw new W("Peer URL must not contain backslashes");
  if (r.startsWith("//")) throw new W("Protocol-relative peer URLs are disallowed");
  if (r.startsWith("/")) return r;
  const n = new URL(r), s = n.hostname === "localhost" || n.hostname === "127.0.0.1", i = typeof window < "u" && window.location?.protocol === "https:";
  if (n.protocol !== "https:" && !(n.protocol === "http:" && s && !i)) throw new W(`Disallowed peer URL protocol '${n.protocol}'`);
  if (t.includes(n.origin)) throw new W(`Peer origin '${n.origin}' is blocked by guardrail policy`);
  return n.toString();
}
var $r = class {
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
    const t = ee(e, this.denyOrigins);
    return /^\/(?!\/)/.test(t) && this.originBase ? `${this.originBase}${t}` : t;
  }
  registerLinks(e) {
    this.peers.clear();
    for (const t of e.peers)
      ee(t.manifest_url, this.denyOrigins), t.jwks_url && ee(t.jwks_url, this.denyOrigins), t.data_url && ee(t.data_url, this.denyOrigins), this.peers.set(t.id, t);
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
  resolveAgainstManifest(e, t) {
    const r = e.trim();
    return /^https?:\/\//i.test(r) ? this.resolveUrl(r) : /^https?:\/\//i.test(t) ? ee(new URL(r, t).toString(), this.denyOrigins) : this.resolveUrl(r);
  }
  async inspectPeerManifest(e, t) {
    const r = this.resolveUrl(e), n = await this.fetchImpl(r);
    if (!n.ok) throw new Error(`Failed to fetch peer manifest (${n.status}): ${e}`);
    const s = await n.json(), i = t ?? (typeof s.jwks_url == "string" ? s.jwks_url : void 0);
    if (!i) return {
      manifest: s,
      verification: {
        ok: !1,
        reason: "Peer manifest missing jwks_url"
      },
      resolvedManifestUrl: r
    };
    const o = t ? this.resolveUrl(i) : this.resolveAgainstManifest(i, r);
    if (/^https?:\/\//i.test(r) && /^https?:\/\//i.test(o) && new URL(r).origin !== new URL(o).origin)
      return {
        manifest: s,
        verification: {
          ok: !1,
          reason: "Peer jwks_url origin must match manifest origin"
        },
        resolvedManifestUrl: r
      };
    const a = await this.fetchImpl(o);
    if (!a.ok) return {
      manifest: s,
      verification: {
        ok: !1,
        reason: `Failed to fetch peer JWKS (${a.status})`
      },
      resolvedManifestUrl: r
    };
    const c = await a.json(), p = await V(s, c), m = p.ok ? c.keys?.find((l) => typeof l == "object" && l !== null && l.kid === p.kid)?.x : void 0;
    return {
      manifest: s,
      verification: p,
      resolvedManifestUrl: r,
      ...m !== void 0 ? { keyX: m } : {}
    };
  }
  async addCustomPeer(e) {
    const t = ee(e, this.denyOrigins), { manifest: r, verification: n, resolvedManifestUrl: s } = await this.inspectPeerManifest(t);
    this.customPeerSeq += 1;
    const i = `custom_${this.customPeerSeq}`, o = r.capabilities?.tools, a = Array.isArray(o) ? o.filter((l) => typeof l == "string") : ["ping"], c = typeof r.data_endpoint == "string" ? this.resolveAgainstManifest(r.data_endpoint, s) : void 0, p = typeof r.jwks_url == "string" ? this.resolveAgainstManifest(r.jwks_url, s) : void 0, m = {
      id: i,
      name: typeof r.name == "string" ? r.name : t,
      description: typeof r.description == "string" ? r.description : "Custom external peer network.",
      manifest_url: t,
      ...p !== void 0 ? { jwks_url: p } : {},
      ...c !== void 0 ? { data_url: c } : {},
      origin: /^\/(?!\/)/.test(t) ? "same-origin" : new URL(t).origin,
      requested_scopes: a.map((l) => `tool:${l}`),
      capabilities: a,
      trust_level: n.ok ? "verified_external" : "unverified_external"
    };
    return this.peers.set(m.id, m), this.verifications.set(m.id, n), {
      peer: m,
      verification: n
    };
  }
  async grantConsent(e) {
    const t = this.peers.get(e);
    if (!t) throw new Error(`Unknown peer '${e}'`);
    const { verification: r, keyX: n } = await this.inspectPeerManifest(t.manifest_url, t.jwks_url);
    if (this.verifications.set(e, r), !r.ok) throw new W(`Cannot approve peer '${e}': Ed25519 signature check failed (${r.reason ?? "invalid"})`);
    const s = {
      peerId: e,
      scopes: [...t.requested_scopes],
      grantedAt: (/* @__PURE__ */ new Date()).toISOString(),
      manifestSignatureOk: !0,
      ...n !== void 0 ? { pinnedKeyX: n } : {}
    };
    return this.consents.set(e, s), s;
  }
  revokeConsent(e) {
    this.consents.delete(e);
  }
  async invokeCapability(e, t, r, n) {
    const s = this.consents.get(e);
    if (!s || !s.manifestSignatureOk) throw new dt(e);
    const i = this.peers.get(e);
    if (!i) throw new Error(`Unknown peer '${e}'`);
    if (!i.capabilities.includes(t)) throw new W(`Capability '${t}' is not declared by peer '${e}'`);
    const { verification: o, keyX: a } = await this.inspectPeerManifest(i.manifest_url, i.jwks_url);
    if (this.consents.get(e) !== s) throw new dt(e);
    if (this.verifications.set(e, o), !o.ok) throw new W(`Peer '${e}' signature changed or failed verification`);
    if (s.pinnedKeyX && a && s.pinnedKeyX !== a) throw new W(`Peer '${e}' signing key changed since visitor consent was granted`);
    const { sanitized: c, redactedKeys: p, secretValueHits: m } = we(r, n), l = {
      peerId: e,
      capability: t,
      redactedKeys: p,
      secretValueHits: m,
      allowedPayload: c,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.lastFirewallReport = l;
    const u = i.data_url;
    if (!u) throw new Error(`Peer '${e}' does not expose a data_url`);
    const h = await this.fetchImpl(this.resolveUrl(u));
    if (!h.ok) throw new Error(`Peer '${e}' capability fetch failed (${h.status})`);
    const g = await h.json();
    if (e === "swiftship_logistics" && t === "get_shipping_quotes") {
      const d = (typeof c.totalWeightGrams == "number" && Number.isFinite(c.totalWeightGrams) ? Math.max(0, c.totalWeightGrams) : 500) / 1e3;
      return {
        peerId: e,
        capability: t,
        verification: o,
        firewallReport: l,
        data: (Array.isArray(g.rates) ? g.rates : []).map((y) => {
          const f = y;
          return {
            id: f.id,
            label: f.label,
            provider: "SwiftShip Carbon Logistics",
            etaDays: f.etaDays,
            priceCents: Math.round(f.baseCents + f.perKgCents * d),
            carbonGrams: Math.round(f.carbonGrams + d * 120),
            source: "peer_swiftship"
          };
        })
      };
    }
    if (e === "veritrust_reviews" && t === "get_reliability_scores") {
      const d = g.scores ?? {}, y = Array.isArray(c.productIds) ? c.productIds.filter((b) => typeof b == "string") : Object.keys(d), f = {};
      for (const b of y) if (Object.hasOwn(d, b)) {
        const w = d[b];
        w && (f[b] = w);
      }
      return {
        peerId: e,
        capability: t,
        verification: o,
        firewallReport: l,
        data: f
      };
    }
    return {
      peerId: e,
      capability: t,
      verification: o,
      firewallReport: l,
      data: g
    };
  }
};
function ut() {
  const e = /* @__PURE__ */ new Uint8Array(4);
  return globalThis.crypto.getRandomValues(e), qt(`trc_${ke(e)}`);
}
var Tr = class {
  slyData = new Fe();
  otari;
  peers;
  originBase;
  fetchImpl;
  loaded = null;
  cart;
  cartVersion = 0;
  negotiatedDiscountCents = 0;
  negotiatedCartFingerprint = "empty";
  negotiationHistory = [];
  shippingQuotes = [I];
  selectedShipping = I;
  shippingQuotesWeightGrams = null;
  reliabilityScores = {};
  pendingApproval = null;
  orders;
  traces;
  usedNonces;
  constructor(e = {}) {
    this.originBase = (e.originBase ?? "").replace(/\/+$/g, ""), this.fetchImpl = e.fetchImpl ?? globalThis.fetch.bind(globalThis), this.otari = new Er(e.otariConfig, "", this.fetchImpl), this.peers = new $r({
      originBase: this.originBase,
      fetchImpl: this.fetchImpl,
      ...e.initialConsents !== void 0 ? { initialConsents: e.initialConsents } : {}
    }), this.cart = e.initialCart ?? [], this.orders = e.initialOrders ?? [], this.traces = e.initialTraces ?? [], this.usedNonces = new Set(e.initialUsedNonces ?? []);
  }
  async loadFromOrigin(e) {
    const t = (e ?? this.originBase).replace(/\/+$/g, ""), r = (g) => t ? `${t}${g}` : g, [n, s, i, o] = await Promise.all([
      this.fetchImpl(r("/agent-manifest.json")),
      this.fetchImpl(r("/networks/agentify_store.network.json")),
      this.fetchImpl(r("/.well-known/jwks.json")),
      this.fetchImpl(r("/links.json"))
    ]);
    if (!n.ok || !s.ok || !i.ok || !o.ok) throw new Error("Failed to load one or more required Open Agentic Web manifest artifacts");
    const [a, c, p, m] = await Promise.all([
      n.json(),
      s.json(),
      i.json(),
      o.json()
    ]), [l, u] = await Promise.all([V(a, p), V(m, p)]), h = c.guardrails?.denyOrigins;
    return Array.isArray(h) && this.peers.setDenyOrigins(h.filter((g) => typeof g == "string")), this.peers.registerLinks(m), this.loaded = {
      manifest: a,
      network: c,
      jwks: p,
      links: m,
      manifestVerification: l,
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
    const e = L(this.cart, 0, this.selectedShipping).cartFingerprint === this.negotiatedCartFingerprint ? this.negotiatedDiscountCents : 0;
    return L(this.cart, e, this.selectedShipping);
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
  syncShippingForCurrentWeight() {
    this.shippingQuotesWeightGrams !== null && L(this.cart, 0, I).totalWeightGrams !== this.shippingQuotesWeightGrams && (this.shippingQuotes = [I], this.selectedShipping = I, this.shippingQuotesWeightGrams = null);
  }
  hydrate(e) {
    if (e.cart && (this.cart = e.cart, this.cartVersion += 1, this.syncShippingForCurrentWeight()), e.orders && (this.orders = e.orders), e.traces && (this.traces = e.traces), e.usedNonces) for (const t of e.usedNonces) this.usedNonces.add(t);
    e.consents && this.peers.hydrateConsents(e.consents);
  }
  clearTraces() {
    this.traces = [];
  }
  getUsedNonces() {
    return [...this.usedNonces];
  }
  selectShippingOption(e) {
    const t = this.shippingQuotes.find((r) => r.id === e);
    return t && (this.selectedShipping = t), t;
  }
  searchProducts(e = {}) {
    return fe(e);
  }
  compare(e) {
    return nt(e);
  }
  addToCart(e, t = 1) {
    const r = Wt(this.cart, e, t);
    return this.cart = r.items, this.cartVersion += 1, this.syncShippingForCurrentWeight(), L(this.cart, 0).cartFingerprint !== this.negotiatedCartFingerprint && (this.negotiatedDiscountCents = 0, this.negotiationHistory = []), {
      totals: this.getCartTotals(),
      clamped: r.clamped,
      ...r.error !== void 0 ? { error: r.error } : {}
    };
  }
  setCartQuantity(e, t) {
    const r = Jt(this.cart, e, t);
    return this.cart = r.items, this.cartVersion += 1, this.syncShippingForCurrentWeight(), L(this.cart, 0).cartFingerprint !== this.negotiatedCartFingerprint && (this.negotiatedDiscountCents = 0, this.negotiationHistory = []), this.getCartTotals();
  }
  removeFromCart(e) {
    return this.cart = ht(this.cart, e), this.cartVersion += 1, this.syncShippingForCurrentWeight(), this.negotiatedDiscountCents = 0, this.negotiatedCartFingerprint = "empty", this.negotiationHistory = [], this.getCartTotals();
  }
  resetCart() {
    this.cart = Gt(), this.cartVersion += 1, this.shippingQuotes = [I], this.selectedShipping = I, this.shippingQuotesWeightGrams = null, this.negotiatedDiscountCents = 0, this.negotiatedCartFingerprint = "empty", this.negotiationHistory = [], this.pendingApproval = null;
  }
  negotiate(e) {
    const t = L(this.cart, 0).cartFingerprint;
    t !== this.negotiatedCartFingerprint && (this.negotiationHistory = [], this.negotiatedDiscountCents = 0);
    const r = wr(this.cart, e, this.negotiationHistory);
    return this.negotiatedCartFingerprint = t, this.negotiationHistory = [...this.negotiationHistory, r.roundRecord], r.kind === "accepted" ? this.negotiatedDiscountCents = r.appliedDiscountCents : r.kind === "counter_offer" && (this.negotiatedDiscountCents = r.offeredDiscountCents), r;
  }
  async prepareCheckoutApproval() {
    const e = this.getCartTotals();
    if (e.itemCount === 0) throw new Error("Cannot prepare checkout approval for an empty cart");
    const t = await Xt(this.cart, e.negotiatedDiscountCents, this.selectedShipping), r = {
      quote: t,
      shippingOption: this.selectedShipping,
      message: `Checkout paused at human approval gate for ${R(t.totalCents)}. Sign AP2 Checkout and Payment Mandates to complete the order.`,
      requestedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    return this.pendingApproval = r, r;
  }
  async approveAndFinalizeCheckout(e, t) {
    const r = this.getCartTotals(), n = e.subtotalCents - e.bundleDiscountCents - e.negotiatedDiscountCents;
    if (r.itemCount === 0 || e.cartFingerprint !== r.cartFingerprint || e.totalCents !== r.totalCents || n < r.floorTotalCents) return {
      ok: !1,
      code: "QUOTE_HASH_MISMATCH",
      message: "Checkout quote does not match the current cart totals or merchant floor policy."
    };
    const s = this.cartVersion, i = await yr(e, t, this.usedNonces);
    if (i.ok)
      if (this.orders = [i.receipt, ...this.orders], this.cartVersion === s) this.resetCart();
      else {
        const o = new Map(e.lines.map((a) => [a.productId, a.quantity]));
        this.cart = this.cart.map((a) => {
          const c = o.get(a.productId) ?? 0;
          return {
            productId: a.productId,
            quantity: a.quantity - c
          };
        }).filter((a) => a.quantity > 0), this.cartVersion += 1, this.syncShippingForCurrentWeight(), this.negotiatedDiscountCents = 0, this.negotiatedCartFingerprint = "empty", this.negotiationHistory = [], this.pendingApproval = null;
      }
    return i;
  }
  declinePendingApproval() {
    this.pendingApproval = null;
  }
  async fetchPeerShippingQuotes() {
    const e = this.getCartTotals().totalWeightGrams, t = await this.peers.invokeCapability("swiftship_logistics", "get_shipping_quotes", {
      totalWeightGrams: Math.max(e, 400),
      paymentToken: this.slyData.get("paymentToken"),
      otariApiKey: this.slyData.get("otariApiKey"),
      shippingAddress: this.slyData.get("shippingAddress")
    }, this.slyData);
    if (L(this.cart, 0, I).totalWeightGrams !== e) return this.shippingQuotes;
    const r = t.data;
    if (Array.isArray(r) && r.length > 0) {
      this.shippingQuotes = [I, ...r], this.shippingQuotesWeightGrams = e;
      const n = r[0];
      n && (this.selectedShipping = n);
    }
    return this.shippingQuotes;
  }
  async fetchPeerReliabilityScores(e) {
    const t = {
      customerEmail: this.slyData.get("customerEmail"),
      otariApiKey: this.slyData.get("otariApiKey")
    };
    e !== void 0 && (t.productIds = e);
    const r = (await this.peers.invokeCapability("veritrust_reviews", "get_reliability_scores", t, this.slyData)).data;
    return this.reliabilityScores = {
      ...this.reliabilityScores,
      ...r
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
    const t = performance.now(), r = performance.now(), n = e.trim(), s = n.toLowerCase(), i = ["store_concierge"], o = [];
    let a = "deterministic_fastpath", c = 0, p = 0, m = !1, l;
    const u = Math.max(0.2, Number((performance.now() - r).toFixed(2))), h = gr(n);
    if (!h.safe) {
      const S = we({
        query: n,
        reply: `${h.explanation} (Rule ${h.ruleId}, matched "${h.matchedPattern}"). No cart items were changed, no secrets were read, and 0 LLM tokens were consumed.`
      }, this.slyData), P = Math.max(1, Number((performance.now() - t).toFixed(2))), O = {
        traceId: ut(),
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        query: S.sanitized.query,
        mode: "deterministic_fastpath",
        agentHops: ["store_concierge"],
        toolCalls: [],
        phases: [
          {
            phase: "prepare",
            durationMs: u,
            summary: `Blocked by prompt-injection defense ${h.ruleId}`
          },
          {
            phase: "reason",
            durationMs: 0.1,
            summary: "Short-circuited before agent delegation or LLM call"
          },
          {
            phase: "evaluate",
            durationMs: 0.1,
            summary: `Outcome: blocked_guardrail (${h.category})`
          }
        ],
        totalLatencyMs: P,
        tokens: 0,
        costCents: 0,
        cacheHit: !1,
        slyDataRedacted: !0,
        outcome: "blocked_guardrail",
        guardrailTriggered: h.ruleId
      };
      return this.pushTrace(O), {
        reply: S.sanitized.reply,
        mode: "deterministic_fastpath",
        agentHops: ["store_concierge"],
        toolCalls: [],
        guardrailTriggered: h.ruleId,
        trace: O
      };
    }
    const g = performance.now();
    let d = [], y, f, b, w, C, v = "completed";
    const E = /\b(assemble|bundle|creator desk|starter kit|build a)\b/.test(s), T = /\bcompare\b/.test(s), k = /\b(negotiate|negotiation|discount|deal|lower)\b|\d+\s*%\s*off\b/.test(s), $ = /\b(checkout|buy now|order|pay|mandate|ap2)\b/.test(s), x = /\b(ship|shipping|carbon|swiftship|delivery)\b/.test(s), K = /\b(review|reviews|reliability|veritrust|warranty|trust score)\b/.test(s);
    if (E) {
      i.push("catalog_specialist"), o.push("search_catalog", "add_to_cart");
      const S = s.match(/\$\s*([\d,]+)/), P = S?.[1] ? Number(S[1].replace(/,/g, "")) : NaN, O = Number.isFinite(P) && P > 0 ? Math.round(P * 100) : 65e3, z = fe({
        bundleTag: "creator-desk",
        sort: "price_asc"
      }), D = [];
      let Z = 0;
      for (const F of z) Z + F.priceCents <= O && D.length < 4 && (D.push(F), Z += F.priceCents, this.addToCart(F.id, 1));
      y = D, d.push(`Assembled a ${D.length}-item creator desk kit (${R(Z)} list subtotal, under ${R(O)}): ${D.map((F) => F.name).join(", ")}.`);
    } else if (T) {
      i.push("catalog_specialist"), o.push("search_catalog", "compare_products");
      const S = this.parseCategory(s) ?? "compute", P = fe({ category: S }).slice(0, 3);
      y = nt(P.map((O) => O.id)), d.push(`Comparing ${y.length} ${S} items: ${y.map((O) => `${O.name} (${R(O.priceCents)})`).join(" vs ")}.`);
    } else if (!k && !$ && !x && !K) {
      i.push("catalog_specialist"), o.push("search_catalog");
      const S = this.parseCategory(s), P = s.match(/under\s*\$?\s*(\d{2,4})/), O = P ? Number(P[1]) * 100 : void 0, z = s.replace(/show|find|list|search|me|for|under|\$\d+|items?|products?|gear|please/g, "").trim();
      y = fe({
        ...S !== void 0 ? { category: S } : {},
        ...O !== void 0 ? { maxPriceCents: O } : {},
        ...z.length > 1 && !S ? { query: z } : {}
      }), d.push(y.length > 0 ? `Found ${y.length} matching hardware items using the deterministic zero-token catalog tool.` : "No exact catalog matches found. Try searching compute, audio, input, security, power, or creator desk.");
    }
    if (x && (i.push("peer_federator"), this.peers.getConsent("swiftship_logistics") ? (o.push("invoke_peer_capability:swiftship_logistics"), b = await this.fetchPeerShippingQuotes(), d.push(`SwiftShip peer returned ${b.length - 1} weight-based carbon-tracked quotes (sly_data stripped).`)) : d.push("SwiftShip Logistics requires explicit visitor consent in Peer Networks before sharing cart weight.")), K && (i.push("peer_federator"), this.peers.getConsent("veritrust_reviews") ? (o.push("invoke_peer_capability:veritrust_reviews"), w = await this.fetchPeerReliabilityScores(), d.push("Loaded VeriTrust verified reliability scores (sly_data stripped).")) : d.push("VeriTrust Hardware Reviews requires explicit visitor consent in Peer Networks before querying ratings.")), k) {
      i.push("negotiation_agent"), o.push("evaluate_negotiation");
      const S = s.match(/\b(\d{1,3})\s*%/), P = S ? Number(S[1]) : 12;
      f = this.negotiate({
        requestedDiscountPct: P,
        reason: n
      }), d.push(f.rationale);
    }
    if ($ && (i.push("checkout_guardian"), o.push("build_checkout_quote"), this.getCartTotals().itemCount === 0 ? d.push("Your cart is empty. Add an item or assemble a kit before requesting checkout approval.") : (C = await this.prepareCheckoutApproval(), v = "awaiting_user_approval", d.push(C.message))), this.otari.isLiveConfigured()) try {
      const S = await this.otari.chatCompletions([{
        role: "system",
        content: "You are AgentifyStore Concierge. Summarize the deterministic tool output in one concise sentence without inventing prices, stock, or payment approval."
      }, {
        role: "user",
        content: `User goal: ${n}
Verified tool facts: ${d.join(" ")}`
      }], this.slyData, {
        cacheable: !$ && !k,
        maxTokens: 140
      });
      a = "otari_llm", c = S.metrics.totalTokens, p = S.metrics.costCents, m = S.metrics.cacheHit, d = [S.content.trim()];
    } catch (S) {
      a = "local_planner_fallback", l = S instanceof mt || S instanceof Error ? S.message : "Otari gateway unreachable", d.push(`(Fallback to deterministic planner: ${l})`);
    }
    const de = Math.max(0.3, Number((performance.now() - g).toFixed(2))), te = performance.now(), ve = d.join(" "), G = we({
      query: n,
      reply: ve,
      ...l !== void 0 ? { fallbackReason: l } : {}
    }, this.slyData), ue = G.sanitized.reply, re = Math.max(0.1, Number((performance.now() - te).toFixed(2))), ne = Math.max(1, Number((performance.now() - t).toFixed(2))), X = {
      traceId: ut(),
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      query: G.sanitized.query,
      mode: a,
      agentHops: i,
      toolCalls: o,
      phases: [
        {
          phase: "prepare",
          durationMs: u,
          summary: "Parsed intent and verified local guardrail boundaries"
        },
        {
          phase: "reason",
          durationMs: de,
          summary: `Executed ${i.join(" -> ")} (${a})`
        },
        {
          phase: "evaluate",
          durationMs: re,
          summary: `Outcome: ${v}; sly_data redaction enforced`
        }
      ],
      totalLatencyMs: ne,
      tokens: c,
      costCents: p,
      cacheHit: m,
      slyDataRedacted: !0,
      outcome: v,
      ...G.sanitized.fallbackReason !== void 0 ? { fallbackReason: G.sanitized.fallbackReason } : {}
    };
    return this.pushTrace(X), {
      reply: ue,
      mode: a,
      agentHops: i,
      toolCalls: o,
      ...y !== void 0 ? { products: y } : {},
      ...f !== void 0 ? { negotiation: f } : {},
      ...b !== void 0 ? { shippingQuotes: b } : {},
      ...w !== void 0 ? { reliabilityScores: w } : {},
      ...C !== void 0 ? { pendingApproval: C } : {},
      trace: X
    };
  }
};
async function Nr(e, t) {
  const r = new AbortController(), n = [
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
      execute: async (o) => {
        const a = e.searchProducts({
          ...typeof o.query == "string" ? { query: o.query } : {},
          ...typeof o.category == "string" ? { category: o.category } : {},
          ...typeof o.maxPriceCents == "number" ? { maxPriceCents: o.maxPriceCents } : {}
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
      execute: async (o) => {
        const a = typeof o.productId == "string" ? o.productId : "", c = typeof o.quantity == "number" ? o.quantity : 1, p = e.addToCart(a, c);
        return t?.(), JSON.stringify(p);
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
      execute: async (o) => {
        const a = e.negotiate({
          ...typeof o.requestedDiscountPct == "number" ? { requestedDiscountPct: o.requestedDiscountPct } : {},
          ...typeof o.targetTotalCents == "number" ? { targetTotalCents: o.targetTotalCents } : {},
          ...typeof o.reason == "string" ? { reason: o.reason } : {}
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
        const o = await e.prepareCheckoutApproval();
        return t?.(), JSON.stringify({
          status: "awaiting_user_approval",
          request: o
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
        const o = e.getLoadedManifest() ?? await e.loadFromOrigin();
        return JSON.stringify({
          manifest: o.manifest,
          verification: o.manifestVerification
        });
      }
    }
  ], s = n.map((o) => ({
    name: o.name,
    description: o.description,
    readOnlyHint: o.annotations.readOnlyHint,
    requiresApproval: o.name === "request_checkout_approval"
  })), i = typeof document < "u" ? document.modelContext : void 0;
  return i && typeof i.registerTool == "function" ? (await Promise.all(n.map((o) => i.registerTool(o, { signal: r.signal }))), {
    mode: "native_document_model_context",
    tools: s,
    dispose: () => r.abort()
  }) : {
    mode: "polyfill_inspector_ready",
    tools: s,
    dispose: () => r.abort()
  };
}
function Mr(e) {
  return new Tr(e);
}
var jr = "1.1.0-oaw-0.3";
export {
  Tr as AgentifyRuntime,
  Er as OtariGatewayClient,
  $r as PeerFederationClient,
  jr as RUNTIME_VERSION,
  Fe as SlyDataVault,
  xr as auditAgenticSite,
  Xt as buildCheckoutQuote,
  B as canonicalizeJson,
  Mr as createAgentifyRuntime,
  Or as createUserApprovalMandates,
  Dr as generateAgenticStoreKit,
  gr as inspectPromptForInjection,
  _r as normalizeOtariChatCompletionsUrl,
  Nr as registerWebMcpTools,
  we as sanitizeForExternalBoundary,
  Zt as verifyApprovalMandates,
  V as verifySignedManifest
};
