import { Fragment, useMemo, useState } from 'react';
import {
  Plus, Pencil, Trash2, Search, Store, Wallet, ChevronLeft, ChevronRight, Calendar, Download, Printer,
  Inbox, ShoppingCart, ChevronDown, ChevronUp, X,
} from 'lucide-react';
import Button from '../../components/common/Button';
import Card from '../../components/ui/Card';
import Drawer from '../../components/drawers/Drawer';
import DatePickerInput from '../../components/ui/DatePickerInput';
import ConfirmDialog from '../../components/modals/ConfirmDialog';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { useSiteScope } from '../../hooks/useSiteScope';
import { useLookups } from '../../hooks/useLookups';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useToast } from '../../contexts/ToastContext';
import {
  useVendors, useVendorDetail, useVendorWeeklyStatement, useDeleteVendor, useDeleteVendorPayment,
} from '../../hooks/useVendors';
import { formatCurrency, formatDate } from '../../utils/format';
import VendorFormDrawer from './VendorFormDrawer';
import VendorPaymentDrawer from './VendorPaymentDrawer';
import MaterialFormModal from '../materials/MaterialFormModal';
import '../../styles/operational-page.css';
import './Vendors.css';

const METHOD = { cash: 'Cash', bankTransfer: 'Bank transfer', upi: 'UPI', cheque: 'Cheque', card: 'Card' };

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function shiftDate(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const n = new Date(y, m - 1, d + days);
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

const dayLabel = (key) => new Date(`${key}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });

const Due = ({ value }) => (
  <strong className={value > 0 ? 'vd-due' : 'vd-clear'}>{value > 0 ? formatCurrency(value) : value < 0 ? `${formatCurrency(-value)} advance` : 'Settled'}</strong>
);

export default function Vendors() {
  const toast = useToast();
  const [tab, setTab] = useState('vendors'); // 'vendors' | 'weekly'
  const [siteFilter, setSiteFilter] = useState('');
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search);
  const { isSuperAdmin, siteId } = useSiteScope(siteFilter || undefined);
  const scopeSite = isSuperAdmin ? siteFilter || undefined : siteId;
  const { activeSites } = useLookups(scopeSite);
  const sites = activeSites.data || [];

  const vendorsQuery = useVendors({ siteId: scopeSite, search: debounced || undefined });
  const vendors = vendorsQuery.data?.items || [];
  const summary = vendorsQuery.data?.summary || { purchased: 0, paid: 0, due: 0 };

  // drawers / dialogs
  const [formVendor, setFormVendor] = useState(undefined); // undefined=closed, null=new, obj=edit
  const [detailId, setDetailId] = useState(null);
  const [payPreset, setPayPreset] = useState(null); // null=closed
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [purchase, setPurchase] = useState(null); // null=closed, { vendor?, siteId? }
  const [collapsed, setCollapsed] = useState(() => new Set()); // weekly rows whose items are hidden
  const deleteVendor = useDeleteVendor();
  const deletePayment = useDeleteVendorPayment();

  // weekly
  const [weekDate, setWeekDate] = useState(todayLocal);
  const weekly = useVendorWeeklyStatement({ siteId: scopeSite, date: weekDate }, tab === 'weekly');
  const week = weekly.data;

  const detail = useVendorDetail(detailId, { siteId: scopeSite });

  const openPay = (preset = {}) => setPayPreset(preset);
  const openPurchase = (p = {}) => setPurchase(p);
  const rowKey = (r) => `${r.vendor._id}_${r.site._id}`;
  const toggleRow = (k) => setCollapsed((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const handleDelete = async () => {
    try {
      await deleteVendor.mutateAsync(confirmDelete._id);
      toast.success('Vendor deleted.');
      setConfirmDelete(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete vendor.');
      setConfirmDelete(null);
    }
  };

  const removePayment = async (id) => {
    try {
      await deletePayment.mutateAsync(id);
      toast.success('Payment removed.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not remove payment.');
    }
  };

  const exportWeekCSV = () => {
    if (!week?.items?.length) return toast.error('Nothing to export for this week.');
    const head = ['Project', 'Vendor', 'Supplies', 'Opening due', 'Bought this week', 'Paid this week', 'Due now'];
    const rows = week.items.map((r) => [`"${r.site.name}"`, `"${r.vendor.name}"`, `"${r.vendor.category || ''}"`, r.openingDue, r.purchasedThisWeek, r.paidThisWeek, r.closingDue]);
    rows.push(['"TOTAL"', '', '', week.totals.openingDue, week.totals.purchasedThisWeek, week.totals.paidThisWeek, week.totals.closingDue]);
    rows.push([]);
    rows.push(['Project', 'Vendor', 'Date', 'Item', 'Qty', 'Bill no.', 'Amount']);
    week.items.forEach((r) => r.purchases.forEach((p) => rows.push([`"${r.site.name}"`, `"${r.vendor.name}"`, p.date, `"${p.item}"`, `"${p.quantity} ${p.unit}"`, `"${p.invoiceNumber || ''}"`, p.amount])));
    const csv = [head.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `Vendor_Payments_${week.weekStart}_to_${week.weekEnd}.csv`;
    a.click();
  };

  const printWeek = () => {
    if (!week?.items?.length) return toast.error('Nothing to print for this week.');
    const w = window.open('', '_blank');
    if (!w) return;
    const body = week.items.map((r) => `<tr><td>${r.site.name}</td><td>${r.vendor.name}<br><small>${r.vendor.category || ''}</small></td><td class="r">₹${r.openingDue}</td><td class="r">₹${r.purchasedThisWeek}</td><td class="r">₹${r.paidThisWeek}</td><td class="r"><b>₹${r.closingDue}</b></td></tr>${r.purchases.map((p) => `<tr class="it"><td></td><td colspan="2">${dayLabel(p.date)} — ${p.item} (${p.quantity} ${p.unit})</td><td class="r">₹${p.amount}</td><td colspan="2"></td></tr>`).join('')}`).join('');
    w.document.write(`<html><head><title>Vendor payments</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#1e293b}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}.r{text-align:right}.it td{font-size:11px;color:#475569;border-top:0}</style></head><body><h1>Weekly vendor payments</h1><p>${formatDate(week.weekStart)} – ${formatDate(week.weekEnd)} (Sunday to Saturday)</p><table><thead><tr><th>Project</th><th>Vendor</th><th>Opening due</th><th>Bought this week</th><th>Paid this week</th><th>Due now</th></tr></thead><tbody>${body}<tr><td colspan="2"><b>Total</b></td><td class="r">₹${week.totals.openingDue}</td><td class="r">₹${week.totals.purchasedThisWeek}</td><td class="r">₹${week.totals.paidThisWeek}</td><td class="r"><b>₹${week.totals.closingDue}</b></td></tr></tbody></table></body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 250);
  };

  const siteSelect = isSuperAdmin && (
    <select className="form-select vd-select" value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)} aria-label="Project">
      <option value="">All projects</option>
      {sites.map((s) => <option key={s._id} value={s._id}>{s.name} ({s.code})</option>)}
    </select>
  );

  const weeklyTotals = useMemo(() => week?.totals || { openingDue: 0, purchasedThisWeek: 0, paidThisWeek: 0, closingDue: 0 }, [week]);

  return (
    <div className="vd-page">
      <header className="vd-head">
        <div>
          <h1>Vendors</h1>
          <p>Log what you buy from each vendor day by day — paint on Monday, tiles on Tuesday, taps on Wednesday — and settle up with them every Saturday.</p>
        </div>
        <div className="vd-head__actions">
          <Button onClick={() => openPurchase({ siteId: scopeSite })}><ShoppingCart size={16} /> Add purchase</Button>
          <Button variant="secondary" onClick={() => openPay({})}><Wallet size={16} /> Record payment</Button>
          <Button variant="secondary" onClick={() => setFormVendor(null)}><Plus size={16} /> Add vendor</Button>
        </div>
      </header>

      <div className="vd-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'vendors'} className={tab === 'vendors' ? 'is-on' : ''} onClick={() => setTab('vendors')}><Store size={16} /> All vendors</button>
        <button type="button" role="tab" aria-selected={tab === 'weekly'} className={tab === 'weekly' ? 'is-on' : ''} onClick={() => setTab('weekly')}><Calendar size={16} /> Weekly payments</button>
      </div>

      {tab === 'vendors' && (
        <>
          <div className="vd-kpis">
            <Card className="vd-kpi"><span>Total purchased</span><strong>{formatCurrency(summary.purchased)}</strong></Card>
            <Card className="vd-kpi"><span>Paid so far</span><strong>{formatCurrency(summary.paid)}</strong></Card>
            <Card className="vd-kpi vd-kpi--due"><span>Balance to pay</span><strong>{formatCurrency(summary.due)}</strong></Card>
          </div>

          <div className="vd-toolbar">
            <div className="vd-search"><Search size={16} /><input type="search" placeholder="Search vendor or what they supply…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            {siteSelect}
          </div>

          <Card style={{ padding: 0 }}>
            {vendorsQuery.isLoading ? <TableSkeleton rows={6} columns={7} /> : vendors.length === 0 ? (
              <div className="vd-empty"><Inbox size={36} /><strong>No vendors yet</strong><span>Add a vendor, or just type a supplier name when you log a material — it appears here automatically.</span></div>
            ) : (
              <div className="worker-payments-card__table-wrapper">
                <table className="worker-payments-card__table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Vendor</th><th>Supplies</th><th>Contact</th>
                      <th style={{ textAlign: 'right' }}>Purchased</th><th style={{ textAlign: 'right' }}>Paid</th>
                      <th style={{ textAlign: 'right' }}>Balance</th><th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendors.map((v) => (
                      <tr key={v._id} className="vd-row" onClick={() => setDetailId(v._id)}>
                        <td><strong>{v.name}</strong><div className="vd-sub">{v.siteCount} project{v.siteCount === 1 ? '' : 's'}</div></td>
                        <td>{v.category ? <span className="vd-chip">{v.category}</span> : <span className="vd-sub">—</span>}</td>
                        <td className="vd-sub">{v.contactNumber || '—'}</td>
                        <td style={{ textAlign: 'right' }}>{formatCurrency(v.totalPurchased)}</td>
                        <td style={{ textAlign: 'right' }}>{formatCurrency(v.totalPaid)}</td>
                        <td style={{ textAlign: 'right' }}><Due value={v.balanceDue} /></td>
                        <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                          <div className="vd-actions">
                            <button type="button" className="vd-btn" onClick={() => openPurchase({ vendor: v.name, siteId: scopeSite })}><ShoppingCart size={14} /> Buy</button>
                            <button type="button" className="vd-btn vd-btn--pay" onClick={() => openPay({ vendorId: v._id, amount: v.balanceDue, siteId: scopeSite })}><Wallet size={14} /> Pay</button>
                            <button type="button" className="vd-icon" title="Edit" onClick={() => setFormVendor(v)}><Pencil size={15} /></button>
                            <button type="button" className="vd-icon vd-icon--danger" title="Delete" onClick={() => setConfirmDelete(v)}><Trash2 size={15} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {tab === 'weekly' && (
        <>
          <div className="vd-toolbar">
            <button type="button" className="vd-btn" onClick={() => setWeekDate((d) => shiftDate(d, -7))}><ChevronLeft size={14} /> Prev week</button>
            <DatePickerInput value={weekDate} onChange={(v) => setWeekDate(v || todayLocal())} />
            <button type="button" className="vd-btn" onClick={() => setWeekDate((d) => shiftDate(d, 7))}>Next week <ChevronRight size={14} /></button>
            <button type="button" className="vd-btn" onClick={() => setWeekDate(todayLocal())}>This week</button>
            {siteSelect}
            <div className="vd-toolbar__end">
              <Button variant="secondary" onClick={() => openPurchase({ siteId: scopeSite })}><ShoppingCart size={14} /> Add purchase</Button>
              <Button variant="secondary" onClick={exportWeekCSV}><Download size={14} /> CSV</Button>
              <Button variant="secondary" onClick={printWeek}><Printer size={14} /> Print</Button>
            </div>
          </div>

          <p className="vd-weekline">
            Week: <strong>{week ? `${formatDate(week.weekStart)} – ${formatDate(week.weekEnd)}` : '—'}</strong> (Sunday to Saturday).
            Each vendor row lists what was bought on which day; “Due now” is what is still unpaid as of Saturday — pay it from the row.
          </p>

          <div className="vd-kpis vd-kpis--4">
            <Card className="vd-kpi"><span>Brought forward</span><strong>{formatCurrency(weeklyTotals.openingDue)}</strong></Card>
            <Card className="vd-kpi"><span>Bought this week</span><strong>{formatCurrency(weeklyTotals.purchasedThisWeek)}</strong></Card>
            <Card className="vd-kpi"><span>Paid this week</span><strong>{formatCurrency(weeklyTotals.paidThisWeek)}</strong></Card>
            <Card className="vd-kpi vd-kpi--due"><span>To pay now</span><strong>{formatCurrency(weeklyTotals.closingDue)}</strong></Card>
          </div>

          <Card style={{ padding: 0 }}>
            {weekly.isLoading ? <TableSkeleton rows={5} columns={7} /> : !week || week.items.length === 0 ? (
              <div className="vd-empty"><Inbox size={36} /><strong>No vendor activity for this week</strong><span>Purchases are picked up from Materials; payments from “Record payment”.</span></div>
            ) : (
              <div className="worker-payments-card__table-wrapper">
                <table className="worker-payments-card__table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Project</th><th>Vendor</th>
                      <th style={{ textAlign: 'right' }}>Brought fwd</th><th style={{ textAlign: 'right' }}>Bought</th>
                      <th style={{ textAlign: 'right' }}>Paid</th><th style={{ textAlign: 'right' }}>Due now</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {week.items.map((r) => {
                      const k = rowKey(r);
                      const open = !collapsed.has(k);
                      return (
                        <Fragment key={k}>
                          <tr className="vd-row vd-row--group" onClick={() => toggleRow(k)}>
                            <td><strong>{r.site.name}</strong></td>
                            <td>
                              <span className="vd-toggle">{open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
                              <strong>{r.vendor.name}</strong>
                              <div className="vd-sub">{r.vendor.category ? `${r.vendor.category} · ` : ''}{r.purchases.length} item{r.purchases.length === 1 ? '' : 's'} this week</div>
                            </td>
                            <td style={{ textAlign: 'right' }}>{formatCurrency(r.openingDue)}</td>
                            <td style={{ textAlign: 'right' }}>{formatCurrency(r.purchasedThisWeek)}</td>
                            <td style={{ textAlign: 'right' }}>{formatCurrency(r.paidThisWeek)}</td>
                            <td style={{ textAlign: 'right' }}><Due value={r.closingDue} /></td>
                            <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                              <div className="vd-actions">
                                <button type="button" className="vd-btn" title="Add a purchase from this vendor" onClick={() => openPurchase({ vendor: r.vendor.name, siteId: r.site._id })}><ShoppingCart size={14} /></button>
                                {r.closingDue > 0 && (
                                  <button type="button" className="vd-btn vd-btn--pay" onClick={() => openPay({ vendorId: r.vendor._id, siteId: r.site._id, amount: r.closingDue })}><Wallet size={14} /> Pay</button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {open && r.openingDue !== 0 && (
                            <tr className="vd-item"><td /><td colSpan={6} className="vd-sub">Brought forward from earlier weeks: {formatCurrency(r.openingDue)}</td></tr>
                          )}
                          {open && r.purchases.map((p) => (
                            <tr key={p._id} className="vd-item">
                              <td />
                              <td colSpan={2}><span className="vd-day">{dayLabel(p.date)}</span> {p.item} <span className="vd-sub">· {p.quantity} {p.unit}{p.invoiceNumber && p.invoiceNumber !== 'N/A' ? ` · Bill ${p.invoiceNumber}` : ''}</span></td>
                              <td style={{ textAlign: 'right' }}>{formatCurrency(p.amount)}</td>
                              <td colSpan={3} />
                            </tr>
                          ))}
                          {open && r.payments.map((p) => (
                            <tr key={p._id} className="vd-item vd-item--paid">
                              <td />
                              <td colSpan={3}><span className="vd-day">{dayLabel(p.date)}</span> Payment made</td>
                              <td style={{ textAlign: 'right' }}>−{formatCurrency(p.amount)}</td>
                              <td colSpan={2} />
                            </tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2}><strong>Total</strong></td>
                      <td style={{ textAlign: 'right' }}><strong>{formatCurrency(weeklyTotals.openingDue)}</strong></td>
                      <td style={{ textAlign: 'right' }}><strong>{formatCurrency(weeklyTotals.purchasedThisWeek)}</strong></td>
                      <td style={{ textAlign: 'right' }}><strong>{formatCurrency(weeklyTotals.paidThisWeek)}</strong></td>
                      <td style={{ textAlign: 'right' }}><strong>{formatCurrency(weeklyTotals.closingDue)}</strong></td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Vendor ledger */}
      <Drawer
        isOpen={!!detailId}
        onClose={() => setDetailId(null)}
        title={detail.data?.vendor?.name || 'Vendor'}
        size="lg"
        footer={detail.data && (
          <>
            <Button variant="secondary" onClick={() => setDetailId(null)}>Close</Button>
            <Button variant="secondary" onClick={() => openPurchase({ vendor: detail.data.vendor.name, siteId: scopeSite })}><ShoppingCart size={16} /> Add purchase</Button>
            <Button onClick={() => openPay({ vendorId: detailId, amount: detail.data.totals.balanceDue })}><Wallet size={16} /> Record payment</Button>
          </>
        )}
      >
        {detail.isLoading || !detail.data ? <TableSkeleton rows={4} columns={4} /> : (
          <div className="vd-detail">
            <div className="vd-detail__top">
              {detail.data.vendor.category && <span className="vd-chip">{detail.data.vendor.category}</span>}
              <span>{[detail.data.vendor.contactNumber, detail.data.vendor.gstNumber && `GST ${detail.data.vendor.gstNumber}`, detail.data.vendor.address].filter(Boolean).join(' · ')}</span>
            </div>
            <div className="vd-kpis">
              <Card className="vd-kpi"><span>Purchased</span><strong>{formatCurrency(detail.data.totals.purchased)}</strong></Card>
              <Card className="vd-kpi"><span>Paid</span><strong>{formatCurrency(detail.data.totals.paid)}</strong></Card>
              <Card className="vd-kpi vd-kpi--due"><span>Balance</span><strong>{formatCurrency(detail.data.totals.balanceDue)}</strong></Card>
            </div>

            <h4>By project</h4>
            <table className="worker-payments-card__table" style={{ width: '100%' }}>
              <thead><tr><th>Project</th><th style={{ textAlign: 'right' }}>Purchased</th><th style={{ textAlign: 'right' }}>Paid</th><th style={{ textAlign: 'right' }}>Balance</th><th /></tr></thead>
              <tbody>
                {detail.data.sites.map((s) => (
                  <tr key={s.site._id}>
                    <td>{s.site.name}</td>
                    <td style={{ textAlign: 'right' }}>{formatCurrency(s.purchased)}</td>
                    <td style={{ textAlign: 'right' }}>{formatCurrency(s.paid)}</td>
                    <td style={{ textAlign: 'right' }}><Due value={s.balanceDue} /></td>
                    <td style={{ textAlign: 'right' }}>
                      <button type="button" className="vd-btn vd-btn--pay" onClick={() => openPay({ vendorId: detailId, siteId: s.site._id, amount: s.balanceDue })}>Pay</button>
                    </td>
                  </tr>
                ))}
                {detail.data.sites.length === 0 && <tr><td colSpan={5} className="vd-sub">No purchases yet.</td></tr>}
              </tbody>
            </table>

            <h4>Purchases ({detail.data.purchases.length})</h4>
            <table className="worker-payments-card__table" style={{ width: '100%' }}>
              <thead><tr><th>Date</th><th>Project</th><th>Item</th><th>Invoice</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
              <tbody>
                {detail.data.purchases.map((m) => (
                  <tr key={m._id}><td>{formatDate(m.date)}</td><td>{m.site?.name}</td><td>{m.materialName} <span className="vd-sub">· {m.quantity} {m.unit}</span></td><td className="vd-sub">{m.invoiceNumber}</td><td style={{ textAlign: 'right' }}>{formatCurrency(m.totalAmount)}</td></tr>
                ))}
                {detail.data.purchases.length === 0 && <tr><td colSpan={5} className="vd-sub">No purchases yet.</td></tr>}
              </tbody>
            </table>

            <h4>Payments made ({detail.data.payments.length})</h4>
            <table className="worker-payments-card__table" style={{ width: '100%' }}>
              <thead><tr><th>Date</th><th>Project</th><th>Method</th><th>Reference</th><th style={{ textAlign: 'right' }}>Amount</th><th /></tr></thead>
              <tbody>
                {detail.data.payments.map((p) => (
                  <tr key={p._id}>
                    <td>{formatDate(p.date)}</td><td>{p.site?.name}</td><td>{METHOD[p.paymentMethod] || p.paymentMethod}</td><td className="vd-sub">{p.reference || '—'}</td>
                    <td style={{ textAlign: 'right' }}>{formatCurrency(p.amount)}</td>
                    <td style={{ textAlign: 'right' }}><button type="button" className="vd-icon vd-icon--danger" title="Remove payment" onClick={() => removePayment(p._id)}><X size={14} /></button></td>
                  </tr>
                ))}
                {detail.data.payments.length === 0 && <tr><td colSpan={6} className="vd-sub">No payments yet.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Drawer>

      <MaterialFormModal
        isOpen={purchase !== null}
        onClose={() => setPurchase(null)}
        defaultVendor={purchase?.vendor}
        defaultSiteId={purchase?.siteId}
      />
      <VendorFormDrawer isOpen={formVendor !== undefined} vendor={formVendor || undefined} onClose={() => setFormVendor(undefined)} />
      <VendorPaymentDrawer
        isOpen={payPreset !== null}
        preset={payPreset}
        vendors={vendors}
        sites={sites}
        lockSite={isSuperAdmin ? undefined : siteId}
        onClose={() => setPayPreset(null)}
      />
      <ConfirmDialog
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={handleDelete}
        isLoading={deleteVendor.isPending}
        title="Delete vendor?"
        message={`Delete "${confirmDelete?.name}"? Vendors with purchases or payments can't be deleted.`}
        confirmLabel="Delete"
        isDestructive
      />
    </div>
  );
}
