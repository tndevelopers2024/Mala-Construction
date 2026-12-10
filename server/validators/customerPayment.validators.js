const { z } = require('zod');

const createCustomerPaymentSchema = z.object({
  customerName: z.string().trim().min(1, 'Customer name is required').max(120),
  unit: z.string().trim().max(60).optional().default(''),
  stage: z.enum(['advance', 'installment', 'milestone', 'final', 'other']).optional().default('installment'),
  // Either an amount, or a percentage of the project value (amount is derived from it).
  amount: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().positive().optional()),
  percentage: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().positive().max(100).optional()),
  date: z.coerce.date(),
  paymentMethod: z.enum(['cash', 'bankTransfer', 'upi', 'cheque', 'card']).optional().default('bankTransfer'),
  reference: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

const paymentParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id'),
  paymentId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id'),
});

module.exports = { createCustomerPaymentSchema, paymentParamSchema };
