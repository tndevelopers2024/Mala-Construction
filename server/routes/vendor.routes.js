const express = require('express');
const router = express.Router();
const c = require('../controllers/vendor.controller');
const authenticate = require('../middleware/authenticate');
const { authorize } = require('../middleware/authorize');
const validate = require('../middleware/validate');
const v = require('../validators/vendor.validators');

router.use(authenticate, authorize('super_admin', 'site_admin'));

router.get('/', validate({ query: v.listVendorsQuerySchema }), c.listVendors);
router.post('/', validate({ body: v.createVendorSchema }), c.createVendor);
router.get('/weekly-statement', validate({ query: v.statementQuerySchema }), c.weeklyStatement);
router.post('/payments', validate({ body: v.createPaymentSchema }), c.createPayment);
router.delete('/payments/:id', validate({ params: v.idParamSchema }), c.deletePayment);
router.get('/:id', validate({ params: v.idParamSchema, query: v.vendorDetailQuerySchema }), c.getVendor);
router.put('/:id', validate({ params: v.idParamSchema, body: v.updateVendorSchema }), c.updateVendor);
router.delete('/:id', validate({ params: v.idParamSchema }), c.deleteVendor);

module.exports = router;
