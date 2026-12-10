import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import Drawer from '../../components/drawers/Drawer';
import Button from '../../components/common/Button';
import DatePickerInput from '../../components/ui/DatePickerInput';
import FormField from '../../components/forms/FormField';
import { useAddCustomerPayment } from '../../hooks/useSites';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency } from '../../utils/format';

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const STAGES = { advance: 'Advance', installment: 'Instalment', milestone: 'Milestone', final: 'Final settlement', other: 'Other' };

/** Log money received from a customer for this project (amount or % of project value). */
export default function CustomerPaymentDrawer({ isOpen, onClose, siteId, projectValue = 0, customers = [], presetCustomer }) {
  const toast = useToast();
  const add = useAddCustomerPayment(siteId);
  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm();

  useEffect(() => {
    if (isOpen) {
      reset({
        customerName: presetCustomer?.name || (customers.length === 1 ? customers[0].name : ''),
        unit: presetCustomer?.unit || '',
        stage: customers.length ? 'installment' : 'advance',
        mode: 'amount', amount: '', percentage: '',
        date: todayLocal(), paymentMethod: 'bankTransfer', reference: '', notes: '',
      });
    }
  }, [isOpen, presetCustomer, customers, reset]);

  const mode = watch('mode');
  const pct = Number(watch('percentage')) || 0;
  const derived = useMemo(() => (projectValue > 0 && pct > 0 ? Math.round((projectValue * pct) / 100) : 0), [projectValue, pct]);
  const amt = Number(watch('amount')) || 0;
  const asPct = projectValue > 0 && amt > 0 ? ((amt / projectValue) * 100).toFixed(1) : null;

  const onSubmit = async (v) => {
    try {
      const payload = {
        customerName: v.customerName, unit: v.unit, stage: v.stage, date: v.date || todayLocal(),
        paymentMethod: v.paymentMethod, reference: v.reference, notes: v.notes,
        ...(v.mode === 'percentage' ? { percentage: Number(v.percentage) } : { amount: Number(v.amount) }),
      };
      await add.mutateAsync(payload);
      toast.success('Customer payment logged.');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.details?.[0]?.message || 'Could not log payment.');
    }
  };

  return (
    <Drawer
      isOpen={isOpen} onClose={onClose} title="Log customer payment" size="md"
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
        <Button onClick={handleSubmit(onSubmit)} isLoading={isSubmitting}>Save payment</Button>
      </>}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
        <FormField label="Customer name" required error={errors.customerName?.message}>
          <input className="form-input" list="cust-names" placeholder="e.g. Mr. Ramesh" {...register('customerName', { required: 'Enter the customer name' })} />
          <datalist id="cust-names">{customers.map((c) => <option key={`${c.name}|${c.unit}`} value={c.name} />)}</datalist>
        </FormField>
        <FormField label="Flat / unit (optional)" hint="Use when one project has several customers, e.g. an apartment block">
          <input className="form-input" placeholder="e.g. Flat 2B" {...register('unit')} />
        </FormField>
        <FormField label="Payment type">
          <select className="form-select" {...register('stage')}>
            {Object.entries(STAGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </FormField>

        <div className="cp-mode" role="group" aria-label="Enter payment as">
          <label className={mode === 'amount' ? 'is-on' : ''}><input type="radio" value="amount" {...register('mode')} /> Amount (₹)</label>
          <label className={mode === 'percentage' ? 'is-on' : ''}><input type="radio" value="percentage" {...register('mode')} /> % of project value</label>
        </div>
        {mode === 'percentage' ? (
          <FormField label="Percentage received (%)" required error={errors.percentage?.message}
            hint={projectValue > 0 ? (derived ? `= ${formatCurrency(derived)} of ${formatCurrency(projectValue)}` : `Project value ${formatCurrency(projectValue)}`) : 'Set the project value first to use percentages'}>
            <input type="number" min="0" max="100" step="any" className="form-input" placeholder="e.g. 10"
              {...register('percentage', { validate: (x) => mode !== 'percentage' || Number(x) > 0 || 'Enter a percentage' })} />
          </FormField>
        ) : (
          <FormField label="Amount received (₹)" required error={errors.amount?.message} hint={asPct ? `≈ ${asPct}% of project value` : undefined}>
            <input type="number" min="0" step="any" className="form-input"
              {...register('amount', { validate: (x) => mode !== 'amount' || Number(x) > 0 || 'Enter the amount' })} />
          </FormField>
        )}

        <FormField label="Date received" required>
          <DatePickerInput value={watch('date')} onChange={(v) => setValue('date', v || todayLocal())} />
        </FormField>
        <FormField label="Payment method">
          <select className="form-select" {...register('paymentMethod')}>
            <option value="bankTransfer">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option>
            <option value="cash">Cash</option><option value="card">Card</option>
          </select>
        </FormField>
        <FormField label="Reference / receipt no. (optional)"><input className="form-input" {...register('reference')} /></FormField>
        <FormField label="Notes (optional)"><textarea className="form-textarea" {...register('notes')} /></FormField>
      </form>
    </Drawer>
  );
}
