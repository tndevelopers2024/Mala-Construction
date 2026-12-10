const siteService = require('../services/siteService');
const { asyncHandler } = require('../middleware/errorHandler');
const { uploadBuffer } = require('../services/uploadService');

async function withImage(req) {
  const body = { ...req.body };
  if (req.file) body.image = await uploadBuffer(req.file.buffer, 'mala-erp/sites', 'image');
  else if (body.removeImage === true || body.removeImage === 'true') body.image = null;
  delete body.removeImage;
  return body;
}

const createSite = asyncHandler(async (req, res) => {
  const site = await siteService.createSite(await withImage(req), req.user, req);
  res.status(201).json({ success: true, data: site });
});

const listSites = asyncHandler(async (req, res) => {
  const result = await siteService.listSites(req.query);
  res.status(200).json({ success: true, ...result });
});

const getSite = asyncHandler(async (req, res) => {
  const site = await siteService.getSiteById(req.params.id);
  res.status(200).json({ success: true, data: site });
});

const getSiteFinancials = asyncHandler(async (req, res) => {
  const data = await siteService.getSiteFinancials(req.params.id);
  res.status(200).json({ success: true, data });
});

const addCustomerPayment = asyncHandler(async (req, res) => {
  const data = await siteService.addCustomerPayment(req.params.id, req.body, req.user, req);
  res.status(201).json({ success: true, data });
});

const deleteCustomerPayment = asyncHandler(async (req, res) => {
  await siteService.deleteCustomerPayment(req.params.id, req.params.paymentId, req.user, req);
  res.status(200).json({ success: true, message: 'Payment removed' });
});

const updateSite = asyncHandler(async (req, res) => {
  const site = await siteService.updateSite(req.params.id, await withImage(req), req.user, req);
  res.status(200).json({ success: true, data: site });
});

const archiveSite = asyncHandler(async (req, res) => {
  const site = await siteService.archiveSite(req.params.id, req.user, req);
  res.status(200).json({ success: true, data: site });
});

const deleteSite = asyncHandler(async (req, res) => {
  await siteService.deleteSite(req.params.id, req.user, req);
  res.status(200).json({ success: true, message: 'Site deleted' });
});

const restoreSite = asyncHandler(async (req, res) => {
  const site = await siteService.restoreSite(req.params.id, req.user, req);
  res.status(200).json({ success: true, data: site });
});

module.exports = {
  addCustomerPayment,
  deleteCustomerPayment, getSiteFinancials, createSite, listSites, getSite, updateSite, archiveSite, deleteSite, restoreSite };
