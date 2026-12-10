import apiClient from './apiClient';

function toFormData(payload) {
  const { imageFile, removeImage, image, ...rest } = payload || {};
  if (!imageFile && !removeImage) return rest;
  const fd = new FormData();
  Object.entries(rest).forEach(([k, v]) => {
    if (v !== undefined && v !== null && typeof v !== 'object') fd.append(k, v);
  });
  if (imageFile) fd.append('image', imageFile);
  if (removeImage) fd.append('removeImage', 'true');
  return fd;
}

export const siteService = {
  list: (params) => apiClient.get('/sites', { params }).then((r) => r.data),
  get: (id) => apiClient.get(`/sites/${id}`).then((r) => r.data),
  financials: (id) => apiClient.get(`/sites/${id}/financials`).then((r) => r.data.data),
  addCustomerPayment: (id, payload) => apiClient.post(`/sites/${id}/customer-payments`, payload).then((r) => r.data),
  deleteCustomerPayment: (id, paymentId) => apiClient.delete(`/sites/${id}/customer-payments/${paymentId}`).then((r) => r.data),
  create: (payload) => apiClient.post('/sites', toFormData(payload)).then((r) => r.data),
  update: (id, payload) => apiClient.put(`/sites/${id}`, toFormData(payload)).then((r) => r.data),
  archive: (id) => apiClient.patch(`/sites/${id}/archive`).then((r) => r.data),
  remove: (id) => apiClient.delete(`/sites/${id}`).then((r) => r.data),
  restore: (id) => apiClient.post(`/sites/${id}/restore`).then((r) => r.data),
};
