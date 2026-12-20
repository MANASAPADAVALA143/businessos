import {
  AgentApproval,
  AgentPolicy,
  AgentRun,
  ApprovalTask,
  AttendanceRecord,
  AuditEvent,
  BankAccount,
  Branch,
  ChartAccount,
  Customer,
  CustomerReceipt,
  DocumentRecord,
  DomainEvent,
  Employee,
  ExpenseClaim,
  ExpenseRecord,
  ExtractionJob,
  FiscalPeriod,
  GoodsReceipt,
  Item,
  ItemCategory,
  JournalEntry,
  Lead,
  LeaveRequest,
  PickList,
  PurchaseOrder,
  PurchaseRequisition,
  Quotation,
  SalesInvoice,
  SalesOrder,
  SalesReturn,
  Shipment,
  StockBalance,
  StockMovement,
  StockTransfer,
  SupplierInvoice,
  TaxCode,
  Tenant,
  UnitOfMeasure,
  Vendor,
  Warehouse,
} from '@/types/domain';

export const DEMO_TENANT_ID = '11111111-1111-1111-1111-111111111111';

export interface AppDatabaseState {
  tenants: Tenant[];
  activeTenantId: string | null;
  branches: Branch[];
  warehouses: Warehouse[];
  leads: Lead[];
  customers: Customer[];
  vendors: Vendor[];
  item_categories: ItemCategory[];
  units_of_measure: UnitOfMeasure[];
  tax_codes: TaxCode[];
  items: Item[];
  stock_balances: StockBalance[];
  stock_movements: StockMovement[];
  stock_transfers: StockTransfer[];
  quotations: Quotation[];
  sales_orders: SalesOrder[];
  pick_lists: PickList[];
  shipments: Shipment[];
  sales_invoices: SalesInvoice[];
  receipts: CustomerReceipt[];
  sales_returns: SalesReturn[];
  purchase_requisitions: PurchaseRequisition[];
  purchase_orders: PurchaseOrder[];
  goods_receipts: GoodsReceipt[];
  supplier_invoices: SupplierInvoice[];
  chart_of_accounts: ChartAccount[];
  fiscal_periods: FiscalPeriod[];
  bank_accounts: BankAccount[];
  journal_entries: JournalEntry[];
  expenses: ExpenseRecord[];
  employees: Employee[];
  attendance_records: AttendanceRecord[];
  leave_requests: LeaveRequest[];
  expense_claims: ExpenseClaim[];
  approval_tasks: ApprovalTask[];
  documents: DocumentRecord[];
  extraction_jobs: ExtractionJob[];
  agent_policies: AgentPolicy[];
  agent_runs: AgentRun[];
  agent_approvals: AgentApproval[];
  audit_events: AuditEvent[];
  domain_events: DomainEvent[];
  idempotency_keys: string[];
}

const CUSTOMER_NAMES = [
  ['Deccan Infra & Electricals', 'Hyderabad', 'Telangana', '36AAACD1234F1Z5'],
  ['Kaveri Industrial Supplies', 'Bengaluru', 'Karnataka', '29AAACK2345G1Z2'],
  ['Nizamabad Agro & Hardware', 'Nizamabad', 'Telangana', '36AAACN3456H1Z8'],
  ['Vijayanagar Traders LLP', 'Hubballi', 'Karnataka', '29AAACV4567J1Z1'],
  ['Godavari MEP Contractors', 'Visakhapatnam', 'Andhra Pradesh', '37AAACG5678K1Z4'],
  ['Sri Sai Distributors', 'Vijayawada', 'Andhra Pradesh', '37AAACS6789L1Z9'],
  ['Malnad Engineering Works', 'Mysuru', 'Karnataka', '29AAACM7890M1Z3'],
  ['Charminar Builders Mart', 'Hyderabad', 'Telangana', '36AAACC8901N1Z6'],
  ['Peenya Precision Tools', 'Bengaluru', 'Karnataka', '29AAACP9012P1Z0'],
  ['Coromandel Logistics Hub', 'Chennai', 'Tamil Nadu', '33AAACC0123Q1Z7'],
  ['Telangana Power Systems', 'Warangal', 'Telangana', '36AAACT1122R1Z4'],
  ['Bharath Packaging Solutions', 'Pune', 'Maharashtra', '27AAACB2233S1Z2'],
  ['Sahyadri Hardware Depot', 'Belagavi', 'Karnataka', '29AAACS3344T1Z8'],
  ['Krishna Valley Enterprises', 'Guntur', 'Andhra Pradesh', '37AAACK4455U1Z5'],
  ['Metro Facility Services', 'Bengaluru', 'Karnataka', '29AAACM5566V1Z1'],
  ['Secunderabad Steel & Pipe', 'Secunderabad', 'Telangana', '36AAACS6677W1Z9'],
  ['Tirupati Electrical Mart', 'Tirupati', 'Andhra Pradesh', '37AAACT7788X1Z3'],
  ['Hosur Auto Ancillaries', 'Hosur', 'Tamil Nadu', '33AAACH8899Y1Z6'],
  ['Kochi Marine & Hardware', 'Kochi', 'Kerala', '32AAACK9900Z1Z2'],
  ['Raichur Commercial Stores', 'Raichur', 'Karnataka', '29AAACR0011A1Z4'],
] as const;

const VENDOR_NAMES = [
  ['Havells Regional Wholesale', 'Hyderabad', 'Electrical & Switchgear', '36AAACH1001A1Z1', 30, 96],
  ['Bosch Industrial Fasteners India', 'Bengaluru', 'Industrial Fasteners', '29AAACB2002B1Z2', 45, 94],
  ['Uflex Packaging Distributors', 'Pune', 'Packaging & Consumables', '27AAACU3003C1Z3', 30, 91],
  ['Kirloskar Valve & Pipe Corp', 'Mumbai', 'Plumbing & Valves', '27AAACK4004D1Z4', 30, 89],
  ['3M Safety & PPE Supply', 'Bengaluru', 'Safety & PPE', '29AAACT5005E1Z5', 15, 98],
  ['Polycab Cable Agencies', 'Hyderabad', 'Electrical & Switchgear', '36AAACP6006F1Z6', 30, 92],
  ['Sundram Fasteners Depot', 'Chennai', 'Industrial Fasteners', '33AAACS7007G1Z7', 45, 95],
  ['Supreme Piping Systems', 'Hyderabad', 'Plumbing & Valves', '36AAACS8008H1Z8', 30, 90],
  ['Karam PPE Manufacturing', 'Noida', 'Safety & PPE', '09AAACK9009J1Z9', 30, 93],
  ['Astral Adhesive & Tapes', 'Ahmedabad', 'Packaging & Consumables', '24AAACA0010K1Z0', 15, 97],
] as const;

const CATEGORIES = [
  'Electrical & Switchgear',
  'Industrial Fasteners',
  'Packaging & Consumables',
  'Plumbing & Valves',
  'Safety & PPE',
] as const;

const ITEM_NAMES: { name: string; cat: (typeof CATEGORIES)[number]; uom: string; cost: number; price: number; gst: number; hsn: string }[] = [
  { name: 'MCB 32A Double Pole C-Curve', cat: 'Electrical & Switchgear', uom: 'NOS', cost: 280, price: 390, gst: 18, hsn: '8536' },
  { name: 'FR PVC Insulated Cable 2.5 sqmm (90m)', cat: 'Electrical & Switchgear', uom: 'COIL', cost: 1850, price: 2450, gst: 18, hsn: '8544' },
  { name: 'Industrial LED High-Bay 150W', cat: 'Electrical & Switchgear', uom: 'NOS', cost: 3400, price: 4650, gst: 18, hsn: '9405' },
  { name: '3-Phase Distribution Board 8-Way', cat: 'Electrical & Switchgear', uom: 'NOS', cost: 2200, price: 2980, gst: 18, hsn: '8537' },
  { name: 'Digital Sub-Meter 3-Phase CT Operated', cat: 'Electrical & Switchgear', uom: 'NOS', cost: 1650, price: 2250, gst: 18, hsn: '9028' },
  { name: 'Heavy Duty Contactor 40A 230V', cat: 'Electrical & Switchgear', uom: 'NOS', cost: 1120, price: 1540, gst: 18, hsn: '8536' },
  { name: 'Modular Industrial Socket 32A IP67', cat: 'Electrical & Switchgear', uom: 'NOS', cost: 640, price: 890, gst: 18, hsn: '8536' },
  { name: 'Surge Protection Device Type-2 4P', cat: 'Electrical & Switchgear', uom: 'NOS', cost: 2950, price: 3990, gst: 18, hsn: '8536' },

  { name: 'SS304 Hex Bolt M10x50mm (Box/100)', cat: 'Industrial Fasteners', uom: 'BOX', cost: 720, price: 980, gst: 18, hsn: '7318' },
  { name: 'High-Tensile Anchor Fastener M12x100 (Box/50)', cat: 'Industrial Fasteners', uom: 'BOX', cost: 940, price: 1290, gst: 18, hsn: '7318' },
  { name: 'Nylock Lock Nut M10 SS304 (Pack/200)', cat: 'Industrial Fasteners', uom: 'PACK', cost: 480, price: 660, gst: 18, hsn: '7318' },
  { name: 'Spring Washer M12 Zinc Plated (Pack/500)', cat: 'Industrial Fasteners', uom: 'PACK', cost: 350, price: 490, gst: 18, hsn: '7318' },
  { name: 'Self-Drilling Screw 12x35mm (Box/500)', cat: 'Industrial Fasteners', uom: 'BOX', cost: 610, price: 840, gst: 18, hsn: '7318' },
  { name: 'Threaded Rod M16 1-Meter GI', cat: 'Industrial Fasteners', uom: 'NOS', cost: 195, price: 275, gst: 18, hsn: '7318' },
  { name: 'Blind Rivet Aluminium 4.8x16mm (Box/500)', cat: 'Industrial Fasteners', uom: 'BOX', cost: 540, price: 760, gst: 18, hsn: '8308' },
  { name: 'Heavy Duty U-Clamp 2-Inch GI (Pack/25)', cat: 'Industrial Fasteners', uom: 'PACK', cost: 430, price: 590, gst: 18, hsn: '7326' },

  { name: 'BOPP Packing Tape 48mmx65m Clear (Box/72)', cat: 'Packaging & Consumables', uom: 'BOX', cost: 1450, price: 1920, gst: 18, hsn: '3919' },
  { name: 'LLDPE Stretch Wrap Film 500mm 23Micron', cat: 'Packaging & Consumables', uom: 'ROLL', cost: 520, price: 710, gst: 18, hsn: '3920' },
  { name: '5-Ply Corrugated Master Carton 18x14x12', cat: 'Packaging & Consumables', uom: 'BUNDLE', cost: 1180, price: 1580, gst: 12, hsn: '4819' },
  { name: 'PP Box Strapping Roll 12mm (2000m)', cat: 'Packaging & Consumables', uom: 'ROLL', cost: 890, price: 1210, gst: 18, hsn: '3920' },
  { name: 'Bubble Wrap Roll 1m x 50m Heavy', cat: 'Packaging & Consumables', uom: 'ROLL', cost: 740, price: 990, gst: 18, hsn: '3921' },
  { name: 'Thermal Shipping Labels 4x6 (Roll/1000)', cat: 'Packaging & Consumables', uom: 'ROLL', cost: 260, price: 370, gst: 18, hsn: '4821' },
  { name: 'Silica Gel Desiccant 10g Pouches (Pack/500)', cat: 'Packaging & Consumables', uom: 'PACK', cost: 390, price: 540, gst: 18, hsn: '2811' },
  { name: 'Industrial Cable Tie 300mm Black (Pack/1000)', cat: 'Packaging & Consumables', uom: 'PACK', cost: 680, price: 940, gst: 18, hsn: '3926' },

  { name: 'Forged Brass Ball Valve 1-Inch PN25', cat: 'Plumbing & Valves', uom: 'NOS', cost: 460, price: 640, gst: 18, hsn: '8481' },
  { name: 'UPVC Schedule-80 Pipe 2-Inch (3m)', cat: 'Plumbing & Valves', uom: 'LEN', cost: 590, price: 810, gst: 18, hsn: '3917' },
  { name: 'CI Wafer Butterfly Valve 100mm PN16', cat: 'Plumbing & Valves', uom: 'NOS', cost: 2850, price: 3890, gst: 18, hsn: '8481' },
  { name: 'SS316 Non-Return Check Valve 1.5-Inch', cat: 'Plumbing & Valves', uom: 'NOS', cost: 1720, price: 2350, gst: 18, hsn: '8481' },
  { name: 'PTFE Thread Seal Tape 12mm (Box/100)', cat: 'Plumbing & Valves', uom: 'BOX', cost: 620, price: 860, gst: 18, hsn: '3919' },
  { name: 'Pressure Reducing Valve 3/4-Inch Brass', cat: 'Plumbing & Valves', uom: 'NOS', cost: 1380, price: 1890, gst: 18, hsn: '8481' },
  { name: 'CPVC Solvent Cement Heavy Duty 500ml', cat: 'Plumbing & Valves', uom: 'TIN', cost: 310, price: 440, gst: 18, hsn: '3506' },
  { name: 'Glycerine Filled Pressure Gauge 0-16 Bar', cat: 'Plumbing & Valves', uom: 'NOS', cost: 540, price: 750, gst: 18, hsn: '9026' },

  { name: 'IS-2925 Industrial Safety Helmet Ratchet', cat: 'Safety & PPE', uom: 'NOS', cost: 190, price: 275, gst: 18, hsn: '6506' },
  { name: 'Steel Toe Safety Shoes Size 8-10', cat: 'Safety & PPE', uom: 'PAIR', cost: 820, price: 1150, gst: 12, hsn: '6403' },
  { name: 'Cut-Resistant Nitrile Gloves Level-5 (Pack/12)', cat: 'Safety & PPE', uom: 'PACK', cost: 960, price: 1340, gst: 18, hsn: '6116' },
  { name: 'High-Vis Reflective Safety Vest 120GSM', cat: 'Safety & PPE', uom: 'NOS', cost: 135, price: 195, gst: 12, hsn: '6211' },
  { name: 'Full Body Safety Harness Double Lanyard', cat: 'Safety & PPE', uom: 'NOS', cost: 1580, price: 2190, gst: 18, hsn: '6307' },
  { name: 'Anti-Fog Polycarbonate Safety Goggles (Box/10)', cat: 'Safety & PPE', uom: 'BOX', cost: 710, price: 990, gst: 18, hsn: '9004' },
  { name: 'N95 Particulate Respirator Mask (Box/20)', cat: 'Safety & PPE', uom: 'BOX', cost: 440, price: 620, gst: 12, hsn: '6307' },
  { name: 'ABC Dry Powder Fire Extinguisher 6kg ISI', cat: 'Safety & PPE', uom: 'NOS', cost: 1490, price: 2050, gst: 18, hsn: '8424' },
];

const LOW_STOCK_INDICES = new Set([2, 7, 14, 23, 32]); // SKU-1003, SKU-1008, SKU-1015, SKU-1024, SKU-1033

export function createSeedDatabase(): AppDatabaseState {
  const tenant: Tenant = {
    id: DEMO_TENANT_ID,
    legal_name: 'Aster Trading & Distribution Pvt Ltd',
    display_name: 'Aster Trading & Distribution',
    tax_no: '36AABCA9281K1Z4',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    industry_pack: 'Trading & Distribution',
    fiscal_year_start: '2026-04-01',
    is_demo: true,
  };

  const branches: Branch[] = [
    {
      id: 'br-hyd',
      tenant_id: DEMO_TENANT_ID,
      code: 'HQ-HYD',
      name: 'Hyderabad Head Office & Hub',
      city: 'Hyderabad',
      state: 'Telangana',
      is_hq: true,
      status: 'ACTIVE',
    },
    {
      id: 'br-blr',
      tenant_id: DEMO_TENANT_ID,
      code: 'BR-BLR',
      name: 'Bengaluru Regional Branch',
      city: 'Bengaluru',
      state: 'Karnataka',
      is_hq: false,
      status: 'ACTIVE',
    },
  ];

  const warehouses: Warehouse[] = [
    {
      id: 'wh-hyd-01',
      tenant_id: DEMO_TENANT_ID,
      branch_id: 'br-hyd',
      code: 'WH-HYD-01',
      name: 'Jeedimetla Central Depot',
      city: 'Hyderabad',
      capacity_pct: 74,
      status: 'ACTIVE',
    },
    {
      id: 'wh-blr-01',
      tenant_id: DEMO_TENANT_ID,
      branch_id: 'br-blr',
      code: 'WH-BLR-01',
      name: 'Peenya Distribution Hub',
      city: 'Bengaluru',
      capacity_pct: 61,
      status: 'ACTIVE',
    },
  ];

  const customers: Customer[] = CUSTOMER_NAMES.map(([name, city, state, gstin], i) => ({
    id: `cust-${String(i + 1).padStart(3, '0')}`,
    tenant_id: DEMO_TENANT_ID,
    code: `CUST-${String(i + 101)}`,
    name,
    gstin,
    city,
    state,
    credit_limit: 500000 + (i % 5) * 250000,
    payment_terms_days: i % 2 === 0 ? 30 : 45,
    outstanding_ar: i === 0 ? 184080 : i === 1 ? 142780 : (i % 4) * 45000,
    contact_name: `Procurement Desk (${city})`,
    contact_email: `accounts@${name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 12)}.in`,
    contact_phone: `+91 98490 ${String(10000 + i * 317).slice(0, 5)}`,
    status: 'ACTIVE',
  }));

  const vendors: Vendor[] = VENDOR_NAMES.map(([name, city, category, gstin, terms, onTime], i) => ({
    id: `vend-${String(i + 1).padStart(3, '0')}`,
    tenant_id: DEMO_TENANT_ID,
    code: `VEND-${String(i + 201)}`,
    name,
    gstin,
    city,
    category,
    payment_terms_days: terms,
    outstanding_ap: i === 0 ? 112100 : (i % 3) * 68000,
    on_time_rate: onTime,
    contact_name: `Channel Manager (${city})`,
    contact_email: `orders@${name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10)}.co.in`,
    status: 'ACTIVE',
  }));

  const items: Item[] = ITEM_NAMES.map((it, idx) => ({
    id: `item-${String(idx + 1).padStart(3, '0')}`,
    tenant_id: DEMO_TENANT_ID,
    sku: `SKU-${1001 + idx}`,
    name: it.name,
    category: it.cat,
    uom: it.uom,
    hsn_code: it.hsn,
    gst_rate: it.gst,
    standard_cost: it.cost,
    selling_price: it.price,
    reorder_point: LOW_STOCK_INDICES.has(idx) ? 45 : 25,
    reorder_qty: LOW_STOCK_INDICES.has(idx) ? 100 : 60,
    preferred_vendor_id: vendors[idx % vendors.length].id,
    status: 'ACTIVE',
  }));

  const stock_balances: StockBalance[] = [];
  const stock_movements: StockMovement[] = [];

  items.forEach((item, idx) => {
    const isLow = LOW_STOCK_INDICES.has(idx);
    const hydOnHand = isLow ? 14 : 85 + (idx % 6) * 20;
    const hydReserved = idx === 0 ? 10 : idx === 1 ? 5 : 0;
    stock_balances.push({
      id: `sb-hyd-${idx + 1}`,
      tenant_id: DEMO_TENANT_ID,
      item_id: item.id,
      warehouse_id: 'wh-hyd-01',
      on_hand_qty: hydOnHand,
      reserved_qty: hydReserved,
      available_qty: hydOnHand - hydReserved,
      avg_unit_cost: item.standard_cost,
    });

    const blrOnHand = isLow ? 6 : 45 + (idx % 4) * 15;
    stock_balances.push({
      id: `sb-blr-${idx + 1}`,
      tenant_id: DEMO_TENANT_ID,
      item_id: item.id,
      warehouse_id: 'wh-blr-01',
      on_hand_qty: blrOnHand,
      reserved_qty: 0,
      available_qty: blrOnHand,
      avg_unit_cost: item.standard_cost,
    });

    if (idx < 12) {
      stock_movements.push({
        id: `sm-open-${idx + 1}`,
        tenant_id: DEMO_TENANT_ID,
        item_id: item.id,
        warehouse_id: 'wh-hyd-01',
        movement_type: 'OPENING_BALANCE',
        qty_delta: hydOnHand,
        unit_cost: item.standard_cost,
        reference_type: 'OPENING',
        reference_no: 'OB-FY26-01',
        created_by: 'Aarav Sharma',
        created_at: '2026-11-01T09:00:00Z',
      });
    }
  });

  const leads: Lead[] = [
    {
      id: 'lead-001',
      tenant_id: DEMO_TENANT_ID,
      company_name: 'Surya Infra Projects Pvt Ltd',
      contact_name: 'Ramesh Verma',
      email: 'ramesh@suryainfra.in',
      phone: '+91 98480 44210',
      source: 'WEBSITE_DEMO',
      stage: 'QUALIFIED',
      estimated_value: 425000,
      owner_id: 'usr-sales-01',
      owner_name: 'Priya Nair',
      next_action: 'Send Electrical & PPE rate card',
      created_at: '2026-12-08T10:15:00Z',
    },
    {
      id: 'lead-002',
      tenant_id: DEMO_TENANT_ID,
      company_name: 'Vanguard Cold Storage LLP',
      contact_name: 'Deepak Menon',
      email: 'deepak@vanguardcold.in',
      phone: '+91 99001 77823',
      source: 'REFERRAL',
      stage: 'PROPOSAL',
      estimated_value: 280000,
      owner_id: 'usr-sales-01',
      owner_name: 'Priya Nair',
      next_action: 'Follow up on valve & packaging quote',
      created_at: '2026-12-10T14:30:00Z',
    },
    {
      id: 'lead-003',
      tenant_id: DEMO_TENANT_ID,
      company_name: 'Navabharat Logistics Park',
      contact_name: 'Anitha Rao',
      email: 'anitha@navabharatpark.com',
      phone: '+91 97400 31299',
      source: 'INBOUND',
      stage: 'NEW',
      estimated_value: 610000,
      owner_id: 'usr-sales-01',
      owner_name: 'Priya Nair',
      next_action: 'Discovery call scheduled',
      created_at: '2026-12-12T09:20:00Z',
    },
  ];

  const quotations: Quotation[] = [
    {
      id: 'qt-00001',
      tenant_id: DEMO_TENANT_ID,
      quote_no: 'QT-00001',
      customer_id: customers[0].id,
      customer_name: customers[0].name,
      quote_date: '2026-12-10',
      valid_until: '2026-12-25',
      status: 'APPROVED',
      subtotal: 109450,
      tax_total: 19701,
      grand_total: 129151,
      created_by: 'Priya Nair',
      lines: [
        {
          id: 'qtl-1',
          item_id: items[0].id,
          sku: items[0].sku,
          item_name: items[0].name,
          qty: 50,
          unit_price: 390,
          discount_pct: 5,
          gst_rate: 18,
          line_total: 18525,
        },
        {
          id: 'qtl-2',
          item_id: items[1].id,
          sku: items[1].sku,
          item_name: items[1].name,
          qty: 25,
          unit_price: 2450,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 61250,
        },
        {
          id: 'qtl-3',
          item_id: items[3].id,
          sku: items[3].sku,
          item_name: items[3].name,
          qty: 10,
          unit_price: 2980,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 29800,
        },
      ],
    },
    {
      id: 'qt-00002',
      tenant_id: DEMO_TENANT_ID,
      quote_no: 'QT-00002',
      customer_id: customers[3].id,
      customer_name: customers[3].name,
      quote_date: '2026-12-11',
      valid_until: '2026-12-28',
      status: 'SUBMITTED',
      subtotal: 58000,
      tax_total: 10440,
      grand_total: 68440,
      created_by: 'Priya Nair',
      lines: [
        {
          id: 'qtl-4',
          item_id: items[16].id,
          sku: items[16].sku,
          item_name: items[16].name,
          qty: 20,
          unit_price: 1920,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 38400,
        },
        {
          id: 'qtl-5',
          item_id: items[8].id,
          sku: items[8].sku,
          item_name: items[8].name,
          qty: 20,
          unit_price: 980,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 19600,
        },
      ],
    },
  ];

  const sales_orders: SalesOrder[] = [
    {
      id: 'so-00001',
      tenant_id: DEMO_TENANT_ID,
      order_no: 'SO-00001',
      customer_id: customers[4].id,
      customer_name: customers[4].name,
      warehouse_id: 'wh-hyd-01',
      order_date: '2026-12-11',
      status: 'APPROVED',
      subtotal: 49000,
      tax_total: 8820,
      grand_total: 57820,
      created_by: 'Priya Nair',
      lines: [
        {
          id: 'sol-1',
          item_id: items[1].id,
          sku: items[1].sku,
          item_name: items[1].name,
          qty: 20,
          unit_price: 2450,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 49000,
        },
      ],
    },
  ];

  const pick_lists: PickList[] = [
    {
      id: 'pl-00001',
      tenant_id: DEMO_TENANT_ID,
      pick_no: 'PL-00001',
      sales_order_id: 'so-00001',
      order_no: 'SO-00001',
      warehouse_id: 'wh-hyd-01',
      status: 'OPEN',
      assigned_to: 'Karthik Reddy',
      created_at: '2026-12-11T11:30:00Z',
    },
  ];

  const shipments: Shipment[] = [
    {
      id: 'shp-00001',
      tenant_id: DEMO_TENANT_ID,
      shipment_no: 'SHP-00001',
      sales_order_id: 'so-00000',
      order_no: 'SO-00000',
      customer_name: customers[0].name,
      warehouse_id: 'wh-hyd-01',
      carrier: 'TCI Freight Express',
      tracking_no: 'TCI-HYD-88412',
      dispatched_at: '2026-11-18T16:20:00Z',
      status: 'DELIVERED',
    },
  ];

  const sales_invoices: SalesInvoice[] = [
    {
      id: 'inv-00001',
      tenant_id: DEMO_TENANT_ID,
      invoice_no: 'INV-00001',
      order_no: 'SO-00000',
      customer_id: customers[0].id,
      customer_name: customers[0].name,
      invoice_date: '2026-11-05',
      due_date: '2026-12-05',
      status: 'OVERDUE',
      subtotal: 156000,
      tax_total: 28080,
      grand_total: 184080,
      amount_paid: 0,
      balance_due: 184080,
      lines: [
        {
          id: 'invl-1',
          item_id: items[2].id,
          sku: items[2].sku,
          item_name: items[2].name,
          qty: 20,
          unit_price: 4650,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 93000,
        },
        {
          id: 'invl-2',
          item_id: items[26].id,
          sku: items[26].sku,
          item_name: items[26].name,
          qty: 16,
          unit_price: 3937.5,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 63000,
        },
      ],
    },
    {
      id: 'inv-00002',
      tenant_id: DEMO_TENANT_ID,
      invoice_no: 'INV-00002',
      customer_id: customers[1].id,
      customer_name: customers[1].name,
      invoice_date: '2026-11-01',
      due_date: '2026-12-01',
      status: 'OVERDUE',
      subtotal: 121000,
      tax_total: 21780,
      grand_total: 142780,
      amount_paid: 0,
      balance_due: 142780,
      lines: [
        {
          id: 'invl-3',
          item_id: items[16].id,
          sku: items[16].sku,
          item_name: items[16].name,
          qty: 50,
          unit_price: 1920,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 96000,
        },
        {
          id: 'invl-4',
          item_id: items[9].id,
          sku: items[9].sku,
          item_name: items[9].name,
          qty: 20,
          unit_price: 1250,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 25000,
        },
      ],
    },
    {
      id: 'inv-00003',
      tenant_id: DEMO_TENANT_ID,
      invoice_no: 'INV-00003',
      customer_id: customers[2].id,
      customer_name: customers[2].name,
      invoice_date: '2026-12-02',
      due_date: '2027-01-01',
      status: 'COMPLETED',
      subtotal: 80000,
      tax_total: 14400,
      grand_total: 94400,
      amount_paid: 94400,
      balance_due: 0,
      lines: [
        {
          id: 'invl-5',
          item_id: items[1].id,
          sku: items[1].sku,
          item_name: items[1].name,
          qty: 32,
          unit_price: 2500,
          discount_pct: 0,
          gst_rate: 18,
          line_total: 80000,
        },
      ],
    },
  ];

  const receipts: CustomerReceipt[] = [
    {
      id: 'rcpt-00001',
      tenant_id: DEMO_TENANT_ID,
      receipt_no: 'RCPT-00001',
      invoice_id: 'inv-00003',
      invoice_no: 'INV-00003',
      customer_id: customers[2].id,
      customer_name: customers[2].name,
      receipt_date: '2026-12-06',
      amount: 94400,
      payment_method: 'NEFT',
      reference_no: 'UTR426120698412',
      created_by: 'Rajesh Kulkarni',
    },
  ];

  const sales_returns: SalesReturn[] = [
    {
      id: 'sr-00001',
      tenant_id: DEMO_TENANT_ID,
      return_no: 'SR-00001',
      invoice_no: 'INV-00003',
      customer_name: customers[2].name,
      item_name: items[0].name,
      qty: 4,
      reason: 'Damaged outer carton on arrival',
      credit_amount: 1840,
      status: 'RECEIVED',
      created_at: '2026-12-07T15:10:00Z',
    },
  ];

  const purchase_requisitions: PurchaseRequisition[] = [
    {
      id: 'pr-00001',
      tenant_id: DEMO_TENANT_ID,
      pr_no: 'PR-00001',
      requested_by: 'usr-proc-01',
      requested_by_name: 'Vikram Rao',
      department: 'Procurement',
      required_date: '2026-12-20',
      reason: 'Replenish Surge Protection Devices & Safety Helmets for Q4 orders',
      status: 'SUBMITTED',
      estimated_total: 166500,
      created_at: '2026-12-11T09:45:00Z',
      lines: [
        {
          id: 'prl-1',
          item_id: items[7].id,
          sku: items[7].sku,
          item_name: items[7].name,
          qty: 50,
          estimated_unit_cost: 2950,
          line_total: 147500,
        },
        {
          id: 'prl-2',
          item_id: items[32].id,
          sku: items[32].sku,
          item_name: items[32].name,
          qty: 100,
          estimated_unit_cost: 190,
          line_total: 19000,
        },
      ],
    },
  ];

  const purchase_orders: PurchaseOrder[] = [
    {
      id: 'po-00001',
      tenant_id: DEMO_TENANT_ID,
      po_no: 'PO-00001',
      vendor_id: vendors[0].id,
      vendor_name: vendors[0].name,
      warehouse_id: 'wh-hyd-01',
      order_date: '2026-12-03',
      expected_date: '2026-12-14',
      status: 'ISSUED',
      subtotal: 85000,
      tax_total: 15300,
      grand_total: 100300,
      lines: [
        {
          id: 'pol-1',
          item_id: items[2].id,
          sku: items[2].sku,
          item_name: items[2].name,
          qty_ordered: 25,
          qty_received: 0,
          unit_cost: 3400,
          gst_rate: 18,
          line_total: 85000,
        },
      ],
    },
    {
      id: 'po-00002',
      tenant_id: DEMO_TENANT_ID,
      po_no: 'PO-00002',
      vendor_id: vendors[1].id,
      vendor_name: vendors[1].name,
      warehouse_id: 'wh-hyd-01',
      order_date: '2026-12-04',
      expected_date: '2026-12-15',
      status: 'PARTIAL_RECEIVED',
      subtotal: 94000,
      tax_total: 16920,
      grand_total: 110920,
      lines: [
        {
          id: 'pol-2',
          item_id: items[9].id,
          sku: items[9].sku,
          item_name: items[9].name,
          qty_ordered: 100,
          qty_received: 80,
          unit_cost: 940,
          gst_rate: 18,
          line_total: 94000,
        },
      ],
    },
  ];

  const goods_receipts: GoodsReceipt[] = [
    {
      id: 'grn-00001',
      tenant_id: DEMO_TENANT_ID,
      grn_no: 'GRN-00001',
      po_id: 'po-00002',
      po_no: 'PO-00002',
      vendor_name: vendors[1].name,
      warehouse_id: 'wh-hyd-01',
      receipt_date: '2026-12-09',
      status: 'POSTED',
      posted_by: 'Karthik Reddy',
      lines: [
        {
          id: 'grnl-1',
          item_id: items[9].id,
          sku: items[9].sku,
          item_name: items[9].name,
          qty_received: 80,
          qty_accepted: 80,
          unit_cost: 940,
        },
      ],
    },
    {
      id: 'grn-00002',
      tenant_id: DEMO_TENANT_ID,
      grn_no: 'GRN-00002',
      po_id: 'po-00001',
      po_no: 'PO-00001',
      vendor_name: vendors[0].name,
      warehouse_id: 'wh-hyd-01',
      receipt_date: '2026-12-12',
      status: 'DRAFT',
      lines: [
        {
          id: 'grnl-2',
          item_id: items[2].id,
          sku: items[2].sku,
          item_name: items[2].name,
          qty_received: 25,
          qty_accepted: 25,
          unit_cost: 3400,
        },
      ],
    },
  ];

  const supplier_invoices: SupplierInvoice[] = [
    {
      id: 'bill-00001',
      tenant_id: DEMO_TENANT_ID,
      bill_no: 'BILL-00001',
      vendor_id: vendors[1].id,
      vendor_name: vendors[1].name,
      po_no: 'PO-00002',
      grn_no: 'GRN-00001',
      bill_date: '2026-12-10',
      due_date: '2027-01-24',
      po_amount: 110920,
      grn_amount: 88736,
      billed_amount: 112100,
      variance_amount: 23364,
      match_status: 'THREE_WAY_TOTAL_VARIANCE',
      status: 'NEEDS_REVIEW',
      extraction_job_id: 'ext-00001',
    },
  ];

  const chart_of_accounts: ChartAccount[] = [
    { id: 'coa-1000', code: '1000', name: 'HDFC Current Account (Cash & Bank)', type: 'ASSET', balance: 2845000, is_system: true },
    { id: 'coa-1100', code: '1100', name: 'Accounts Receivable (Trade Debtors)', type: 'ASSET', balance: 326860, is_system: true },
    { id: 'coa-1200', code: '1200', name: 'Inventory Asset (Weighted Avg)', type: 'ASSET', balance: 3420500, is_system: true },
    { id: 'coa-1300', code: '1300', name: 'Input GST Credit Receivable', type: 'ASSET', balance: 142000, is_system: true },
    { id: 'coa-2000', code: '2000', name: 'Accounts Payable (Trade Creditors)', type: 'LIABILITY', balance: 248100, is_system: true },
    { id: 'coa-2100', code: '2100', name: 'Output GST Payable', type: 'LIABILITY', balance: 184200, is_system: true },
    { id: 'coa-3000', code: '3000', name: 'Share Capital & Retained Earnings', type: 'EQUITY', balance: 5000000, is_system: true },
    { id: 'coa-4000', code: '4000', name: 'Trading Sales Revenue', type: 'REVENUE', balance: 2450000, is_system: true },
    { id: 'coa-5000', code: '5000', name: 'Cost of Goods Sold (COGS)', type: 'EXPENSE', balance: 1620000, is_system: true },
    { id: 'coa-5200', code: '5200', name: 'Warehouse & Freight Expenses', type: 'EXPENSE', balance: 185000, is_system: false },
  ];

  const fiscal_periods: FiscalPeriod[] = [
    { id: 'fp-2026-11', name: 'FY26-27 Nov 2026', start_date: '2026-11-01', end_date: '2026-11-30', status: 'CLOSED' },
    { id: 'fp-2026-12', name: 'FY26-27 Dec 2026', start_date: '2026-12-01', end_date: '2026-12-31', status: 'OPEN' },
  ];

  const bank_accounts: BankAccount[] = [
    {
      id: 'bank-01',
      bank_name: 'HDFC Bank — Corporate Current',
      account_no_masked: 'XXXX-XXXX-4821',
      ifsc: 'HDFC0000512',
      account_type: 'CURRENT',
      gl_balance: 2845000,
      bank_statement_balance: 2845000,
      last_reconciled: '2026-12-11',
    },
    {
      id: 'bank-02',
      bank_name: 'ICICI Bank — Working Capital OD',
      account_no_masked: 'XXXX-XXXX-9014',
      ifsc: 'ICIC0001120',
      account_type: 'OD_CC',
      gl_balance: 620000,
      bank_statement_balance: 615500,
      last_reconciled: '2026-12-10',
    },
  ];

  const journal_entries: JournalEntry[] = [
    {
      id: 'je-00001',
      tenant_id: DEMO_TENANT_ID,
      journal_no: 'JE-00001',
      entry_date: '2026-12-06',
      period_id: 'fp-2026-12',
      reference_type: 'CUSTOMER_RECEIPT',
      reference_no: 'RCPT-00001',
      description: 'Customer payment received against INV-00003 via NEFT',
      status: 'POSTED',
      total_debit: 94400,
      total_credit: 94400,
      posted_by: 'Rajesh Kulkarni',
      created_at: '2026-12-06T14:00:00Z',
      lines: [
        { id: 'jl-1', account_code: '1000', account_name: 'HDFC Current Account (Cash & Bank)', debit: 94400, credit: 0, memo: 'UTR426120698412' },
        { id: 'jl-2', account_code: '1100', account_name: 'Accounts Receivable (Trade Debtors)', debit: 0, credit: 94400, memo: 'INV-00003 settled' },
      ],
    },
  ];

  const expenses: ExpenseRecord[] = [
    {
      id: 'exp-00001',
      tenant_id: DEMO_TENANT_ID,
      expense_no: 'EXP-00001',
      category: 'Warehouse & Freight',
      vendor_or_payee: 'TCI Freight Express',
      expense_date: '2026-12-09',
      amount: 18500,
      gst_amount: 3330,
      status: 'POSTED',
      created_by: 'Sneha Joshi',
    },
  ];

  const employees: Employee[] = [
    { id: 'emp-1', emp_code: 'EMP-001', full_name: 'Aarav Sharma', designation: 'Managing Director', department: 'Executive', branch_name: 'HQ-HYD', email: 'aarav.sharma@astertrading.in', status: 'ACTIVE', leave_balance_days: 14 },
    { id: 'emp-2', emp_code: 'EMP-002', full_name: 'Priya Nair', designation: 'Senior Sales Lead', department: 'Sales & CRM', branch_name: 'HQ-HYD', email: 'priya.nair@astertrading.in', status: 'ACTIVE', leave_balance_days: 11 },
    { id: 'emp-3', emp_code: 'EMP-003', full_name: 'Vikram Rao', designation: 'Procurement Manager', department: 'Procurement', branch_name: 'HQ-HYD', email: 'vikram.rao@astertrading.in', status: 'ACTIVE', leave_balance_days: 9 },
    { id: 'emp-4', emp_code: 'EMP-004', full_name: 'Karthik Reddy', designation: 'Warehouse Supervisor', department: 'Warehouse & Logistics', branch_name: 'HQ-HYD', email: 'karthik.reddy@astertrading.in', status: 'ACTIVE', leave_balance_days: 12 },
    { id: 'emp-5', emp_code: 'EMP-005', full_name: 'Sneha Joshi', designation: 'Accounts Executive', department: 'Finance & Accounts', branch_name: 'HQ-HYD', email: 'sneha.joshi@astertrading.in', status: 'ACTIVE', leave_balance_days: 15 },
    { id: 'emp-6', emp_code: 'EMP-006', full_name: 'Rajesh Kulkarni', designation: 'Finance Controller', department: 'Finance & Accounts', branch_name: 'HQ-HYD', email: 'rajesh.kulkarni@astertrading.in', status: 'ACTIVE', leave_balance_days: 10 },
    { id: 'emp-7', emp_code: 'EMP-007', full_name: 'Meera Iyer', designation: 'Internal Auditor', department: 'Internal Audit', branch_name: 'BR-BLR', email: 'meera.iyer@astertrading.in', status: 'ACTIVE', leave_balance_days: 18 },
  ];

  const attendance_records: AttendanceRecord[] = employees.map((e, i) => ({
    id: `att-${i + 1}`,
    emp_code: e.emp_code,
    employee_name: e.full_name,
    date: '2026-12-12',
    check_in: '09:15 AM',
    check_out: '06:20 PM',
    status: i === 6 ? 'WFH' : 'PRESENT',
    source: 'BIOMETRIC',
  }));

  const leave_requests: LeaveRequest[] = [
    {
      id: 'lv-001',
      emp_code: 'EMP-004',
      employee_name: 'Karthik Reddy',
      leave_type: 'CASUAL',
      from_date: '2026-12-22',
      to_date: '2026-12-23',
      days: 2,
      reason: 'Family travel',
      status: 'PENDING',
    },
  ];

  const expense_claims: ExpenseClaim[] = [
    {
      id: 'ec-001',
      claim_no: 'CLM-00001',
      employee_name: 'Priya Nair',
      category: 'Client Travel (Hyd-Blr)',
      claim_date: '2026-12-08',
      amount: 6850,
      description: 'Visit to Kaveri Industrial Supplies & Peenya Precision Tools',
      status: 'SUBMITTED',
    },
  ];

  const approval_tasks: ApprovalTask[] = [
    {
      id: 'ap-task-001',
      tenant_id: DEMO_TENANT_ID,
      entity_type: 'PURCHASE_REQUISITION',
      entity_id: 'pr-00001',
      entity_no: 'PR-00001',
      title: 'Approve Purchase Requisition PR-00001 (SPD & Safety Helmets)',
      amount: 166500,
      initiator_id: 'usr-proc-01',
      initiator_name: 'Vikram Rao',
      required_role: 'FINANCE_APPROVER',
      status: 'PENDING',
      created_at: '2026-12-11T09:46:00Z',
    },
    {
      id: 'ap-task-002',
      tenant_id: DEMO_TENANT_ID,
      entity_type: 'QUOTATION',
      entity_id: 'qt-00002',
      entity_no: 'QT-00002',
      title: 'Approve Quotation QT-00002 for Vijayanagar Traders LLP',
      amount: 68440,
      initiator_id: 'usr-sales-01',
      initiator_name: 'Priya Nair',
      required_role: 'FINANCE_APPROVER',
      status: 'PENDING',
      created_at: '2026-12-11T16:10:00Z',
    },
  ];

  const documents: DocumentRecord[] = [
    {
      id: 'doc-00001',
      tenant_id: DEMO_TENANT_ID,
      file_name: 'Bosch_Fasteners_TaxInvoice_BIF-9921.pdf',
      doc_type: 'SUPPLIER_INVOICE',
      file_size_kb: 412,
      storage_path: `${DEMO_TENANT_ID}/invoices/Bosch_Fasteners_TaxInvoice_BIF-9921.pdf`,
      uploaded_by: 'Sneha Joshi',
      uploaded_at: '2026-12-10T11:15:00Z',
      extraction_status: 'NEEDS_REVIEW',
    },
    {
      id: 'doc-00002',
      tenant_id: DEMO_TENANT_ID,
      file_name: 'POD_TCI_HYD_88412_Signed.jpg',
      doc_type: 'POD',
      file_size_kb: 285,
      storage_path: `${DEMO_TENANT_ID}/pod/POD_TCI_HYD_88412_Signed.jpg`,
      uploaded_by: 'Karthik Reddy',
      uploaded_at: '2026-11-19T10:05:00Z',
      extraction_status: 'VERIFIED',
    },
  ];

  const extraction_jobs: ExtractionJob[] = [
    {
      id: 'ext-00001',
      tenant_id: DEMO_TENANT_ID,
      document_id: 'doc-00001',
      file_name: 'Bosch_Fasteners_TaxInvoice_BIF-9921.pdf',
      status: 'NEEDS_REVIEW',
      confidence_score: 0.94,
      validation_flags: ['THREE_WAY_TOTAL_VARIANCE', 'QTY_EXCEEDS_GRN'],
      linked_bill_id: 'bill-00001',
      created_at: '2026-12-10T11:15:30Z',
      extracted_fields: {
        vendor_name: 'Bosch Industrial Fasteners India',
        invoice_no: 'BILL-00001',
        invoice_date: '2026-12-10',
        po_no: 'PO-00002',
        grn_no: 'GRN-00001',
        subtotal: 95000,
        gst_amount: 17100,
        grand_total: 112100,
        line_items: [
          {
            description: 'High-Tensile Anchor Fastener M12x100 (Box/50) — Billed 100 vs GRN 80',
            qty: 100,
            unit_price: 950,
            total: 95000,
          },
        ],
      },
    },
  ];

  const agent_policies: AgentPolicy[] = [
    {
      agent_code: 'ORCHESTRATOR',
      display_name: 'Business Orchestrator',
      description: 'Routes cross-domain queries across Sales, Procurement, Inventory, and Finance.',
      is_enabled: true,
      max_autonomy: 'L2',
      auto_approve_max_amount: 0,
      allowed_tools: ['query_kpis', 'delegate_specialist', 'summarize_risks'],
      escalation_role: 'OWNER_ADMIN',
    },
    {
      agent_code: 'CFO_AGENT',
      display_name: 'CFO Agent',
      description: 'Monitors cash position, AR/AP ageing, margins, and journal anomalies.',
      is_enabled: true,
      max_autonomy: 'L2',
      auto_approve_max_amount: 0,
      allowed_tools: ['read_gl', 'ar_ageing', 'ap_variance_check'],
      escalation_role: 'FINANCE_APPROVER',
    },
    {
      agent_code: 'INVENTORY_AGENT',
      display_name: 'Inventory Agent',
      description: 'Monitors reorder points, negative stock risks, and prepares replenishment drafts.',
      is_enabled: true,
      max_autonomy: 'L2',
      auto_approve_max_amount: 25000,
      allowed_tools: ['read_stock_balances', 'calculate_reorder', 'draft_purchase_requisition'],
      escalation_role: 'PROCUREMENT',
    },
    {
      agent_code: 'COLLECTIONS_AGENT',
      display_name: 'Collections Agent',
      description: 'Prioritizes overdue invoices and drafts customer payment reminders (WF05).',
      is_enabled: true,
      max_autonomy: 'L2',
      auto_approve_max_amount: 0,
      allowed_tools: ['read_overdue_ar', 'draft_collection_reminder', 'dispatch_email_wf05'],
      escalation_role: 'FINANCE_APPROVER',
    },
    {
      agent_code: 'PROCUREMENT_AGENT',
      display_name: 'Procurement Agent',
      description: 'Compares vendor lead times, pricing variances, and open POs.',
      is_enabled: true,
      max_autonomy: 'L1',
      auto_approve_max_amount: 0,
      allowed_tools: ['read_vendors', 'compare_quotes', 'check_3way_match'],
      escalation_role: 'PROCUREMENT',
    },
    {
      agent_code: 'SALES_AGENT',
      display_name: 'Sales Agent',
      description: 'Analyzes quote conversion, customer credit limits, and pipeline velocity.',
      is_enabled: true,
      max_autonomy: 'L1',
      auto_approve_max_amount: 0,
      allowed_tools: ['read_pipeline', 'check_credit_exposure'],
      escalation_role: 'SALES',
    },
    {
      agent_code: 'DOCUMENT_AGENT',
      display_name: 'Document AI Agent',
      description: 'Extracts supplier invoice fields via Claude Vision (WF03) and flags 3-way mismatches.',
      is_enabled: true,
      max_autonomy: 'L2',
      auto_approve_max_amount: 0,
      allowed_tools: ['extract_pdf_fields', 'match_po_grn'],
      escalation_role: 'FINANCE_MAKER',
    },
  ];

  const agent_runs: AgentRun[] = [
    {
      id: 'run-00001',
      tenant_id: DEMO_TENANT_ID,
      agent_code: 'INVENTORY_AGENT',
      prompt: 'Scheduled 4-hour low-stock scan across WH-HYD-01 and WH-BLR-01',
      status: 'AWAITING_APPROVAL',
      duration_ms: 1420,
      verified_facts: [
        '5 SKUs are below reorder point across WH-HYD-01 & WH-BLR-01 (SKU-1003, SKU-1008, SKU-1015, SKU-1024, SKU-1033).',
        'SKU-1003 (Industrial LED High-Bay 150W) has 20 total available vs reorder point 45.',
      ],
      assumptions: ['Lead time from Havells Regional Wholesale is 4 business days.'],
      recommendations: ['Raise draft Purchase Requisition for 100 units of SKU-1003 to restore safety stock.'],
      proposed_action: {
        action_type: 'CREATE_DRAFT_PR',
        summary: 'Draft PR for 100 x SKU-1003 (Industrial LED High-Bay 150W)',
        estimated_impact: 340000,
        requires_approval: true,
      },
      triggered_by: 'WF04 Scheduled Ops Monitor',
      created_at: '2026-12-12T08:00:00Z',
    },
  ];

  const agent_approvals: AgentApproval[] = [
    {
      id: 'ag-app-001',
      tenant_id: DEMO_TENANT_ID,
      agent_code: 'INVENTORY_AGENT',
      action_type: 'CREATE_DRAFT_PR',
      title: 'Replenish SKU-1003 (Industrial LED High-Bay 150W)',
      rationale: 'Combined available stock (20 NOS) fell below reorder point (45 NOS). Open PO-00001 covers 25 NOS, leaving a 20+ unit safety buffer gap.',
      evidence: [
        'WH-HYD-01 available: 14 NOS | WH-BLR-01 available: 6 NOS',
        'Reorder Point: 45 NOS | Standard Reorder Qty: 100 NOS',
        'Preferred Vendor: Havells Regional Wholesale (₹3,400/unit)',
      ],
      estimated_amount: 340000,
      status: 'PENDING',
      created_at: '2026-12-12T08:00:05Z',
      payload: {
        item_id: items[2].id,
        sku: items[2].sku,
        item_name: items[2].name,
        qty: 100,
        unit_cost: 3400,
      },
    },
    {
      id: 'ag-app-002',
      tenant_id: DEMO_TENANT_ID,
      agent_code: 'COLLECTIONS_AGENT',
      action_type: 'SEND_COLLECTION_REMINDER',
      title: 'Send Overdue AR Reminder for INV-00002 (Kaveri Industrial Supplies)',
      rationale: 'INV-00002 (₹1,42,780) is 11 days past due (Due: 01 Dec 2026). Polite reminder with NEFT/RTGS details queued for WF05 execution.',
      evidence: [
        'Invoice: INV-00002 | Amount: ₹1,42,780 | Due Date: 01 Dec 2026',
        'Customer Contact: accounts@kaveriindus.in',
        'Execution Channel: WF05 Approved Agent Executor (Email)',
      ],
      estimated_amount: 142780,
      status: 'PENDING',
      created_at: '2026-12-12T09:00:00Z',
      payload: {
        invoice_id: 'inv-00002',
        invoice_no: 'INV-00002',
        customer_name: customers[1].name,
        customer_email: customers[1].contact_email,
        amount_due: 142780,
      },
    },
  ];

  const audit_events: AuditEvent[] = [
    {
      id: 'aud-001',
      tenant_id: DEMO_TENANT_ID,
      actor_id: 'usr-fina-01',
      actor_name: 'Rajesh Kulkarni',
      actor_role: 'FINANCE_APPROVER',
      action: 'RECORD_RECEIPT',
      entity_type: 'RECEIPT',
      entity_no: 'RCPT-00001',
      details: 'Recorded ₹94,400 NEFT receipt for INV-00003 and posted JE-00001.',
      created_at: '2026-12-06T14:00:00Z',
    },
    {
      id: 'aud-002',
      tenant_id: DEMO_TENANT_ID,
      actor_id: 'usr-wh-01',
      actor_name: 'Karthik Reddy',
      actor_role: 'WAREHOUSE',
      action: 'POST_GRN',
      entity_type: 'GOODS_RECEIPT',
      entity_no: 'GRN-00001',
      details: 'Posted 80 BOX of SKU-1010 into WH-HYD-01 against PO-00002.',
      created_at: '2026-12-09T11:20:00Z',
    },
    {
      id: 'aud-003',
      tenant_id: DEMO_TENANT_ID,
      actor_id: 'usr-finm-01',
      actor_name: 'Sneha Joshi',
      actor_role: 'FINANCE_MAKER',
      action: 'DOC_EXTRACT_FLAGGED',
      entity_type: 'SUPPLIER_INVOICE',
      entity_no: 'BILL-00001',
      details: 'WF03 Document AI flagged THREE_WAY_TOTAL_VARIANCE (₹23,364) & QTY_EXCEEDS_GRN.',
      created_at: '2026-12-10T11:15:30Z',
    },
  ];

  const domain_events: DomainEvent[] = [
    {
      id: 'de-001',
      tenant_id: DEMO_TENANT_ID,
      event_type: 'stock.below_reorder_point',
      entity_no: 'SKU-1003',
      status: 'PROCESSED',
      n8n_workflow: 'WF01 Transactional Event Bus',
      created_at: '2026-12-12T08:00:02Z',
    },
    {
      id: 'de-002',
      tenant_id: DEMO_TENANT_ID,
      event_type: 'supplier_invoice.mismatch',
      entity_no: 'BILL-00001',
      status: 'PROCESSED',
      n8n_workflow: 'WF01 Transactional Event Bus',
      created_at: '2026-12-10T11:15:32Z',
    },
  ];

  return {
    tenants: [tenant],
    activeTenantId: DEMO_TENANT_ID,
    branches,
    warehouses,
    leads,
    customers,
    vendors,
    item_categories: [],
    units_of_measure: [],
    tax_codes: [],
    items,
    stock_balances,
    stock_movements,
    stock_transfers: [],
    quotations,
    sales_orders,
    pick_lists,
    shipments,
    sales_invoices,
    receipts,
    sales_returns,
    purchase_requisitions,
    purchase_orders,
    goods_receipts,
    supplier_invoices,
    chart_of_accounts,
    fiscal_periods,
    bank_accounts,
    journal_entries,
    expenses,
    employees,
    attendance_records,
    leave_requests,
    expense_claims,
    approval_tasks,
    documents,
    extraction_jobs,
    agent_policies,
    agent_runs,
    agent_approvals,
    audit_events,
    domain_events,
    idempotency_keys: [],
  };
}
