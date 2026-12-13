-- P0 follow-up: after CONFIRMED was added, rpc_convert_quote_to_order still fails with
--   invalid input value for enum doc_status: "CONVERTED"
-- Quotations + sales_orders share doc_status; RPC sets quote status to CONVERTED.
-- Run in Supabase SQL editor on project ivslqwdoywifhxmqhjlw, then retry Convert.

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
    WHERE t.typname = 'doc_status' AND e.enumlabel = 'CONVERTED'
  ) THEN
    ALTER TYPE doc_status ADD VALUE IF NOT EXISTS 'CONVERTED';
  END IF;
END $$;
