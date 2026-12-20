import { z } from 'zod';

export const createLeadSchema = z.object({
  company: z.string().min(2, 'Company name is required'),
  contact: z.string().min(2, 'Contact name is required'),
  email: z.string().email('Enter a valid email').optional().or(z.literal('')),
  phone: z.string().optional(),
  city: z.string().min(2, 'City is required'),
  source: z.string().min(1, 'Select a lead source'),
  priority: z.enum(['High', 'Medium', 'Low']),
  value: z.coerce.number().min(1000, 'Estimated value must be at least ₹1,000'),
  notes: z.string().optional(),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const createPurchaseRequestSchema = z.object({
  sku: z.string().min(1, 'Select a product SKU'),
  qty: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  reason: z.string().min(5, 'Provide a brief business reason'),
});

export type CreatePurchaseRequestInput = z.infer<typeof createPurchaseRequestSchema>;

export const stockAdjustmentSchema = z.object({
  sku: z.string().min(1, 'Select a product SKU'),
  deltaQty: z.coerce
    .number()
    .int()
    .refine((v) => v !== 0, 'Adjustment cannot be zero'),
  reason: z.string().min(3, 'Reason or reference is required'),
});

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;

export const recordReceiptSchema = z.object({
  amount: z.coerce.number().min(1, 'Amount must be greater than zero'),
});

export type RecordReceiptInput = z.infer<typeof recordReceiptSchema>;
