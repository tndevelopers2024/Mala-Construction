import apiClient from './apiClient';

export const vendorService = {
  list: (params) => apiClient.get('/vendors', { params }).then((r) => r.data.data),
  get: (id, params) => apiClient.get(`/vendors/${id}`, { params }).then((r) => r.data.data),
  create: (payload) => apiClient.post('/vendors', payload).then((r) => r.data.data),
  update: (id, payload) => apiClient.put(`/vendors/${id}`, payload).then((r) => r.data.data),
  remove: (id) => apiClient.delete(`/vendors/${id}`).then((r) => r.data),
  weeklyStatement: (params) => apiClient.get('/vendors/weekly-statement', { params }).then((r) => r.data.data),
  createPayment: (payload) => apiClient.post('/vendors/payments', payload).then((r) => r.data.data),
  deletePayment: (id) => apiClient.delete(`/vendors/payments/${id}`).then((r) => r.data),
};
