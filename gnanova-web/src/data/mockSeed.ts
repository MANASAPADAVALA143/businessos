import type { DemoDatabase, LeadStage, Priority, RoleDefinition } from '@/types';

export const ROLES: RoleDefinition[] = [
  { id: 'OWNER_ADMIN', label: 'Owner / Admin', user: 'Aarav Sharma', email: 'aarav@astertrading.demo', initials: 'AS' },
  { id: 'SALES', label: 'Sales Manager', user: 'Priya Nair', email: 'priya@astertrading.demo', initials: 'PN' },
  { id: 'PROCUREMENT', label: 'Procurement Lead', user: 'Vikram Rao', email: 'vikram@astertrading.demo', initials: 'VR' },
  { id: 'WAREHOUSE', label: 'Warehouse Supervisor', user: 'Karthik Reddy', email: 'karthik@astertrading.demo', initials: 'KR' },
  { id: 'FINANCE_MAKER', label: 'Finance Maker', user: 'Sneha Joshi', email: 'sneha@astertrading.demo', initials: 'SJ' },
  { id: 'FINANCE_APPROVER', label: 'Finance Approver', user: 'Rajesh Kulkarni', email: 'rajesh@astertrading.demo', initials: 'RK' },
  { id: 'HR_MANAGER', label: 'HR Manager', user: 'Neha Deshmukh', email: 'neha@astertrading.demo', initials: 'ND' },
  { id: 'AUDITOR', label: 'Auditor (Read-Only)', user: 'Meera Iyer', email: 'meera@astertrading.demo', initials: 'MI' },
];

export function buildInitialDemoDatabase(): DemoDatabase {
  const owners = ['Priya Nair', 'Rohan Mehta', 'Ananya Verma', 'Dev Kapoor'];
  const sources = ['Inbound Web', 'Referral', 'IndiTrade Expo', 'Partner', 'Cold Outreach', 'LinkedIn'];
  const leadStages: LeadStage[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'];
  const priorities: Priority[] = ['High', 'Medium', 'Low'];
  const cities = ['Hyderabad', 'Bengaluru', 'Pune', 'Chennai', 'Mumbai', 'Ahmedabad', 'Kochi', 'Jaipur', 'Kolkata', 'Indore'];

  const companyBases = [
    'Deccan Electricals', 'Kaveri Industrial Supply', 'Vindhya Infra Corp', 'Narmada Traders',
    'Coromandel Logistics', 'Sahyadri Engineering', 'Godavari Buildtech', 'Malabar Hardware',
    'Konkan Cables Pvt Ltd', 'Aravalli Distributors', 'Satpura Safety Systems', 'Chola Packaging',
    'Nilgiri Automation', 'Bharath Switchgears', 'Tungabhadra Metals', 'Cauvery Fasteners',
    'Western Ghats Power', 'Eastern Grid Solutions', 'Central Agro Equip', 'Southern Pipe Co',
    'Metro Civil Supplies', 'Apex Warehouse Tech', 'Pioneer Steel Works', 'Zenith Energy Links',
    'Orion Industrial Mart', 'Crestline Components', 'Horizon Electrical Hub', 'Nova Safety Corp',
    'Summit Cable Mart', 'Vertex Trade Links', 'Trident Logistics Co', 'Vanguard Hardware',
  ];

  const contactNames = [
    'Suresh Reddy', 'Kavita Menon', 'Manish Agarwal', 'Deepak Iyer', 'Pooja Kulkarni', 'Rahul Joshi',
    'Nitin Sharma', 'Divya Nair', 'Arjun Rao', 'Meenakshi Pillai', 'Siddharth Jain', 'Bhavna Patel',
    'Harish Gowda', 'Tanvi Deshmukh', 'Varun Bansal', 'Shruti Tiwari', 'Gaurav Gupta', 'Swati Mishra',
    'Pranav Kulkarni', 'Ritu Malhotra', 'Kiran Kumar', 'Aditi Shah', 'Vivek Choudhary', 'Nandini Bose',
    'Ramesh Krishnan', 'Sonal Verma', 'Ashwin Bhat', 'Payal Saxena', 'Tarun Singh', 'Isha Arora',
    'Nikhil Kapoor', 'Anjali Das',
  ];

  const leads = companyBases.map((company, i) => ({
    id: `LD-${1001 + i}`,
    company,
    contact: contactNames[i],
    email: `${contactNames[i].toLowerCase().replace(/\s+/g, '.')}@${company.toLowerCase().replace(/[^a-z]/g, '')}.demo`,
    phone: `+91 984${String(1020300 + i * 713).slice(0, 7)}`,
    city: cities[i % cities.length],
    source: sources[i % sources.length],
    owner: owners[i % owners.length],
    status: leadStages[i < 6 ? 0 : i < 12 ? 1 : i < 18 ? 2 : i < 24 ? 3 : i < 29 ? 4 : 5],
    priority: priorities[i % 3],
    value: ((i % 7) + 2) * 85000 + i * 12000,
    lastActivity: `2026-12-${String(Math.max(1, 19 - (i % 14))).padStart(2, '0')}`,
    nextFollowUp: `2026-12-${String(Math.min(28, 18 + (i % 10))).padStart(2, '0')}`,
    notes: i % 3 === 0 ? 'Requested revised bulk pricing sheet for Q4 stock-up.' : 'Initial discovery completed. Pending GST credit terms confirmation.',
  }));

  const customers = companyBases.slice(0, 22).map((name, i) => ({
    id: `CUST-${101 + i}`,
    name,
    classification: (i < 6 ? 'Enterprise' : i < 14 ? 'Mid-Market' : 'Retail') as 'Enterprise' | 'Mid-Market' | 'Retail',
    city: cities[i % cities.length],
    gstin: `36AAAC${String.fromCharCode(65 + (i % 26))}${1200 + i * 37}F1Z${i % 9}`,
    contact: contactNames[i],
    creditLimit: i < 6 ? 1500000 : i < 14 ? 650000 : 250000,
    outstanding: i === 0 ? 482000 : i === 1 ? 318500 : i % 5 === 0 ? 145000 : i % 3 === 0 ? 64000 : 0,
    totalPurchases: ((i % 6) + 3) * 320000 + i * 45000,
    lastPurchase: `2026-12-${String(Math.max(2, 18 - (i % 15))).padStart(2, '0')}`,
    status: (i === 19 ? 'On Hold' : 'Active') as 'Active' | 'On Hold',
    overdueDays: i === 0 ? 34 : i === 1 ? 19 : i === 5 ? 8 : 0,
  }));

  const productSpecs: [string, string, string, 'WH-HYD-01' | 'WH-BLR-01', number, number, number, number][] = [
    ['SKU-1001', 'Armoured Copper Cable 4C x 16mm', 'Cables & Wiring', 'WH-HYD-01', 420, 90, 150, 680],
    ['SKU-1002', 'MCB 3-Pole 63A Curve C', 'Electrical', 'WH-HYD-01', 180, 40, 100, 1120],
    ['SKU-1003', 'Industrial LED Floodlight 150W', 'Electrical', 'WH-HYD-01', 28, 12, 60, 2450],
    ['SKU-1004', 'Heavy Duty Pallet Stretch Film', 'Packaging', 'WH-BLR-01', 310, 45, 120, 540],
    ['SKU-1005', 'SS304 Hex Bolt M12 x 50 (Box)', 'Industrial Hardware', 'WH-HYD-01', 95, 25, 80, 890],
    ['SKU-1006', 'Safety Helmet IS 2925 Yellow', 'Safety Gear', 'WH-BLR-01', 22, 10, 100, 260],
    ['SKU-1007', 'Distribution Board 12-Way TPN', 'Electrical', 'WH-HYD-01', 64, 18, 30, 3850],
    ['SKU-1008', 'FRLS Flexible Wire 2.5 sqmm (90m)', 'Cables & Wiring', 'WH-BLR-01', 290, 60, 100, 1940],
    ['SKU-1009', 'Steel Strapping Coil 19mm', 'Packaging', 'WH-HYD-01', 16, 8, 40, 1680],
    ['SKU-1010', 'Nitrile Coated Work Gloves (Pack 12)', 'Safety Gear', 'WH-BLR-01', 145, 20, 60, 720],
    ['SKU-1011', 'RCCB 4-Pole 40A 30mA', 'Electrical', 'WH-HYD-01', 19, 9, 45, 2280],
    ['SKU-1012', 'Galvanised Cable Tray 300mm (3m)', 'Cables & Wiring', 'WH-HYD-01', 110, 30, 40, 1450],
    ['SKU-1013', 'Angle Grinder 125mm 900W', 'Industrial Hardware', 'WH-BLR-01', 42, 6, 20, 3150],
    ['SKU-1014', 'Corrugated Master Carton 5-Ply', 'Packaging', 'WH-HYD-01', 820, 200, 300, 88],
    ['SKU-1015', 'Full Body Safety Harness Dual Hook', 'Safety Gear', 'WH-HYD-01', 14, 6, 35, 1890],
    ['SKU-1016', 'Industrial Exhaust Fan 450mm', 'Electrical', 'WH-BLR-01', 38, 8, 25, 2750],
    ['SKU-1017', 'XLPE Underground Cable 3.5C x 35mm', 'Cables & Wiring', 'WH-HYD-01', 155, 45, 60, 1290],
    ['SKU-1018', 'Hydraulic Pallet Jack 2.5 Ton', 'Industrial Hardware', 'WH-BLR-01', 12, 2, 6, 18400],
    ['SKU-1019', 'Reflective Safety Vest Green', 'Safety Gear', 'WH-HYD-01', 340, 50, 120, 145],
    ['SKU-1020', 'BOPP Packing Tape 48mm Brown (Box)', 'Packaging', 'WH-BLR-01', 210, 40, 80, 960],
    ['SKU-1021', 'ACB Air Circuit Breaker 800A', 'Electrical', 'WH-HYD-01', 7, 2, 4, 46500],
    ['SKU-1022', 'Anchor Fastener M10 x 100 (Box)', 'Industrial Hardware', 'WH-HYD-01', 135, 25, 50, 610],
    ['SKU-1023', 'Cable Gland Brass PG29 (Pack 10)', 'Cables & Wiring', 'WH-BLR-01', 180, 20, 60, 490],
    ['SKU-1024', 'First Aid Industrial Wall Kit 50-P', 'Safety Gear', 'WH-HYD-01', 46, 5, 20, 1320],
  ];

  const products = productSpecs.map((p) => ({
    sku: p[0],
    name: p[1],
    category: p[2],
    warehouse: p[3],
    onHand: p[4],
    reserved: p[5],
    available: p[4] - p[5],
    reorderPoint: p[6],
    unitCost: p[7],
    sellPrice: Math.round(p[7] * 1.28),
  }));

  const empRaw: [string, string, string, string, string, string, 'Active' | 'On Leave' | 'Inactive', number][] = [
    ['EMP-001', 'Aarav Sharma', 'Leadership', 'Managing Director', 'Board', 'Hyderabad', 'Active', 180000],
    ['EMP-002', 'Priya Nair', 'Sales', 'Head of Sales', 'Aarav Sharma', 'Hyderabad', 'Active', 110000],
    ['EMP-003', 'Vikram Rao', 'Procurement', 'Procurement Manager', 'Aarav Sharma', 'Hyderabad', 'Active', 92000],
    ['EMP-004', 'Karthik Reddy', 'Warehouse', 'Warehouse Supervisor', 'Vikram Rao', 'Hyderabad', 'Active', 56000],
    ['EMP-005', 'Sneha Joshi', 'Finance', 'Senior Accountant', 'Rajesh Kulkarni', 'Pune', 'Active', 72000],
    ['EMP-006', 'Rajesh Kulkarni', 'Finance', 'Finance Controller', 'Aarav Sharma', 'Pune', 'Active', 128000],
    ['EMP-007', 'Neha Deshmukh', 'HR', 'HR Manager', 'Aarav Sharma', 'Hyderabad', 'Active', 88000],
    ['EMP-008', 'Meera Iyer', 'Compliance', 'Internal Auditor', 'Aarav Sharma', 'Bengaluru', 'Active', 95000],
    ['EMP-009', 'Rohan Mehta', 'Sales', 'Account Executive', 'Priya Nair', 'Mumbai', 'Active', 68000],
    ['EMP-010', 'Ananya Verma', 'Sales', 'Account Executive', 'Priya Nair', 'Bengaluru', 'Active', 65000],
    ['EMP-011', 'Dev Kapoor', 'Sales', 'Inside Sales Lead', 'Priya Nair', 'Hyderabad', 'Active', 58000],
    ['EMP-012', 'Sandeep Gowda', 'Warehouse', 'Storekeeper', 'Karthik Reddy', 'Bengaluru', 'Active', 34000],
    ['EMP-013', 'Manoj Tiwari', 'Warehouse', 'Dispatch Coordinator', 'Karthik Reddy', 'Hyderabad', 'Active', 36000],
    ['EMP-014', 'Divya Menon', 'Procurement', 'Purchase Executive', 'Vikram Rao', 'Hyderabad', 'Active', 48000],
    ['EMP-015', 'Arvind Kumar', 'Operations', 'Fleet Coordinator', 'Karthik Reddy', 'Bengaluru', 'On Leave', 42000],
    ['EMP-016', 'Shreya Patil', 'Finance', 'Accounts Payable Executive', 'Rajesh Kulkarni', 'Pune', 'Active', 46000],
    ['EMP-017', 'Nikhil Jain', 'Operations', 'Operations Analyst', 'Vikram Rao', 'Hyderabad', 'Active', 59000],
    ['EMP-018', 'Pooja Bhat', 'HR', 'Talent Acquisition Lead', 'Neha Deshmukh', 'Bengaluru', 'Active', 54000],
    ['EMP-019', 'Tarun Malhotra', 'Sales', 'Regional Sales Rep', 'Priya Nair', 'Chennai', 'Active', 52000],
    ['EMP-020', 'Kiran Shetty', 'Warehouse', 'Inventory Clerk', 'Karthik Reddy', 'Bengaluru', 'Active', 32000],
    ['EMP-021', 'Ritu Saxena', 'Finance', 'Billing Specialist', 'Rajesh Kulkarni', 'Hyderabad', 'Active', 44000],
    ['EMP-022', 'Aditya Rao', 'Operations', 'Quality Inspector', 'Karthik Reddy', 'Hyderabad', 'On Leave', 41000],
    ['EMP-023', 'Farah Khan', 'Sales', 'CRM Coordinator', 'Priya Nair', 'Hyderabad', 'Active', 43000],
    ['EMP-024', 'Santosh Das', 'Warehouse', 'Packing Lead', 'Karthik Reddy', 'Hyderabad', 'Inactive', 29000],
  ];

  const attendanceSeq: ('Present' | 'Late' | 'Missing')[] = ['Present', 'Present', 'Present', 'Present', 'Late', 'Present', 'Present', 'Missing', 'Present'];

  const employees = empRaw.map((e, i) => ({
    id: e[0],
    name: e[1],
    department: e[2],
    designation: e[3],
    manager: e[4],
    location: e[5],
    status: e[6],
    monthlyCtc: e[7],
    email: `${e[1].toLowerCase().replace(/\s+/g, '.')}@astertrading.demo`,
    joiningDate: `202${(i % 4) + 2}-${String((i % 9) + 1).padStart(2, '0')}-15`,
    leaveBalance: 8 + (i % 9),
    todayStatus: (e[6] === 'On Leave' ? 'Leave' : e[6] === 'Inactive' ? 'Inactive' : attendanceSeq[i % attendanceSeq.length]) as 'Present' | 'Late' | 'Missing' | 'Leave' | 'Inactive',
  }));

  return {
    leads,
    customers,
    products,
    vendors: [
      { id: 'VND-01', name: 'Finolex Industrial Supplies', category: 'Cables & Wiring', city: 'Pune', rating: 4.8, terms: 'Net 30', openPOs: 2, payable: 342000 },
      { id: 'VND-02', name: 'Schneider Regional Dist.', category: 'Electrical', city: 'Bengaluru', rating: 4.7, terms: 'Net 45', openPOs: 1, payable: 518000 },
      { id: 'VND-03', name: 'Bharat Safety Equipments', category: 'Safety Gear', city: 'Mumbai', rating: 4.4, terms: 'Net 30', openPOs: 1, payable: 96000 },
      { id: 'VND-04', name: 'Deccan PolyPack Industries', category: 'Packaging', city: 'Hyderabad', rating: 4.6, terms: 'Net 15', openPOs: 1, payable: 124500 },
      { id: 'VND-05', name: 'Kalyani Fasteners & Bolts', category: 'Industrial Hardware', city: 'Chennai', rating: 4.3, terms: 'Net 30', openPOs: 0, payable: 0 },
      { id: 'VND-06', name: 'Haveli Lighting Systems', category: 'Electrical', city: 'Noida', rating: 4.5, terms: 'Net 30', openPOs: 1, payable: 185000 },
      { id: 'VND-07', name: 'Southern Steel Strapping', category: 'Packaging', city: 'Coimbatore', rating: 4.2, terms: 'Net 30', openPOs: 0, payable: 58000 },
      { id: 'VND-08', name: 'Apex Hydraulic Tools', category: 'Industrial Hardware', city: 'Ahmedabad', rating: 4.6, terms: 'Net 45', openPOs: 0, payable: 0 },
    ],
    quotations: [
      { id: 'QT-00001', customer: 'Deccan Electricals', date: '2026-12-10', validUntil: '2026-12-28', items: 3, subtotal: 420000, tax: 75600, total: 495600, status: 'APPROVED', owner: 'Priya Nair', warehouse: 'WH-HYD-01' },
      { id: 'QT-00002', customer: 'Vindhya Infra Corp', date: '2026-12-12', validUntil: '2026-12-30', items: 2, subtotal: 285000, tax: 51300, total: 336300, status: 'SUBMITTED', owner: 'Rohan Mehta', warehouse: 'WH-HYD-01' },
      { id: 'QT-00003', customer: 'Sahyadri Engineering', date: '2026-12-14', validUntil: '2027-01-05', items: 2, subtotal: 148000, tax: 26640, total: 174640, status: 'DRAFT', owner: 'Ananya Verma', warehouse: 'WH-BLR-01' },
      { id: 'QT-00004', customer: 'Godavari Buildtech', date: '2026-12-08', validUntil: '2026-12-22', items: 3, subtotal: 362000, tax: 65160, total: 427160, status: 'CONVERTED', owner: 'Priya Nair', warehouse: 'WH-HYD-01' },
      { id: 'QT-00005', customer: 'Nilgiri Automation', date: '2026-12-15', validUntil: '2026-12-31', items: 1, subtotal: 96000, tax: 17280, total: 113280, status: 'SUBMITTED', owner: 'Dev Kapoor', warehouse: 'WH-BLR-01' },
    ],
    salesOrders: [
      { id: 'SO-00001', quoteRef: 'QT-00004', customer: 'Godavari Buildtech', date: '2026-12-09', warehouse: 'WH-HYD-01', total: 427160, stockStatus: 'RESERVED', fulfilment: 'DISPATCHED', invoiceRef: 'INV-00003', status: 'INVOICED' },
      { id: 'SO-00002', quoteRef: '—', customer: 'Coromandel Logistics', date: '2026-12-11', warehouse: 'WH-BLR-01', total: 218400, stockStatus: 'RESERVED', fulfilment: 'PACKING', invoiceRef: '—', status: 'APPROVED' },
      { id: 'SO-00003', quoteRef: '—', customer: 'Bharath Switchgears', date: '2026-12-13', warehouse: 'WH-HYD-01', total: 584000, stockStatus: 'PARTIAL', fulfilment: 'PENDING', invoiceRef: '—', status: 'APPROVED' },
      { id: 'SO-00004', quoteRef: '—', customer: 'Aravalli Distributors', date: '2026-12-15', warehouse: 'WH-BLR-01', total: 162800, stockStatus: 'RESERVED', fulfilment: 'DELIVERED', invoiceRef: 'INV-00004', status: 'INVOICED' },
      { id: 'SO-00005', quoteRef: '—', customer: 'Konkan Cables Pvt Ltd', date: '2026-12-17', warehouse: 'WH-HYD-01', total: 312000, stockStatus: 'AVAILABLE', fulfilment: 'PENDING', invoiceRef: '—', status: 'DRAFT' },
    ],
    invoices: [
      { id: 'INV-00001', customer: 'Deccan Electricals', orderRef: 'SO-00091', date: '2026-10-30', dueDate: '2026-11-16', total: 482000, paid: 0, balance: 482000, status: 'OVERDUE' },
      { id: 'INV-00002', customer: 'Kaveri Industrial Supply', orderRef: 'SO-00094', date: '2026-11-12', dueDate: '2026-12-01', total: 318500, paid: 0, balance: 318500, status: 'OVERDUE' },
      { id: 'INV-00003', customer: 'Godavari Buildtech', orderRef: 'SO-00001', date: '2026-12-10', dueDate: '2027-01-09', total: 427160, paid: 200000, balance: 227160, status: 'PARTIAL' },
      { id: 'INV-00004', customer: 'Aravalli Distributors', orderRef: 'SO-00004', date: '2026-12-16', dueDate: '2027-01-15', total: 162800, paid: 162800, balance: 0, status: 'PAID' },
      { id: 'INV-00005', customer: 'Sahyadri Engineering', orderRef: 'SO-00088', date: '2026-11-28', dueDate: '2026-12-28', total: 145000, paid: 0, balance: 145000, status: 'POSTED' },
      { id: 'INV-00006', customer: 'Chola Packaging', orderRef: 'SO-00082', date: '2026-12-02', dueDate: '2027-01-01', total: 64000, paid: 0, balance: 64000, status: 'POSTED' },
    ],
    purchaseRequests: [
      { id: 'PR-00001', requester: 'Vikram Rao', department: 'Procurement', date: '2026-12-15', sku: 'SKU-1003', item: 'Industrial LED Floodlight 150W', qty: 80, estTotal: 196000, reason: 'Below reorder point (16 avail vs 60 ROP)', status: 'SUBMITTED' },
      { id: 'PR-00002', requester: 'Karthik Reddy', department: 'Warehouse', date: '2026-12-16', sku: 'SKU-1006', item: 'Safety Helmet IS 2925 Yellow', qty: 150, estTotal: 39000, reason: 'Safety stock replenishment for BLR branch', status: 'SUBMITTED' },
      { id: 'PR-00003', requester: 'Vikram Rao', department: 'Procurement', date: '2026-12-11', sku: 'SKU-1009', item: 'Steel Strapping Coil 19mm', qty: 60, estTotal: 100800, reason: 'Dispatch packing demand spike', status: 'APPROVED' },
      { id: 'PR-00004', requester: 'Karthik Reddy', department: 'Warehouse', date: '2026-12-14', sku: 'SKU-1015', item: 'Full Body Safety Harness Dual Hook', qty: 50, estTotal: 94500, reason: 'Upcoming infrastructure order fulfilment', status: 'DRAFT' },
    ],
    purchaseOrders: [
      { id: 'PO-00001', vendor: 'Finolex Industrial Supplies', date: '2026-12-08', expected: '2026-12-22', total: 342000, grnStatus: 'RECEIVED', status: 'OPEN' },
      { id: 'PO-00002', vendor: 'Schneider Regional Dist.', date: '2026-12-10', expected: '2026-12-26', total: 518000, grnStatus: 'PARTIAL', status: 'OPEN' },
      { id: 'PO-00003', vendor: 'Haveli Lighting Systems', date: '2026-12-12', expected: '2026-12-24', total: 185000, grnStatus: 'PENDING', status: 'APPROVED' },
      { id: 'PO-00004', vendor: 'Deccan PolyPack Industries', date: '2026-12-14', expected: '2026-12-21', total: 124500, grnStatus: 'PENDING', status: 'APPROVED' },
    ],
    goodsReceipts: [
      { id: 'GRN-00001', poRef: 'PO-00001', vendor: 'Finolex Industrial Supplies', warehouse: 'WH-HYD-01', date: '2026-12-13', qtyReceived: 500, matchStatus: 'MATCHED', status: 'POSTED' },
      { id: 'GRN-00002', poRef: 'PO-00002', vendor: 'Schneider Regional Dist.', warehouse: 'WH-HYD-01', date: '2026-12-16', qtyReceived: 110, matchStatus: 'QTY_VARIANCE', status: 'NEEDS_REVIEW' },
    ],
    supplierBills: [
      { id: 'BILL-00001', vendor: 'Schneider Regional Dist.', poRef: 'PO-00002', grnRef: 'GRN-00002', billedAmount: 548500, poAmount: 518000, variance: 30500, flag: 'THREE_WAY_TOTAL_VARIANCE', status: 'MISMATCH_EXCEPTION' },
      { id: 'BILL-00002', vendor: 'Finolex Industrial Supplies', poRef: 'PO-00001', grnRef: 'GRN-00001', billedAmount: 342000, poAmount: 342000, variance: 0, flag: 'MATCHED', status: 'APPROVED' },
    ],
    stockMovements: [
      { id: 'SM-9012', date: '2026-12-18', sku: 'SKU-1001', type: 'SALE_DISPATCH', warehouse: 'WH-HYD-01', qty: -45, ref: 'SO-00001', unitCost: 680 },
      { id: 'SM-9011', date: '2026-12-16', sku: 'SKU-1002', type: 'PURCHASE_RECEIPT', warehouse: 'WH-HYD-01', qty: 110, ref: 'GRN-00002', unitCost: 1120 },
      { id: 'SM-9010', date: '2026-12-15', sku: 'SKU-1004', type: 'TRANSFER_OUT', warehouse: 'WH-HYD-01', qty: -60, ref: 'TRF-0014', unitCost: 540 },
      { id: 'SM-9009', date: '2026-12-15', sku: 'SKU-1004', type: 'TRANSFER_IN', warehouse: 'WH-BLR-01', qty: 60, ref: 'TRF-0014', unitCost: 540 },
      { id: 'SM-9008', date: '2026-12-13', sku: 'SKU-1017', type: 'PURCHASE_RECEIPT', warehouse: 'WH-HYD-01', qty: 120, ref: 'GRN-00001', unitCost: 1290 },
      { id: 'SM-9007', date: '2026-12-11', sku: 'SKU-1003', type: 'SALE_DISPATCH', warehouse: 'WH-HYD-01', qty: -24, ref: 'SO-00097', unitCost: 2450 },
    ],
    journals: [
      {
        id: 'JE-00001', date: '2026-12-10', ref: 'INV-00003', memo: 'Sales invoice posting — Godavari Buildtech', debit: 427160, credit: 427160, status: 'POSTED',
        lines: [
          { acct: '1100 Accounts Receivable', dr: 427160, cr: 0 },
          { acct: '4000 Sales Revenue', dr: 0, cr: 362000 },
          { acct: '2150 Output GST (18%)', dr: 0, cr: 65160 },
        ],
      },
      {
        id: 'JE-00002', date: '2026-12-13', ref: 'GRN-00001', memo: 'Goods receipt inventory accrual — Finolex', debit: 342000, credit: 342000, status: 'POSTED',
        lines: [
          { acct: '1300 Inventory Asset', dr: 342000, cr: 0 },
          { acct: '2050 GRN Clearing Liability', dr: 0, cr: 342000 },
        ],
      },
      {
        id: 'JE-00003', date: '2026-12-18', ref: 'PAY-DEC-26', memo: 'Draft monthly payroll accrual (pending review)', debit: 1482000, credit: 1482000, status: 'DRAFT',
        lines: [
          { acct: '5100 Salaries & Wages Expense', dr: 1368000, cr: 0 },
          { acct: '5120 Employer PF Contribution', dr: 114000, cr: 0 },
          { acct: '2200 Payroll Payable', dr: 0, cr: 1294000 },
          { acct: '2210 Statutory Deductions Payable', dr: 0, cr: 188000 },
        ],
      },
      {
        id: 'JE-00004', date: '2026-12-17', ref: 'EXP-0041', memo: 'Warehouse freight & logistics expense', debit: 46500, credit: 46500, status: 'PENDING_APPROVAL',
        lines: [
          { acct: '5300 Inbound Freight', dr: 46500, cr: 0 },
          { acct: '1010 HDFC Current A/c', dr: 0, cr: 46500 },
        ],
      },
    ],
    expenses: [
      { id: 'EXP-0041', category: 'Logistics & Freight', vendor: 'BlueDart Surface', date: '2026-12-17', amount: 46500, status: 'PENDING_APPROVAL' },
      { id: 'EXP-0040', category: 'Warehouse Utilities', vendor: 'TSSPDCL Power', date: '2026-12-12', amount: 28400, status: 'APPROVED' },
      { id: 'EXP-0039', category: 'Software & Cloud', vendor: 'Google Workspace', date: '2026-12-05', amount: 18200, status: 'POSTED' },
      { id: 'EXP-0038', category: 'Travel & Client Visits', vendor: 'Corporate Card', date: '2026-12-03', amount: 14950, status: 'POSTED' },
    ],
    employees,
    leaveRequests: [
      { id: 'LV-101', employeeId: 'EMP-015', employee: 'Arvind Kumar', department: 'Operations', type: 'Casual Leave', from: '2026-12-19', to: '2026-12-21', days: 3, reason: 'Family function in Mysuru', status: 'PENDING' },
      { id: 'LV-102', employeeId: 'EMP-022', employee: 'Aditya Rao', department: 'Operations', type: 'Sick Leave', from: '2026-12-20', to: '2026-12-20', days: 1, reason: 'Medical consultation', status: 'PENDING' },
      { id: 'LV-103', employeeId: 'EMP-010', employee: 'Ananya Verma', department: 'Sales', type: 'Earned Leave', from: '2026-12-26', to: '2026-12-30', days: 5, reason: 'Year-end travel', status: 'APPROVED' },
      { id: 'LV-104', employeeId: 'EMP-013', employee: 'Manoj Tiwari', department: 'Warehouse', type: 'Casual Leave', from: '2026-12-11', to: '2026-12-12', days: 2, reason: 'Personal work', status: 'REJECTED' },
    ],
    jobs: [
      { id: 'JOB-01', title: 'Senior Sales Executive (B2B)', dept: 'Sales', location: 'Hyderabad', applicants: 18, stage: 'Interviewing', openDays: 14 },
      { id: 'JOB-02', title: 'Warehouse Shift Lead', dept: 'Warehouse', location: 'Bengaluru', applicants: 11, stage: 'Screening', openDays: 9 },
      { id: 'JOB-03', title: 'AR & GST Accountant', dept: 'Finance', location: 'Pune', applicants: 14, stage: 'Offer', openDays: 22 },
      { id: 'JOB-04', title: 'Procurement Analyst', dept: 'Procurement', location: 'Hyderabad', applicants: 7, stage: 'Sourcing', openDays: 5 },
    ],
    candidates: [
      { name: 'Siddharth Nair', role: 'Senior Sales Executive (B2B)', source: 'LinkedIn', stage: 'Interview', rating: '4.5/5' },
      { name: 'Kavya Reddy', role: 'AR & GST Accountant', source: 'Referral', stage: 'Offer', rating: '4.8/5' },
      { name: 'Prakash Yadav', role: 'Warehouse Shift Lead', source: 'Naukri', stage: 'Screening', rating: '3.9/5' },
      { name: 'Nisha Thomas', role: 'Procurement Analyst', source: 'LinkedIn', stage: 'Application', rating: '4.1/5' },
      { name: 'Rohini Kulkarni', role: 'Senior Sales Executive (B2B)', source: 'Referral', stage: 'Selected', rating: '4.6/5' },
    ],
    payrollExceptions: [
      { row: 14, empId: 'EMP-099', name: 'Unknown Record', issue: 'Employee ID not found in master', severity: 'HIGH', amount: 42000 },
      { row: 24, empId: 'EMP-024', name: 'Santosh Das', issue: 'Inactive employee included in Dec payroll', severity: 'HIGH', amount: 29000 },
      { row: 9, empId: 'EMP-009', name: 'Rohan Mehta', issue: 'Duplicate payroll entry detected', severity: 'HIGH', amount: 68000 },
      { row: 11, empId: 'EMP-011', name: 'Dev Kapoor', issue: '+38% MoM salary variance vs Nov baseline', severity: 'MEDIUM', amount: 80040 },
      { row: 16, empId: 'EMP-016', name: 'Shreya Patil', issue: 'Negative deduction value (-1,200)', severity: 'MEDIUM', amount: -1200 },
    ],
    approvals: [
      { id: 'APR-501', type: 'Purchase Request', ref: 'PR-00001', requester: 'Vikram Rao', amount: 196000, date: '2026-12-15', reason: 'Restock SKU-1003 LED Floodlight (below ROP)', status: 'PENDING', sourceModule: 'Procurement' },
      { id: 'APR-502', type: 'AI Replenishment Draft', ref: 'AI-PROP-12', requester: 'Inventory Agent (Simulated)', amount: 114000, date: '2026-12-18', reason: '5 SKUs below reorder threshold across HYD/BLR', status: 'PENDING', sourceModule: 'AI Workspace' },
      { id: 'APR-503', type: 'Expense Voucher', ref: 'EXP-0041', requester: 'Sneha Joshi', amount: 46500, date: '2026-12-17', reason: 'BlueDart surface freight charge', status: 'PENDING', sourceModule: 'Finance' },
      { id: 'APR-504', type: 'Leave Request', ref: 'LV-101', requester: 'Arvind Kumar', amount: 0, date: '2026-12-19', reason: '3-day casual leave (Dec 19–21)', status: 'PENDING', sourceModule: 'People' },
      { id: 'APR-505', type: '3-Way Match Override', ref: 'BILL-00001', requester: 'Vikram Rao', amount: 30500, date: '2026-12-17', reason: 'Supplier bill exceeds PO-00002 by ₹30,500', status: 'PENDING', sourceModule: 'Procurement' },
    ],
    agents: [
      { id: 'ORCHESTRATOR', name: 'Business Orchestrator', autonomy: 'L2', status: 'Simulated', runs: 142, pending: 1, modules: ['Sales', 'Procurement', 'Inventory', 'Finance'], desc: 'Routes cross-module queries and prepares policy-checked drafts requiring human sign-off.' },
      { id: 'SALES_AGENT', name: 'AI Sales Agent', autonomy: 'L1', status: 'Simulated', runs: 96, pending: 0, modules: ['CRM', 'Quotations', 'Customers'], desc: 'Qualifies inbound leads, flags overdue follow-ups, and assists with quotation pricing.' },
      { id: 'HR_ASSISTANT', name: 'AI HR Assistant', autonomy: 'L1', status: 'Simulated', runs: 74, pending: 1, modules: ['Employees', 'Attendance', 'Leave', 'Payroll'], desc: 'Audits missing attendance, tracks leave bottlenecks, and flags payroll register exceptions.' },
      { id: 'INVENTORY_AGENT', name: 'Inventory Monitor', autonomy: 'L2', status: 'Simulated', runs: 210, pending: 1, modules: ['Inventory', 'Procurement'], desc: 'Scans available vs reorder quantities and drafts purchase requisitions.' },
      { id: 'COLLECTIONS_AGENT', name: 'AR Collections Agent', autonomy: 'L2', status: 'Simulated', runs: 63, pending: 1, modules: ['Invoices', 'Finance'], desc: 'Monitors overdue receivables ageing and prepares gentle reminder drafts.' },
      { id: 'DOCUMENT_AGENT', name: 'Document Extractor', autonomy: 'L1', status: 'Simulated', runs: 48, pending: 0, modules: ['Documents', 'Procurement'], desc: 'Parses uploaded supplier bills and cross-checks quantities against PO & GRN.' },
    ],
    documents: [
      { id: 'DOC-201', name: 'Schneider_Invoice_BILL-00001.pdf', category: 'Supplier Invoice', uploaded: '2026-12-17', extraction: 'NEEDS_REVIEW', confidence: '94%', flag: 'Total variance ₹30,500' },
      { id: 'DOC-202', name: 'Finolex_GRN_Signed_00001.pdf', category: 'Goods Receipt', uploaded: '2026-12-13', extraction: 'VERIFIED', confidence: '98%', flag: 'Matched' },
      { id: 'DOC-203', name: 'Dec_2026_Payroll_Register.csv', category: 'Payroll', uploaded: '2026-12-18', extraction: 'EXCEPTIONS_FOUND', confidence: '100%', flag: '5 validation flags' },
      { id: 'DOC-204', name: 'Godavari_Signed_PO_QT00004.pdf', category: 'Customer PO', uploaded: '2026-12-09', extraction: 'VERIFIED', confidence: '97%', flag: 'Matched' },
    ],
    workflows: [
      { id: 'WF01', name: 'Transactional Event Bus', trigger: 'domain_events INSERT', steps: 4, status: 'Simulated', lastRun: '2026-12-20 09:12 IST' },
      { id: 'WF02', name: 'AI Business Orchestrator', trigger: 'POST /gnanova-agent', steps: 6, status: 'Simulated', lastRun: '2026-12-20 09:45 IST' },
      { id: 'WF03', name: 'Document AI Extractor', trigger: 'Storage upload', steps: 5, status: 'Simulated', lastRun: '2026-12-17 16:30 IST' },
      { id: 'WF04', name: 'Scheduled Ops Monitor', trigger: 'Hourly / Daily cron', steps: 3, status: 'Simulated', lastRun: '2026-12-20 10:00 IST' },
      { id: 'WF05', name: 'Approved Agent Executor', trigger: 'Human approval event', steps: 3, status: 'Simulated', lastRun: '2026-12-19 14:20 IST' },
    ],
    notifications: [
      { id: 'N-1', title: '6 SKUs at or below reorder threshold', detail: 'SKU-1006, SKU-1009, SKU-1011, SKU-1015, SKU-1003, and SKU-1005 need replenishment review.', time: '12m ago', read: false, target: '/inventory/products' },
      { id: 'N-2', title: '3-Way Match Exception on BILL-00001', detail: 'Schneider Regional Dist. invoice exceeds PO-00002 by ₹30,500.', time: '1h ago', read: false, target: '/procurement' },
      { id: 'N-3', title: '5 Payroll Register exceptions flagged', detail: 'December draft payroll import requires HR review before journal draft.', time: '2h ago', read: false, target: '/people/payroll' },
      { id: 'N-4', title: 'QT-00001 approved for conversion', detail: 'Deccan Electricals quotation (₹4,95,600) is ready to convert to Sales Order.', time: 'Yesterday', read: true, target: '/sales/quotations' },
    ],
    auditLogs: [
      { time: '2026-12-20 09:45', actor: 'Aarav Sharma', role: 'OWNER_ADMIN', action: 'VIEW_COMMAND_CENTRE', resource: 'Aster Trading Demo', note: 'Loaded local demo adapter' },
      { time: '2026-12-18 17:10', actor: 'Neha Deshmukh', role: 'HR_MANAGER', action: 'PAYROLL_VALIDATION_RUN', resource: 'PAY-DEC-26', note: 'Detected 5 exceptions in simulated register' },
      { time: '2026-12-17 16:32', actor: 'Vikram Rao', role: 'PROCUREMENT', action: 'FLAG_3WAY_MISMATCH', resource: 'BILL-00001', note: '₹30,500 variance vs PO-00002' },
      { time: '2026-12-15 11:20', actor: 'Priya Nair', role: 'SALES', action: 'QUOTATION_APPROVED', resource: 'QT-00001', note: 'Ready for conversion to SO' },
      { time: '2026-12-13 14:05', actor: 'Karthik Reddy', role: 'WAREHOUSE', action: 'POST_GRN', resource: 'GRN-00001', note: 'Appended 500 units to stock ledger' },
    ],
  };
}
