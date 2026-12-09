const mongoose = require('mongoose');
require('../models/MaterialCategory');
require('../models/ExpenseCategory');
require('../models/Supplier');
require('../models/Site');

const Supplier = require('../models/Supplier');
const Material = require('../models/Material');
const VendorPayment = require('../models/VendorPayment');
const ApiError = require('../utils/ApiError');
const { resolveSiteScope, assertSiteAccess } = require('../utils/siteScope');
const { recordActivity } = require('./auditLogService');
const { dateKey, weekRange, round2 } = require('../utils/week');

const idStr = (v) => (v?._id || v || '').toString();

async function getVendorOrThrow(id) {
  const vendor = await Supplier.findOne({ _id: id, isDeleted: false });
  if (!vendor) throw ApiError.notFound('Vendor not found');
  return vendor;
}

/** purchases / payments grouped as Map<`${vendor}|${site}`, {purchased, paid}> within an optional site scope */
async function loadLedger(siteFilter, extra = {}) {
  const [materials, payments] = await Promise.all([
    Material.find({ ...siteFilter, isDeleted: false, ...extra.materials }).select('supplier site totalAmount date materialName quantity unit invoiceNumber').lean(),
    VendorPayment.find({ ...siteFilter, isDeleted: false, ...extra.payments }).select('vendor site amount date').lean(),
  ]);
  return { materials, payments };
}

async function listVendors(query, actor) {
  const siteFilter = resolveSiteScope(actor, query.siteId);
  const text = query.search ? new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
  const vendors = await Supplier.find({ isDeleted: false, ...(text && { $or: [{ name: text }, { category: text }] }) })
    .sort({ name: 1 })
    .lean();
  const { materials, payments } = await loadLedger(siteFilter);

  const purchased = new Map();
  const paid = new Map();
  const sites = new Map();
  materials.forEach((m) => {
    const k = idStr(m.supplier);
    purchased.set(k, (purchased.get(k) || 0) + (m.totalAmount || 0));
    if (!sites.has(k)) sites.set(k, new Set());
    sites.get(k).add(idStr(m.site));
  });
  payments.forEach((p) => {
    const k = idStr(p.vendor);
    paid.set(k, (paid.get(k) || 0) + (p.amount || 0));
    if (!sites.has(k)) sites.set(k, new Set());
    sites.get(k).add(idStr(p.site));
  });

  const items = vendors.map((v) => {
    const k = idStr(v);
    const totalPurchased = round2(purchased.get(k));
    const totalPaid = round2(paid.get(k));
    return { ...v, totalPurchased, totalPaid, balanceDue: round2(totalPurchased - totalPaid), siteCount: sites.get(k)?.size || 0 };
  });
  const summary = items.reduce(
    (a, v) => ({ purchased: a.purchased + v.totalPurchased, paid: a.paid + v.totalPaid, due: a.due + v.balanceDue }),
    { purchased: 0, paid: 0, due: 0 }
  );
  return { items, summary: { purchased: round2(summary.purchased), paid: round2(summary.paid), due: round2(summary.due) } };
}

async function createVendor(data, actor, req) {
  const exists = await Supplier.findOne({ name: new RegExp(`^${data.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), isDeleted: false });
  if (exists) throw ApiError.conflict(`Vendor "${data.name}" already exists`);
  const vendor = await Supplier.create({ ...data, createdBy: actor._id });
  await recordActivity({ actor, action: 'create', entityType: 'Vendor', entityId: vendor._id, after: vendor.toObject(), req });
  return vendor;
}

async function updateVendor(id, data, actor, req) {
  const before = await getVendorOrThrow(id);
  Object.assign(before, data);
  const updated = await before.save();
  await recordActivity({ actor, action: 'update', entityType: 'Vendor', entityId: id, after: updated.toObject(), req });
  return updated;
}

async function deleteVendor(id, actor, req) {
  const vendor = await getVendorOrThrow(id);
  const [hasMaterials, hasPayments] = await Promise.all([
    Material.exists({ supplier: id, isDeleted: false }),
    VendorPayment.exists({ vendor: id, isDeleted: false }),
  ]);
  if (hasMaterials || hasPayments) {
    throw ApiError.conflict('This vendor has purchases or payments recorded and cannot be deleted.');
  }
  vendor.isDeleted = true;
  vendor.deletedAt = new Date();
  vendor.deletedBy = actor._id;
  await vendor.save();
  await recordActivity({ actor, action: 'delete', entityType: 'Vendor', entityId: id, req });
}

/** Full ledger for one vendor: per-project totals + every purchase and payment. */
async function getVendorDetail(id, query, actor) {
  const vendor = await getVendorOrThrow(id);
  const siteFilter = resolveSiteScope(actor, query.siteId);
  const [materials, payments] = await Promise.all([
    Material.find({ ...siteFilter, supplier: id, isDeleted: false })
      .populate('site', 'name code').populate('category', 'name').sort({ date: -1 }).lean(),
    VendorPayment.find({ ...siteFilter, vendor: id, isDeleted: false })
      .populate('site', 'name code').sort({ date: -1 }).lean(),
  ]);

  const perSite = new Map();
  const slot = (site) => {
    const k = idStr(site);
    if (!perSite.has(k)) perSite.set(k, { site: { _id: site._id, name: site.name, code: site.code }, purchased: 0, paid: 0 });
    return perSite.get(k);
  };
  materials.forEach((m) => { slot(m.site).purchased += m.totalAmount || 0; });
  payments.forEach((p) => { slot(p.site).paid += p.amount || 0; });

  const sites = Array.from(perSite.values()).map((s) => ({
    ...s, purchased: round2(s.purchased), paid: round2(s.paid), balanceDue: round2(s.purchased - s.paid),
  })).sort((a, b) => a.site.name.localeCompare(b.site.name));
  const totals = sites.reduce((a, s) => ({ purchased: a.purchased + s.purchased, paid: a.paid + s.paid }), { purchased: 0, paid: 0 });

  return {
    vendor,
    totals: { purchased: round2(totals.purchased), paid: round2(totals.paid), balanceDue: round2(totals.purchased - totals.paid) },
    sites,
    purchases: materials,
    payments,
  };
}

async function createPayment(data, actor, req) {
  assertSiteAccess(actor, data.site);
  await getVendorOrThrow(data.vendor);
  const payment = await VendorPayment.create({ ...data, createdBy: actor._id });
  await recordActivity({ actor, action: 'create', entityType: 'VendorPayment', entityId: payment._id, site: data.site, after: payment.toObject(), req });
  return payment;
}

async function deletePayment(id, actor, req) {
  const payment = await VendorPayment.findOne({ _id: id, isDeleted: false });
  if (!payment) throw ApiError.notFound('Payment not found');
  assertSiteAccess(actor, payment.site);
  payment.isDeleted = true;
  payment.deletedAt = new Date();
  payment.deletedBy = actor._id;
  await payment.save();
  await recordActivity({ actor, action: 'delete', entityType: 'VendorPayment', entityId: id, site: payment.site, req });
}

/**
 * Weekly (Sunday → Saturday) statement: for every vendor × project, what was bought this week,
 * what was paid this week, and the running balance still due at the end of the week.
 */
async function getWeeklyStatement(query, actor) {
  const siteFilter = resolveSiteScope(actor, query.siteId);
  const week = weekRange(query.date);
  const { materials, payments } = await loadLedger(siteFilter, {
    materials: { date: { $lt: week.queryEnd } },
    payments: { date: { $lt: week.queryEnd } },
  });

  const inWeek = new Set(week.days);
  const rows = new Map();
  const row = (vendor, site) => {
    const k = `${idStr(vendor)}|${idStr(site)}`;
    if (!rows.has(k)) rows.set(k, { vendor: idStr(vendor), site: idStr(site), openingDue: 0, purchasedThisWeek: 0, paidThisWeek: 0, purchases: [], payments: [] });
    return rows.get(k);
  };
  const place = (date) => {
    const key = dateKey(date);
    if (inWeek.has(key)) return 'week';
    return key < week.startKey ? 'before' : 'after';
  };

  materials.forEach((m) => {
    const where = place(m.date);
    if (where === 'after') return;
    const r = row(m.supplier, m.site);
    if (where === 'week') {
      r.purchasedThisWeek += m.totalAmount || 0;
      r.purchases.push({ _id: m._id, date: dateKey(m.date), item: m.materialName, quantity: m.quantity, unit: m.unit, invoiceNumber: m.invoiceNumber, amount: round2(m.totalAmount) });
    }
    else r.openingDue += m.totalAmount || 0;
  });
  payments.forEach((p) => {
    const where = place(p.date);
    if (where === 'after') return;
    const r = row(p.vendor, p.site);
    if (where === 'week') {
      r.paidThisWeek += p.amount || 0;
      r.payments.push({ _id: p._id, date: dateKey(p.date), amount: round2(p.amount) });
    }
    else r.openingDue -= p.amount || 0;
  });

  const [vendorDocs, siteDocs] = await Promise.all([
    Supplier.find({ _id: { $in: [...new Set([...rows.values()].map((r) => r.vendor))] } }).select('name category contactNumber').lean(),
    mongoose.model('Site').find({ _id: { $in: [...new Set([...rows.values()].map((r) => r.site))] } }).select('name code').lean(),
  ]);
  const vMap = new Map(vendorDocs.map((v) => [idStr(v), v]));
  const sMap = new Map(siteDocs.map((s) => [idStr(s), s]));

  const items = [...rows.values()]
    .map((r) => {
      const openingDue = round2(r.openingDue);
      const purchasedThisWeek = round2(r.purchasedThisWeek);
      const paidThisWeek = round2(r.paidThisWeek);
      return {
        vendor: vMap.get(r.vendor) || { _id: r.vendor, name: 'Unknown vendor' },
        site: sMap.get(r.site) || { _id: r.site, name: 'Unknown site' },
        openingDue, purchasedThisWeek, paidThisWeek,
        purchases: r.purchases.sort((a, b) => a.date.localeCompare(b.date)),
        payments: r.payments.sort((a, b) => a.date.localeCompare(b.date)),
        closingDue: round2(openingDue + purchasedThisWeek - paidThisWeek),
      };
    })
    .filter((r) => r.openingDue || r.purchasedThisWeek || r.paidThisWeek || r.closingDue)
    .sort((a, b) => (a.site.name || '').localeCompare(b.site.name || '') || (a.vendor.name || '').localeCompare(b.vendor.name || ''));

  const totals = items.reduce(
    (a, r) => ({
      openingDue: a.openingDue + r.openingDue,
      purchasedThisWeek: a.purchasedThisWeek + r.purchasedThisWeek,
      paidThisWeek: a.paidThisWeek + r.paidThisWeek,
      closingDue: a.closingDue + r.closingDue,
    }),
    { openingDue: 0, purchasedThisWeek: 0, paidThisWeek: 0, closingDue: 0 }
  );
  Object.keys(totals).forEach((k) => { totals[k] = round2(totals[k]); });

  return { weekStart: week.startKey, weekEnd: week.endKey, items, totals };
}

module.exports = {
  listVendors, createVendor, updateVendor, deleteVendor, getVendorDetail,
  createPayment, deletePayment, getWeeklyStatement,
};
