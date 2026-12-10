const { z } = require('zod');

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');
const blankToUndef = (v) => (v === '' || v === null ? undefined : v);

const createVendorSchema = z.object({
  name: z.string().trim().min(2, 'Vendor name is required').max(150),
  category: z.string().trim().max(100).optional(),
  contactNumber: z.string().trim().max(30).optional(),
  email: z.preprocess(blankToUndef, z.string().trim().email('Invalid email').optional()),
  address: z.string().trim().max(500).optional(),
  gstNumber: z.string().trim().max(30).optional(),
  notes: z.string().trim().max(1000).optional(),
});
const updateVendorSchema = createVendorSchema.partial();

const createPaymentSchema = z.object({
  vendor: objectId,
  site: objectId,
  amount: z.coerce.number().positive('Amount must be greater than 0'),
  date: z.coerce.date(),
  paymentMethod: z.enum(['cash', 'bankTransfer', 'upi', 'cheque', 'card']).optional().default('cash'),
  reference: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(500).optional(),
});

const listVendorsQuerySchema = z.object({
  siteId: objectId.optional(),
  search: z.string().trim().max(200).optional(),
});

const statementQuerySchema = z.object({
  siteId: objectId.optional(),
  date: z.string().trim().optional(),
});

const vendorDetailQuerySchema = z.object({ siteId: objectId.optional() });
const idParamSchema = z.object({ id: objectId });

module.exports = {
  createVendorSchema, updateVendorSchema, createPaymentSchema,
  listVendorsQuerySchema, statementQuerySchema, vendorDetailQuerySchema, idParamSchema,
};
