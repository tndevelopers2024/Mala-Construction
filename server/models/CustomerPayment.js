const mongoose = require('mongoose');

/** Money received from a customer against one project (advance, instalments, final settlement…). */
const customerPaymentSchema = new mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
    customerName: { type: String, required: true, trim: true, maxlength: 120 },
    /** Optional flat / unit / block label when one project has several customers (apartments). */
    unit: { type: String, trim: true, maxlength: 60, default: '' },
    stage: { type: String, enum: ['advance', 'installment', 'milestone', 'final', 'other'], default: 'installment' },
    amount: { type: Number, required: true, min: 0.01 },
    date: { type: Date, required: true },
    paymentMethod: { type: String, enum: ['cash', 'bankTransfer', 'upi', 'cheque', 'card'], default: 'bankTransfer' },
    reference: { type: String, trim: true, maxlength: 100, default: '' },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

customerPaymentSchema.index({ site: 1, date: -1 });

module.exports = mongoose.model('CustomerPayment', customerPaymentSchema);
