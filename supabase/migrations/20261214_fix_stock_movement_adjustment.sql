-- Live stock_movement_type enum lacks ADJUSTMENT (app stock adjust fails without fallback).
-- Run in Supabase SQL editor on project ivslqwdoywifhxmqhjlw.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'stock_movement_type'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'stock_movement_type' AND e.enumlabel = 'ADJUSTMENT'
  ) THEN
    ALTER TYPE stock_movement_type ADD VALUE IF NOT EXISTS 'ADJUSTMENT';
  END IF;
END $$;
