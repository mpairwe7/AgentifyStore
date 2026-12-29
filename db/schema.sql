CREATE TABLE IF NOT EXISTS ap2_orders (
  order_id TEXT PRIMARY KEY CHECK (order_id ~ '^ord_[A-Za-z0-9_-]{8,64}$'),
  mandate_id TEXT NOT NULL UNIQUE CHECK (mandate_id ~ '^mnd_[A-Za-z0-9_-]{8,64}$'),
  mandate_nonce TEXT NOT NULL UNIQUE CHECK (char_length(mandate_nonce) >= 8),
  quote_hash TEXT NOT NULL CHECK (quote_hash ~ '^[a-f0-9]{64}$'),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  payment_method_label TEXT NOT NULL CHECK (char_length(payment_method_label) BETWEEN 1 AND 160),
  shipping_label TEXT NOT NULL CHECK (char_length(shipping_label) BETWEEN 1 AND 160),
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents > 0),
  total_discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_discount_cents >= 0 AND total_discount_cents <= subtotal_cents),
  shipping_cents INTEGER NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
  tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents > 0 AND total_cents = subtotal_cents - total_discount_cents + shipping_cents + tax_cents),
  line_items JSONB NOT NULL CHECK (jsonb_typeof(line_items) = 'array' AND jsonb_array_length(line_items) > 0),
  mandate_bundle JSONB NOT NULL CHECK (jsonb_typeof(mandate_bundle) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ap2_orders_created_at
  ON ap2_orders (created_at DESC);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_key TEXT PRIMARY KEY CHECK (char_length(bucket_key) BETWEEN 8 AND 128),
  window_start TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limits_updated_at
  ON api_rate_limits (updated_at);
