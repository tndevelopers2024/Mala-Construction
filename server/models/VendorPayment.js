const mongoose = require('mongoose');

/** A payment made to a vendor against purchases for one project site. */
const vendorPaymentSchema = new mongoose.Schema(
  {
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true, index: true },
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    date: { type: Date, required: true },
    paymentMethod: { type: String, enum: ['cash', 'bankTransfer', 'upi', 'cheque', 'card'], default: 'cash' },
    reference: { type: String, trim: true, maxlength: 100, default: '' },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

vendorPaymentSchema.index({ site: 1, vendor: 1, date: -1 });

module.exports = mongoose.model('VendorPayment', vendorPaymentSchema);
