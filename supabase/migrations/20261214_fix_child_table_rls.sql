-- RUN THIS in Supabase SQL Editor (the schema dump is context-only and must not be executed).
-- Matches live tables: child rows have no tenant_id, so RLS must join the parent document.

CREATE OR REPLACE FUNCTION public.is_tenant_member(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    WHERE m.tenant_id = p_tenant_id
      AND m.user_id = auth.uid()
      AND m.is_active IS TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.is_tenant_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_tenant_member(uuid) TO authenticated, anon;

-- quotation_lines
ALTER TABLE public.quotation_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS quotation_lines_tenant_all ON public.quotation_lines;
CREATE POLICY quotation_lines_tenant_all ON public.quotation_lines
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.quotations q
    WHERE q.id = quotation_lines.quotation_id AND public.is_tenant_member(q.tenant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.quotations q
    WHERE q.id = quotation_lines.quotation_id AND public.is_tenant_member(q.tenant_id)
  )
);

-- sales_order_lines
ALTER TABLE public.sales_order_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sales_order_lines_tenant_all ON public.sales_order_lines;
CREATE POLICY sales_order_lines_tenant_all ON public.sales_order_lines
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.sales_orders so
    WHERE so.id = sales_order_lines.sales_order_id AND public.is_tenant_member(so.tenant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.sales_orders so
    WHERE so.id = sales_order_lines.sales_order_id AND public.is_tenant_member(so.tenant_id)
  )
);

-- purchase_order_lines (FK: purchase_order_id)
ALTER TABLE public.purchase_order_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS purchase_order_lines_tenant_all ON public.purchase_order_lines;
CREATE POLICY purchase_order_lines_tenant_all ON public.purchase_order_lines
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.purchase_orders po
    WHERE po.id = purchase_order_lines.purchase_order_id AND public.is_tenant_member(po.tenant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.purchase_orders po
    WHERE po.id = purchase_order_lines.purchase_order_id AND public.is_tenant_member(po.tenant_id)
  )
);

-- requisition_lines (FK: requisition_id)
ALTER TABLE public.requisition_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS requisition_lines_tenant_all ON public.requisition_lines;
CREATE POLICY requisition_lines_tenant_all ON public.requisition_lines
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.purchase_requisitions pr
    WHERE pr.id = requisition_lines.requisition_id AND public.is_tenant_member(pr.tenant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.purchase_requisitions pr
    WHERE pr.id = requisition_lines.requisition_id AND public.is_tenant_member(pr.tenant_id)
  )
);

-- purchase_requisition_lines (FK: pr_id) — extra table in live schema
ALTER TABLE public.purchase_requisition_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS purchase_requisition_lines_tenant_all ON public.purchase_requisition_lines;
CREATE POLICY purchase_requisition_lines_tenant_all ON public.purchase_requisition_lines
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.purchase_requisitions pr
    WHERE pr.id = purchase_requisition_lines.pr_id AND public.is_tenant_member(pr.tenant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.purchase_requisitions pr
    WHERE pr.id = purchase_requisition_lines.pr_id AND public.is_tenant_member(pr.tenant_id)
  )
);

-- goods_receipt_lines (FK: goods_receipt_id, accepted_qty)
ALTER TABLE public.goods_receipt_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS goods_receipt_lines_tenant_select ON public.goods_receipt_lines;
DROP POLICY IF EXISTS goods_receipt_lines_tenant_all ON public.goods_receipt_lines;
CREATE POLICY goods_receipt_lines_tenant_all ON public.goods_receipt_lines
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.goods_receipts g
    WHERE g.id = goods_receipt_lines.goods_receipt_id AND public.is_tenant_member(g.tenant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.goods_receipts g
    WHERE g.id = goods_receipt_lines.goods_receipt_id AND public.is_tenant_member(g.tenant_id)
  )
);

-- journal_lines (FK: journal_entry_id, debit/credit — no totals on journal_entries)
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS journal_lines_tenant_select ON public.journal_lines;
DROP POLICY IF EXISTS journal_lines_tenant_all ON public.journal_lines;
CREATE POLICY journal_lines_tenant_all ON public.journal_lines
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.journal_entries je
    WHERE je.id = journal_lines.journal_entry_id AND public.is_tenant_member(je.tenant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.journal_entries je
    WHERE je.id = journal_lines.journal_entry_id AND public.is_tenant_member(je.tenant_id)
  )
);

-- invoice_lines
ALTER TABLE public.invoice_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invoice_lines_tenant_all ON public.invoice_lines;
CREATE POLICY invoice_lines_tenant_all ON public.invoice_lines
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.sales_invoices si
    WHERE si.id = invoice_lines.invoice_id AND public.is_tenant_member(si.tenant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.sales_invoices si
    WHERE si.id = invoice_lines.invoice_id AND public.is_tenant_member(si.tenant_id)
  )
);

-- users has no tenant_id; allow same-tenant members to read names (inbox initiator)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_authenticated_select ON public.users;
CREATE POLICY users_authenticated_select ON public.users
FOR SELECT TO authenticated
USING (
  id = auth.uid()
  OR EXISTS (
    SELECT 1
    FROM public.memberships mine
    JOIN public.memberships theirs ON theirs.tenant_id = mine.tenant_id
    WHERE mine.user_id = auth.uid()
      AND mine.is_active IS TRUE
      AND theirs.user_id = users.id
      AND theirs.is_active IS TRUE
  )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.quotation_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales_order_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_order_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.requisition_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_requisition_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.goods_receipt_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.journal_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoice_lines TO authenticated;
GRANT SELECT ON public.users TO authenticated;

NOTIFY pgrst, 'reload schema';
