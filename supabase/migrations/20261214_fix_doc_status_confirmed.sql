-- P0 Go-Live fix: rpc_convert_quote_to_order fails with
--   invalid input value for enum doc_status: "CONFIRMED"
-- Live sales_orders.status uses doc_status enum without CONFIRMED.
-- Run in Supabase SQL editor on project ivslqwdoywifhxmqhjlw before client demo.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'doc_status'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'doc_status' AND e.enumlabel = 'CONFIRMED'
  ) THEN
    ALTER TYPE doc_status ADD VALUE IF NOT EXISTS 'CONFIRMED';
  END IF;
END $$;

-- Prefer APPROVED for newly converted sales orders if function body still hard-codes CONFIRMED.
-- Inspect with: select pg_get_functiondef(oid) from pg_proc where proname = 'rpc_convert_quote_to_order';
-- If the function inserts status = 'CONFIRMED' and enum still rejects it, rewrite insert to 'APPROVED'
-- or ensure CONFIRMED was added above (requires reconnect after ADD VALUE in some PG versions).
