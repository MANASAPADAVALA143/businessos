import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, ShieldAlert, XCircle } from 'lucide-react';
import { GuardedButton, PageHeader, StatusBadge } from '@/components/common';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Modal, Select, Sheet } from '@/components/ui';
import { formatDateIN, formatDateTimeIN, formatINR } from '@/lib/utils';
import { useApp } from '@/services/store';

export const PeoplePage: React.FC<{ section: string }> = ({ section }) => {
  const { db, approveLeave } = useApp();

  if (section === 'employees') {
    return (
      <div className="space-y-4">
        <PageHeader title="Employee Directory" description="Active staff across HQ-HYD and BR-BLR" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Designation</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3 text-right">Leave Bal</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.employees.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-3 font-mono">{e.emp_code}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{e.full_name}<div className="text-[11px] text-muted">{e.email}</div></td>
                    <td className="px-4 py-3">{e.designation}</td>
                    <td className="px-4 py-3">{e.department}</td>
                    <td className="px-4 py-3 font-mono">{e.branch_name}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{e.leave_balance_days}d</td>
                    <td className="px-4 py-3"><StatusBadge status={e.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'attendance') {
    return (
      <div className="space-y-4">
        <PageHeader title="Attendance Log" description="Daily biometric & WFH attendance records" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Emp Code</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Check In</th>
                  <th className="px-4 py-3">Check Out</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.attendance_records.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono">{a.emp_code}</td>
                    <td className="px-4 py-3 font-semibold">{a.employee_name}</td>
                    <td className="px-4 py-3">{formatDateIN(a.date)}</td>
                    <td className="px-4 py-3 font-mono">{a.check_in}</td>
                    <td className="px-4 py-3 font-mono">{a.check_out}</td>
                    <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'leave') {
    return (
      <div className="space-y-4">
        <PageHeader title="Leave Requests" description="Employee leave applications and manager approvals" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3 text-right">Days</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.leave_requests.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-semibold">{l.employee_name}</td>
                    <td className="px-4 py-3">{l.leave_type}</td>
                    <td className="px-4 py-3">{formatDateIN(l.from_date)} – {formatDateIN(l.to_date)}</td>
                    <td className="px-4 py-3 text-right font-mono">{l.days}</td>
                    <td className="px-4 py-3 text-muted">{l.reason}</td>
                    <td className="px-4 py-3"><StatusBadge status={l.status} /></td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {l.status === 'PENDING' && (
                        <>
                          <GuardedButton permission="workflow:approve" size="sm" variant="secondary" onClick={() => approveLeave(l.id, 'APPROVED')}>Approve</GuardedButton>
                          <GuardedButton permission="workflow:approve" size="sm" variant="outline" onClick={() => approveLeave(l.id, 'REJECTED')}>Reject</GuardedButton>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Employee Expense Claims" description="Travel & field reimbursement claims" />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-elevated border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3">Claim #</th>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {db.expense_claims.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono font-bold">{c.claim_no}</td>
                  <td className="px-4 py-3 font-semibold">{c.employee_name}</td>
                  <td className="px-4 py-3">{c.category}</td>
                  <td className="px-4 py-3 text-muted">{c.description}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">{formatINR(c.amount)}</td>
                  <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export const WorkflowsPage: React.FC<{ section: string }> = ({ section }) => {
  const { db, user, submitApprovalDecision } = useApp();
  const [commentMap, setCommentMap] = useState<Record<string, string>>({});

  const pending = db.approval_tasks.filter((t) => t.status === 'PENDING');
  const history = db.approval_tasks.filter((t) => t.status !== 'PENDING');

  if (section === 'inbox') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Workflow Approval Inbox"
          description="Maker-Checker Segregation of Duties enforced: initiators cannot approve their own transactions (rpc_submit_approval_decision)"
        />
        {pending.length === 0 ? (
          <Card><CardContent className="py-10 text-center text-xs text-muted">All workflow tasks have been processed.</CardContent></Card>
        ) : (
          <div className="space-y-4">
            {pending.map((task) => {
              const isSelf = task.initiator_id === user.id || task.initiator_name === user.full_name;
              return (
                <Card key={task.id} className={isSelf ? 'border-amber-300 bg-amber-50/30' : ''}>
                  <CardContent className="pt-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-ink text-sm">{task.entity_no || 'TASK'}</span>
                        <StatusBadge status={task.entity_type} />
                        <span className="text-xs font-mono font-bold text-[#0F766E] dark:text-teal-300 tabular-nums">{formatINR(task.amount)}</span>
                      </div>
                      <div className="text-sm font-semibold text-ink">{task.title}</div>
                      <div className="text-xs text-muted">
                        Initiated by <strong className="text-ink">{task.initiator_name}</strong> • {formatDateTimeIN(task.created_at)}
                      </div>
                      {isSelf && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 bg-amber-100 px-2.5 py-1 rounded-md mt-1">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          Maker-Checker Guard: You initiated this item. Clicking Approve will trigger the SoD block.
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <Input
                        placeholder="Approval notes..."
                        value={commentMap[task.id] || ''}
                        onChange={(e) => setCommentMap({ ...commentMap, [task.id]: e.target.value })}
                        className="sm:w-48 text-xs"
                      />
                      <GuardedButton
                        permission="workflow:approve"
                        variant="secondary"
                        size="sm"
                        disabled={isSelf}
                        title={isSelf ? 'Maker-Checker Policy: You cannot approve your own submission.' : undefined}
                        onClick={() => submitApprovalDecision(task.id, 'APPROVED', commentMap[task.id] || 'Approved')}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                      </GuardedButton>
                      <GuardedButton
                        permission="workflow:approve"
                        variant="outline"
                        size="sm"
                        onClick={() => submitApprovalDecision(task.id, 'REJECTED', commentMap[task.id] || 'Rejected')}
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </GuardedButton>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Workflow Execution History" description="Completed approval decisions and n8n WF01 domain events" />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-elevated border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Initiator</th>
                <th className="px-4 py-3">Decided By</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Comments</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">No completed decisions yet.</td></tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-3 font-mono font-bold">{h.entity_no}</td>
                    <td className="px-4 py-3">{h.title}</td>
                    <td className="px-4 py-3">{h.initiator_name}</td>
                    <td className="px-4 py-3">{h.decided_by || '—'}</td>
                    <td className="px-4 py-3"><StatusBadge status={h.status} /></td>
                    <td className="px-4 py-3 text-muted">{h.comments || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export const DocumentsPage: React.FC<{ section: string }> = ({ section }) => {
  const { db, isSyncing, uploadAndExtractDocument, approveExtractionToBill } = useApp();
  const [uploadModal, setUploadModal] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('Havells_TaxInvoice_HV-4410.pdf');
  const [docType, setDocType] = useState<'SUPPLIER_INVOICE' | 'POD' | 'PO_COPY' | 'TAX_CERTIFICATE'>('SUPPLIER_INVOICE');
  const [drawerJobId, setDrawerJobId] = useState<string | null>(null);
  const activeDrawerJob = db.extraction_jobs.find((j) => j.id === drawerJobId) || null;

  if (section === 'library') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Document Library"
          description="Private tenant-scoped storage (gnanova-documents) connected to WF03 Document AI Extractor"
          actions={
            <GuardedButton permission="documents:upload" variant="secondary" size="sm" onClick={() => setUploadModal(true)}>
              <FileUp className="w-4 h-4" /> Upload & Extract (WF03)
            </GuardedButton>
          }
        />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">File Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Storage Path</th>
                  <th className="px-4 py-3">Uploaded By</th>
                  <th className="px-4 py-3">Extraction Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.documents.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{d.file_name}</td>
                    <td className="px-4 py-3"><StatusBadge status={d.doc_type} /></td>
                    <td className="px-4 py-3 font-mono text-muted">{d.storage_path}</td>
                    <td className="px-4 py-3">{d.uploaded_by}</td>
                    <td className="px-4 py-3"><StatusBadge status={d.extraction_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Modal open={uploadModal} onClose={() => setUploadModal(false)} title="Upload Document to WF03 Claude Vision">
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await uploadAndExtractDocument({
                file: selectedFile,
                fileName: selectedFile?.name || fileName,
                docType,
                fileSizeBytes: selectedFile?.size || 380 * 1024,
              });
              setSelectedFile(null);
              setUploadModal(false);
            }}
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Choose File (PDF, PNG, JPG, WEBP)</label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setSelectedFile(f);
                  if (f) setFileName(f.name);
                }}
                className="block w-full text-xs text-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-teal-50 file:text-teal-700 hover:file:bg-teal-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Document File Name</label>
              <Input value={fileName} onChange={(e) => setFileName(e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Document Category</label>
              <Select
                value={docType}
                onChange={(e) =>
                  setDocType(e.target.value as 'SUPPLIER_INVOICE' | 'POD' | 'PO_COPY' | 'TAX_CERTIFICATE')
                }
              >
                <option value="SUPPLIER_INVOICE">Supplier Invoice (Run WF03 Extraction)</option>
                <option value="POD">Proof of Delivery (POD)</option>
                <option value="PO_COPY">Purchase Order Copy</option>
                <option value="TAX_CERTIFICATE">Tax Certificate</option>
              </Select>
            </div>
            <Button type="submit" variant="primary" className="w-full" disabled={isSyncing}>
              {isSyncing ? 'Uploading & Extracting (WF03)...' : 'Upload & Trigger WF03 Extractor'}
            </Button>
          </form>
        </Modal>
      </div>
    );
  }

  // Extraction Review Queue
  return (
    <div className="space-y-4">
      <PageHeader
        title="Document Extraction Review Queue"
        description="Review Claude Vision extracted JSON fields, confidence scores, and 3-way PO/GRN mismatch flags before posting"
      />
      <div className="space-y-4">
        {db.extraction_jobs.map((job) => (
          <Card key={job.id} className={job.validation_flags.length > 0 ? 'border-rose-200' : ''}>
            <CardHeader>
              <div className="flex items-center gap-3 flex-wrap">
                <CardTitle>{job.file_name}</CardTitle>
                <StatusBadge status={job.status} />
                <span className="text-xs font-mono bg-slate-100 px-2 py-0.5 rounded">
                  Confidence: {Math.round(job.confidence_score * 100)}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setDrawerJobId(job.id)}>
                  Inspect Payload
                </Button>
                {job.status === 'NEEDS_REVIEW' && (
                  <GuardedButton permission="finance:approve_bill" size="sm" variant="secondary" onClick={() => approveExtractionToBill(job.id)}>
                    Approve & Confirm Bill
                  </GuardedButton>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {job.validation_flags.length > 0 && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs text-rose-800 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  3-Way Match Exceptions Flagged: {job.validation_flags.join(' • ')}
                </div>
              )}
              <div className="grid sm:grid-cols-4 gap-4 text-xs bg-elevated p-3.5 rounded-xl border border-line">
                <div><div className="text-muted">Vendor</div><div className="font-semibold text-slate-900">{job.extracted_fields.vendor_name}</div></div>
                <div><div className="text-muted">Invoice / PO / GRN</div><div className="font-mono font-semibold">{job.extracted_fields.invoice_no} / {job.extracted_fields.po_no} / {job.extracted_fields.grn_no}</div></div>
                <div><div className="text-muted">Subtotal + GST</div><div className="font-mono tabular-nums">{formatINR(job.extracted_fields.subtotal)} + {formatINR(job.extracted_fields.gst_amount)}</div></div>
                <div><div className="text-muted">Extracted Grand Total</div><div className="font-mono tabular-nums font-bold text-navy-900">{formatINR(job.extracted_fields.grand_total)}</div></div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Sheet
        open={Boolean(activeDrawerJob)}
        onClose={() => setDrawerJobId(null)}
        title={`Extraction Review — ${activeDrawerJob?.file_name || ''}`}
        subtitle="WF03 Document Vision Payload & 3-Way Match Exceptions"
      >
        {activeDrawerJob && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <StatusBadge status={activeDrawerJob.status} />
              <span className="font-mono text-muted tabular-nums">
                Confidence: {Math.round(activeDrawerJob.confidence_score * 100)}%
              </span>
            </div>
            {activeDrawerJob.validation_flags.length > 0 && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                Validation Exceptions: {activeDrawerJob.validation_flags.join(', ')}
              </div>
            )}
            <pre className="p-3.5 rounded-xl bg-obsidian-900 text-slate-100 overflow-x-auto text-[11px] font-mono border border-line">
              {JSON.stringify(activeDrawerJob.extracted_fields, null, 2)}
            </pre>
            {activeDrawerJob.status === 'NEEDS_REVIEW' && (
              <GuardedButton
                permission="finance:approve_bill"
                variant="secondary"
                className="w-full"
                onClick={() => {
                  void approveExtractionToBill(activeDrawerJob.id);
                  setDrawerJobId(null);
                }}
              >
                Approve &amp; Confirm Supplier Bill
              </GuardedButton>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
};
