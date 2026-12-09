const svc = require('../services/vendorService');
const { asyncHandler } = require('../middleware/errorHandler');

const wrap = (fn, status = 200) => asyncHandler(async (req, res) => {
  const data = await fn(req);
  res.status(status).json({ success: true, data });
});

module.exports = {
  listVendors: wrap((req) => svc.listVendors(req.query, req.user)),
  createVendor: wrap((req) => svc.createVendor(req.body, req.user, req), 201),
  getVendor: wrap((req) => svc.getVendorDetail(req.params.id, req.query, req.user)),
  updateVendor: wrap((req) => svc.updateVendor(req.params.id, req.body, req.user, req)),
  deleteVendor: wrap(async (req) => { await svc.deleteVendor(req.params.id, req.user, req); return null; }),
  weeklyStatement: wrap((req) => svc.getWeeklyStatement(req.query, req.user)),
  createPayment: wrap((req) => svc.createPayment(req.body, req.user, req), 201),
  deletePayment: wrap(async (req) => { await svc.deletePayment(req.params.id, req.user, req); return null; }),
};
