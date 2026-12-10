import { useEffect, useRef, useState } from 'react';
import { ImagePlus, X as XIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import Drawer from '../../components/drawers/Drawer';
import Button from '../../components/common/Button';
import DatePickerInput from '../../components/ui/DatePickerInput';
import FormField from '../../components/forms/FormField';
import CountrySelect from '../../components/forms/CountrySelect';
import PhoneField, { validatePhone } from '../../components/forms/PhoneInput';
import { Controller } from 'react-hook-form';
import { useCreateSite, useUpdateSite } from '../../hooks/useSites';
import { useToast } from '../../contexts/ToastContext';

const DEFAULTS = {
  name: '',
  code: '',
  address: '',
  state: '',
  country: 'India',
  startDate: '',
  projectValue: '',
  contactNumber: '',
  description: '',
};

export default function SiteFormModal({ isOpen, onClose, site }) {
  const isEditMode = !!site;
  const createSite = useCreateSite();
  const updateSite = useUpdateSite();
  const toast = useToast();
  const fileRef = useRef(null);
  const [imageFile, setImageFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [removeImage, setRemoveImage] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({ defaultValues: DEFAULTS });

  useEffect(() => {
    if (isOpen) {
      reset(
        site
          ? { ...DEFAULTS, ...site, startDate: site.startDate ? site.startDate.slice(0, 10) : '' }
          : DEFAULTS
      );
      setImageFile(null);
      setRemoveImage(false);
      setPreview(site?.image?.url || '');
    }
  }, [isOpen, site, reset]);

  const pickImage = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast.error('Image must be under 5 MB.'); return; }
    setImageFile(f);
    setRemoveImage(false);
    setPreview(URL.createObjectURL(f));
  };
  const clearImage = () => {
    setImageFile(null);
    setPreview('');
    setRemoveImage(!!site?.image?.url);
    if (fileRef.current) fileRef.current.value = '';
  };

  const onSubmit = async (values) => {
    try {
      values = { ...values, imageFile, removeImage };
      if (isEditMode) {
        await updateSite.mutateAsync({ id: site._id, payload: values });
        toast.success('Site updated.');
      } else {
        await createSite.mutateAsync(values);
        toast.success('Site created.');
      }
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Something went wrong.');
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={isEditMode ? 'Edit Site' : 'New Site'}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button onClick={handleSubmit(onSubmit)} isLoading={isSubmitting}>
            {isEditMode ? 'Save changes' : 'Create site'}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
        <div className="site-upload">
          {preview ? (
            <div className="site-upload__preview">
              <img src={preview} alt="Site" />
              <button type="button" className="site-upload__clear" onClick={clearImage} aria-label="Remove photo"><XIcon size={14} /></button>
              <button type="button" className="site-upload__change" onClick={() => fileRef.current?.click()}>Change photo</button>
            </div>
          ) : (
            <button type="button" className="site-upload__drop" onClick={() => fileRef.current?.click()}>
              <ImagePlus size={22} />
              <strong>Upload site photo</strong>
              <span>JPG, PNG or WebP · up to 5 MB</span>
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pickImage} />
        </div>

        <FormField label="Site name" required error={errors.name?.message}>
          <input className="form-input" {...register('name', { required: 'Site name is required' })} />
        </FormField>

        <FormField label="Site code" required error={errors.code?.message} hint="Short unique identifier, e.g. MUM-01">
          <input className="form-input" {...register('code', { required: 'Site code is required' })} />
        </FormField>

        <FormField label="Address" error={errors.address?.message}>
          <input className="form-input" {...register('address')} />
        </FormField>

        <FormField label="State" error={errors.state?.message}>
          <input className="form-input" {...register('state')} />
        </FormField>

        <FormField label="Country" error={errors.country?.message}>
          <Controller
            control={control}
            name="country"
            render={({ field }) => <CountrySelect value={field.value} onChange={field.onChange} />}
          />
        </FormField>

        <FormField label="Start date" error={errors.startDate?.message}>
          <DatePickerInput id="site-start-date" value={watch('startDate')} onChange={(value) => setValue('startDate', value)} placeholder="Start date" />
        </FormField>

        <FormField label="Project value (₹)" error={errors.projectValue?.message} hint="Total contract value — used to calculate profit on the project dashboard">
          <input type="number" min="0" step="any" className="form-input" {...register('projectValue')} />
        </FormField>

        <FormField label="Contact number" error={errors.contactNumber?.message}>
          <Controller
            control={control}
            name="contactNumber"
            rules={{ validate: (v) => !v || validatePhone(v) || 'Invalid phone number' }}
            render={({ field }) => <PhoneField value={field.value} onChange={field.onChange} />}
          />
        </FormField>

        {isEditMode && (
          <FormField label="Site Status" required error={errors.status?.message}>
            <select className="form-select" {...register('status', { required: 'Status is required' })}>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </FormField>
        )}

        <FormField label="Description" error={errors.description?.message}>
          <textarea className="form-textarea" {...register('description')} />
        </FormField>
      </form>
    </Drawer>
  );
}
