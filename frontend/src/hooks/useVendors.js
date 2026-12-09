import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { vendorService } from '../services/vendorService';
import { QUERY_KEYS } from '../constants';

const KEY = 'vendors';

export function useVendors(params) {
  return useQuery({ queryKey: [KEY, 'list', params], queryFn: () => vendorService.list(params), placeholderData: (p) => p });
}

export function useVendorDetail(id, params) {
  return useQuery({ queryKey: [KEY, 'detail', id, params], queryFn: () => vendorService.get(id, params), enabled: !!id });
}

export function useVendorWeeklyStatement(params, enabled = true) {
  return useQuery({
    queryKey: [KEY, 'weekly', params],
    queryFn: () => vendorService.weeklyStatement(params),
    enabled: enabled && !!params?.date,
    placeholderData: (p) => p,
  });
}

function useVendorMutation(fn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [KEY] });
      qc.invalidateQueries({ queryKey: [QUERY_KEYS.SITES] }); // project dashboards read vendor dues
      qc.invalidateQueries({ queryKey: ['lookups'] });
    },
  });
}

export const useCreateVendor = () => useVendorMutation(vendorService.create);
export const useUpdateVendor = () => useVendorMutation(({ id, payload }) => vendorService.update(id, payload));
export const useDeleteVendor = () => useVendorMutation(vendorService.remove);
export const useCreateVendorPayment = () => useVendorMutation(vendorService.createPayment);
export const useDeleteVendorPayment = () => useVendorMutation(vendorService.deletePayment);
