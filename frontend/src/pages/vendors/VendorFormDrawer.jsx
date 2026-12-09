import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import Drawer from '../../components/drawers/Drawer';
import Button from '../../components/common/Button';
import FormField from '../../components/forms/FormField';
import { useCreateVendor, useUpdateVendor } from '../../hooks/useVendors';
import { useToast } from '../../contexts/ToastContext';

export const VENDOR_CATEGORIES = [
  'Cement & Concrete', 'Steel & Iron', 'Bricks & Blocks', 'Sand & Aggregates', 'Tiles & Flooring',
  'Paint', 'Plumbing & Sanitary', 'Electrical', 'Wood & Doors', 'Glass & Aluminium', 'Hardware & Fittings',
  'Roofing', 'Equipment Rental', 'Other',
];

const DEFAULTS = { name: '', category: '', contactNumber: '', email: '', gstNumber: '', address: '', notes: '' };

export default function VendorFormDrawer({ isOpen, onClose, vendor }) {
  const isEdit = !!vendor;
  const toast = useToast();
  const create = useCreateVendor();
  const update = useUpdateVendor();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ defaultValues: DEFAULTS });

  useEffect(() => {
    if (isOpen) reset(vendor ? { ...DEFAULTS, ...vendor } : DEFAULTS);
  }, [isOpen, vendor, reset]);

  const onSubmit = async (values) => {
    try {
      const payload = Object.fromEntries(Object.entries(values).filter(([k]) => k in DEFAULTS));
      if (isEdit) await update.mutateAsync({ id: vendor._id, payload });
      else await create.mutateAsync(payload);
      toast.success(isEdit ? 'Vendor updated.' : 'Vendor added.');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save vendor.');
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? 'Edit Vendor' : 'Add Vendor'}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
          <Button onClick={handleSubmit(onSubmit)} isLoading={isSubmitting}>{isEdit ? 'Save changes' : 'Add vendor'}</Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
        <FormField label="Vendor / shop name" required error={errors.name?.message}>
          <input className="form-input" {...register('name', { required: 'Vendor name is required' })} />
        </FormField>
        <FormField label="What they supply" hint="e.g. Tiles, Paint, Plumbing fittings">
          <input className="form-input" list="vendor-categories" {...register('category')} />
          <datalist id="vendor-categories">{VENDOR_CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
        </FormField>
        <FormField label="Contact number"><input className="form-input" {...register('contactNumber')} /></FormField>
        <FormField label="Email" error={errors.email?.message}><input type="email" className="form-input" {...register('email')} /></FormField>
        <FormField label="GST number"><input className="form-input" {...register('gstNumber')} /></FormField>
        <FormField label="Address"><input className="form-input" {...register('address')} /></FormField>
        <FormField label="Notes"><textarea className="form-textarea" {...register('notes')} /></FormField>
      </form>
    </Drawer>
  );
}
