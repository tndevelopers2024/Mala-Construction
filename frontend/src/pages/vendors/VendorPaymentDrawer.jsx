import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import Drawer from '../../components/drawers/Drawer';
import Button from '../../components/common/Button';
import DatePickerInput from '../../components/ui/DatePickerInput';
import FormField from '../../components/forms/FormField';
import { useCreateVendorPayment } from '../../hooks/useVendors';
import { useToast } from '../../contexts/ToastContext';

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Record a payment to a vendor for one project.
 * `preset` = { vendorId, siteId, amount? } — fields given there are locked in.
 */
export default function VendorPaymentDrawer({ isOpen, onClose, preset, vendors = [], sites = [], lockSite }) {
  const toast = useToast();
  const create = useCreateVendorPayment();
  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm();

  useEffect(() => {
    if (isOpen) {
      reset({
        vendor: preset?.vendorId || '',
        site: preset?.siteId || lockSite || '',
        amount: preset?.amount > 0 ? preset.amount : '',
        date: todayLocal(),
        paymentMethod: 'cash',
        reference: '',
        notes: '',
      });
    }
  }, [isOpen, preset, lockSite, reset]);

  const onSubmit = async (values) => {
    try {
      await create.mutateAsync({ ...values, amount: Number(values.amount), date: values.date || todayLocal() });
      toast.success('Payment recorded.');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.details?.[0]?.message || 'Could not record payment.');
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="Record vendor payment"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
          <Button onClick={handleSubmit(onSubmit)} isLoading={isSubmitting}>Save payment</Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
        <FormField label="Vendor" required error={errors.vendor?.message}>
          <select className="form-select" disabled={!!preset?.vendorId} {...register('vendor', { required: 'Select a vendor' })}>
            <option value="">Select vendor…</option>
            {vendors.map((v) => <option key={v._id} value={v._id}>{v.name}{v.category ? ` · ${v.category}` : ''}</option>)}
          </select>
        </FormField>
        <FormField label="Project site" required error={errors.site?.message} hint="The payment is counted against this project">
          <select className="form-select" disabled={!!preset?.siteId || !!lockSite} {...register('site', { required: 'Select a project' })}>
            <option value="">Select project…</option>
            {sites.map((s) => <option key={s._id} value={s._id}>{s.name} ({s.code})</option>)}
          </select>
        </FormField>
        <FormField label="Amount paid (₹)" required error={errors.amount?.message}>
          <input type="number" min="0" step="any" className="form-input" {...register('amount', { required: 'Enter the amount', min: { value: 0.01, message: 'Must be greater than 0' } })} />
        </FormField>
        <FormField label="Payment date" required>
          <DatePickerInput value={watch('date')} onChange={(v) => setValue('date', v || todayLocal())} />
        </FormField>
        <FormField label="Payment method">
          <select className="form-select" {...register('paymentMethod')}>
            <option value="cash">Cash</option><option value="bankTransfer">Bank Transfer</option>
            <option value="upi">UPI</option><option value="cheque">Cheque</option><option value="card">Card</option>
          </select>
        </FormField>
        <FormField label="Reference / cheque no."><input className="form-input" {...register('reference')} /></FormField>
        <FormField label="Notes"><input className="form-input" {...register('notes')} /></FormField>
      </form>
    </Drawer>
  );
}
