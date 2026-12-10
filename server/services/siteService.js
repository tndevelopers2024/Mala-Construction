const siteRepository = require('../repositories/site.repository');
const Material = require('../models/Material');
const Worker = require('../models/Worker');
const Expense = require('../models/Expense');
const Attendance = require('../models/Attendance');
const WorkerPayment = require('../models/WorkerPayment');
const mongoose = require('mongoose');
require('../models/MaterialCategory');
require('../models/ExpenseCategory');
require('../models/Supplier');
require('../models/Site');

const ApiError = require('../utils/ApiError');
const { recordActivity } = require('./auditLogService');

async function createSite(data, actor, req) {
  const existing = await siteRepository.findByCode(data.code);
  if (existing) throw ApiError.conflict(`Site code "${data.code}" is already in use`);

  const site = await siteRepository.create({ ...data, createdBy: actor._id });
  await recordActivity({ actor, action: 'create', entityType: 'Site', entityId: site._id, site: site._id, after: site.toObject(), req });
  return site;
}

async function listSites(queryParams) {
  const includeDeleted = queryParams.showDeleted === true || queryParams.showDeleted === 'true';
  return siteRepository.findAll({ ...queryParams, includeDeleted });
}

async function getSiteById(id) {
  const site = await siteRepository.findById(id);
  if (!site) throw ApiError.notFound('Site not found');
  return site;
}

const { dateKey, weekStartKey, round2 } = require('../utils/week');
const VendorPayment = require('../models/VendorPayment');
const CustomerPayment = require('../models/CustomerPayment');

/**
 * Project profit & loss for one site (super admin only):
 *   net profit = projectValue − (materials + labour (attendance incl. OT) + other expenses)
 * Also returns everything needed for the expense report: vendor-wise dues, week-by-week
 * spend (Sunday → Saturday), month-by-month spend and the itemised purchase / expense lists.
 */
async function getSiteFinancials(id) {
  const site = await getSiteById(id);
  const siteId = new mongoose.Types.ObjectId(id);

  const [materials, attendance, expenses, vendorPayments, salaryPaid, customerPayments] = await Promise.all([
    Material.find({ site: siteId, isDeleted: false })
      .populate('supplier', 'name category').populate('category', 'name').sort({ date: -1 }).lean(),
    Attendance.find({ site: siteId, isDeleted: false, status: { $ne: 'absent' } })
      .select('date totalAmount overtimeAmount overtimeHours workerCount').lean(),
    Expense.find({ site: siteId, isDeleted: false, status: { $ne: 'rejected' } })
      .populate('category', 'name').sort({ date: -1 }).lean(),
    VendorPayment.find({ site: siteId, isDeleted: false })
      .populate('vendor', 'name category').sort({ date: -1 }).lean(),
    WorkerPayment.aggregate([
      { $match: { site: siteId, isDeleted: false, status: 'paid' } },
      { $group: { _id: null, total: { $sum: '$netSalary' } } },
    ]),
    CustomerPayment.find({ site: siteId, isDeleted: false }).sort({ date: -1, createdAt: -1 }).lean(),
  ]);

  // ---- totals
  const materialsTotal = round2(materials.reduce((a, m) => a + (m.totalAmount || 0), 0));
  const expensesTotal = round2(expenses.reduce((a, e) => a + (e.amount || 0), 0));
  const labourTotal = round2(attendance.reduce((a, r) => a + (r.totalAmount || 0), 0));
  const totalSpent = round2(materialsTotal + labourTotal + expensesTotal);
  const projectValue = site.projectValue || 0;
  // Net profit = money actually received from customers − everything spent on the project.
  const received = round2(customerPayments.reduce((a, p) => a + (p.amount || 0), 0));
  const profit = round2(received - totalSpent);
  const expectedProfit = round2(projectValue - totalSpent); // if the customer pays the full project value
  const customerMap = new Map();
  customerPayments.forEach((p) => {
    const key = `${p.customerName.toLowerCase()}|${(p.unit || '').toLowerCase()}`;
    const c = customerMap.get(key) || { name: p.customerName, unit: p.unit || '', paid: 0, count: 0, lastDate: p.date };
    c.paid += p.amount || 0; c.count += 1;
    if (new Date(p.date) > new Date(c.lastDate)) c.lastDate = p.date;
    customerMap.set(key, c);
  });
  const customers = [...customerMap.values()].map((c) => ({ ...c, paid: round2(c.paid), percentOfValue: projectValue > 0 ? round2((c.paid / projectValue) * 100) : null }))
    .sort((a, b) => b.paid - a.paid);

  // ---- category breakdowns
  const groupBy = (rows, nameOf, amountOf) => {
    const map = new Map();
    rows.forEach((r) => {
      const name = nameOf(r) || 'Uncategorised';
      const cur = map.get(name) || { name, amount: 0, count: 0 };
      cur.amount += amountOf(r) || 0;
      cur.count += 1;
      map.set(name, cur);
    });
    return [...map.values()].map((x) => ({ ...x, amount: round2(x.amount) })).sort((a, b) => b.amount - a.amount);
  };
  const materialsByCategory = groupBy(materials, (m) => m.category?.name, (m) => m.totalAmount);
  const expensesByCategory = groupBy(expenses, (e) => e.category?.name, (e) => e.amount);

  // ---- vendor-wise: purchased vs paid vs due for this project
  const vendorMap = new Map();
  const vendorSlot = (v) => {
    const k = (v?._id || 'none').toString();
    if (!vendorMap.has(k)) vendorMap.set(k, { vendorId: v?._id || null, name: v?.name || 'Unknown vendor', category: v?.category || '', purchased: 0, paid: 0, bills: 0 });
    return vendorMap.get(k);
  };
  materials.forEach((m) => { const s = vendorSlot(m.supplier); s.purchased += m.totalAmount || 0; s.bills += 1; });
  vendorPayments.forEach((p) => { vendorSlot(p.vendor).paid += p.amount || 0; });
  const vendors = [...vendorMap.values()]
    .map((v) => ({ ...v, purchased: round2(v.purchased), paid: round2(v.paid), due: round2(v.purchased - v.paid) }))
    .sort((a, b) => b.due - a.due || b.purchased - a.purchased);
  const vendorsPaid = round2(vendors.reduce((a, v) => a + v.paid, 0));
  const vendorsDue = round2(vendors.reduce((a, v) => a + v.due, 0));

  // ---- week-by-week and month-by-month spend
  const weeks = new Map();
  const months = new Map();
  const bump = (date, key, amount, extra) => {
    const dk = dateKey(date);
    const wk = weekStartKey(dk);
    const w = weeks.get(wk) || { weekStart: wk, materials: 0, labour: 0, expenses: 0, overtime: 0 };
    w[key] += amount || 0;
    if (extra) w.overtime += extra;
    weeks.set(wk, w);
    const mk = dk.slice(0, 7);
    const m = months.get(mk) || { month: mk, materials: 0, labour: 0, expenses: 0 };
    m[key] += amount || 0;
    months.set(mk, m);
  };
  materials.forEach((m) => bump(m.date, 'materials', m.totalAmount));
  expenses.forEach((e) => bump(e.date, 'expenses', e.amount));
  attendance.forEach((a) => bump(a.date, 'labour', a.totalAmount, a.overtimeAmount));
  const finish = (x) => {
    const out = { ...x };
    ['materials', 'labour', 'expenses', 'overtime'].forEach((k) => { if (k in out) out[k] = round2(out[k]); });
    out.total = round2(out.materials + out.labour + out.expenses);
    return out;
  };
  const weekly = [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)).map(finish);
  const monthly = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map(finish);

  const otAmount = attendance.reduce((a, r) => a + (r.overtimeAmount || 0), 0);
  const salaryPaidTotal = round2(salaryPaid[0]?.total);

  return {
    site: { _id: site._id, name: site.name, code: site.code, status: site.status, city: site.city, address: site.address, startDate: site.startDate },
    projectValue,
    totals: {
      materials: materialsTotal,
      labour: labourTotal,
      otherExpenses: expensesTotal,
      totalSpent,
      received,
      outstanding: round2(Math.max(0, projectValue - received)),
      receivedPercent: projectValue > 0 ? round2((received / projectValue) * 100) : null,
      profit,
      expectedProfit,
      marginPercent: received > 0 ? round2((profit / received) * 100) : null,
      budgetUsedPercent: projectValue > 0 ? round2((totalSpent / projectValue) * 100) : null,
    },
    cash: {
      paidToVendors: vendorsPaid,
      vendorsDue,
      salaryPaid: salaryPaidTotal,
      salaryUnpaid: round2(Math.max(0, labourTotal - salaryPaidTotal)),
      otherExpensesPaid: expensesTotal,
    },
    labour: {
      overtime: round2(otAmount),
      overtimeHours: round2(attendance.reduce((a, r) => a + (r.overtimeHours || 0), 0)),
      labourDays: attendance.reduce((a, r) => a + (r.workerCount || 0), 0),
      daysRecorded: new Set(attendance.map((r) => dateKey(r.date))).size,
      paidSoFar: salaryPaidTotal,
    },
    materialsByCategory,
    expensesByCategory,
    vendors,
    weekly,
    monthly,
    materialItems: materials.map((m) => ({
      _id: m._id, date: m.date, invoiceNumber: m.invoiceNumber, vendor: m.supplier?.name || '—',
      material: m.materialName, category: m.category?.name || '—', quantity: m.quantity, unit: m.unit,
      rate: m.rate, totalAmount: m.totalAmount,
    })),
    expenseItems: expenses.map((e) => ({
      _id: e._id, date: e.date, title: e.title, category: e.category?.name || '—', vendor: e.vendor || '',
      paymentMethod: e.paymentMethod, status: e.status, amount: e.amount,
    })),
    customers,
    customerPayments: customerPayments.map((p) => ({
      _id: p._id, date: p.date, customerName: p.customerName, unit: p.unit || '', stage: p.stage, amount: p.amount,
      percentOfValue: projectValue > 0 ? round2((p.amount / projectValue) * 100) : null,
      paymentMethod: p.paymentMethod, reference: p.reference, notes: p.notes,
    })),
    vendorPayments: vendorPayments.map((p) => ({
      _id: p._id, date: p.date, vendor: p.vendor?.name || '—', amount: p.amount, paymentMethod: p.paymentMethod, reference: p.reference,
    })),
  };
}

async function updateSite(id, data, actor, req) {
  const before = await getSiteById(id);

  if (data.code && data.code.toUpperCase() !== before.code) {
    const existing = await siteRepository.findByCode(data.code);
    if (existing) throw ApiError.conflict(`Site code "${data.code}" is already in use`);
  }

  const updated = await siteRepository.updateById(id, data);
  await recordActivity({
    actor,
    action: 'update',
    entityType: 'Site',
    entityId: id,
    site: id,
    before: before.toObject(),
    after: updated.toObject(),
    req,
  });
  return updated;
}

/** Archiving is the recommended way to retire a site - keeps history intact for reports. */
async function archiveSite(id, actor, req) {
  const before = await getSiteById(id);
  const updated = await siteRepository.updateById(id, { status: 'archived' });
  await recordActivity({
    actor,
    action: 'update',
    entityType: 'Site',
    entityId: id,
    site: id,
    before: { status: before.status },
    after: { status: 'archived' },
    req,
  });
  return updated;
}

/**
 * Soft delete - marks site as deleted instead of permanent removal
 * No constraints needed since data is preserved
 */
async function deleteSite(id, actor, req) {
  const site = await getSiteById(id);
  await siteRepository.softDelete(id, actor);
  await recordActivity({
    actor,
    action: 'delete',
    entityType: 'Site',
    entityId: id,
    site: id,
    before: site.toObject(),
    req,
  });
}

/**
 * Restore a deleted site
 */
async function restoreSite(id, actor, req) {
  const site = await siteRepository.findById(id, true); // Include deleted
  if (!site) {
    throw ApiError.notFound('Site not found');
  }
  if (!site.isDeleted) {
    throw ApiError.badRequest('Site is not deleted');
  }

  const restored = await siteRepository.restore(id);
  await recordActivity({
    actor,
    action: 'restore',
    entityType: 'Site',
    entityId: id,
    site: id,
    after: restored.toObject(),
    req,
  });
  return restored;
}

async function addCustomerPayment(siteId, data, actor, req) {
  const site = await getSiteById(siteId);
  let amount = data.amount;
  if (!amount && data.percentage) {
    if (!(site.projectValue > 0)) throw ApiError.badRequest('Set the project value first to enter a percentage, or enter the amount directly');
    amount = round2((site.projectValue * data.percentage) / 100);
  }
  if (!amount) throw ApiError.badRequest('Enter the amount received or a percentage');
  const { percentage, ...rest } = data;
  const payment = await CustomerPayment.create({ ...rest, amount, site: site._id, createdBy: actor._id });
  await recordActivity({ actor, action: 'create', entityType: 'CustomerPayment', entityId: payment._id, site: site._id, after: payment.toObject(), req });
  return payment;
}

async function deleteCustomerPayment(siteId, paymentId, actor, req) {
  const payment = await CustomerPayment.findOne({ _id: paymentId, site: siteId, isDeleted: false });
  if (!payment) throw ApiError.notFound('Customer payment not found');
  payment.isDeleted = true; payment.deletedAt = new Date(); payment.deletedBy = actor._id;
  await payment.save();
  await recordActivity({ actor, action: 'delete', entityType: 'CustomerPayment', entityId: paymentId, site: siteId, req });
}

module.exports = { addCustomerPayment, deleteCustomerPayment, getSiteFinancials, createSite, listSites, getSiteById, updateSite, archiveSite, deleteSite, restoreSite };
