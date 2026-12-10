import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, Pencil, Check, X, TrendingUp, TrendingDown, Package, HardHat, Receipt, Wallet, Store,
  LayoutDashboard, CalendarRange, Download, Printer, Inbox, HandCoins, Plus, Trash2,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/common/Button';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useSiteFinancials, useUpdateSite, useDeleteCustomerPayment } from '../../hooks/useSites';
import CustomerPaymentDrawer, { STAGES } from './CustomerPaymentDrawer';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDate } from '../../utils/format';
import './ProjectDashboard.css';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'customer', label: 'Customer payments', icon: HandCoins },
  { id: 'vendors', label: 'Vendors', icon: Store },
  { id: 'materials', label: 'Materials', icon: Package },
  { id: 'labour', label: 'Labour', icon: HardHat },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'weekly', label: 'Weekly report', icon: CalendarRange },
];

const monthLabel = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};
const weekLabel = (start) => `${formatDate(start)} – ${formatDate(addDays(start, 6))}`;
const METHOD = { cash: 'Cash', bankTransfer: 'Bank transfer', upi: 'UPI', cheque: 'Cheque', card: 'Card' };

function Breakdown({ title, icon: Icon, rows, total, empty }) {
  return (
    <Card className="pd-panel">
      <div className="pd-panel__head"><h3><Icon size={16} /> {title}</h3><strong>{formatCurrency(total)}</strong></div>
      {rows.length === 0 ? <p className="pd-empty">{empty}</p> : (
        <ul className="pd-list">
          {rows.map((r) => (
            <li key={r.name}>
              <div className="pd-list__row">
                <span>{r.name} <small>· {r.count} entr{r.count === 1 ? 'y' : 'ies'} · {total ? Math.round((r.amount / total) * 100) : 0}%</small></span>
                <strong>{formatCurrency(r.amount)}</strong>
              </div>
              <div className="pd-bar"><span style={{ width: `${total ? (r.amount / total) * 100 : 0}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DataTable({ columns, rows, footer, empty }) {
  if (!rows.length) return <p className="pd-empty"><Inbox size={16} /> {empty}</p>;
  return (
    <div className="pd-table-wrap">
      <table className="pd-table">
        <thead><tr>{columns.map((c) => <th key={c.label} style={{ textAlign: c.right ? 'right' : 'left' }}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r._id || r.weekStart || r.month || r.name || i}>
              {columns.map((c) => <td key={c.label} style={{ textAlign: c.right ? 'right' : 'left' }}>{c.render(r)}</td>)}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot><tr>{footer.map((f, i) => <td key={i} style={{ textAlign: columns[i].right ? 'right' : 'left' }}>{f}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

export default function ProjectDashboard() {
  const { id } = useParams();
  const toast = useToast();
  const query = useSiteFinancials(id);
  const updateSite = useUpdateSite();
  const [tab, setTab] = useState('overview');
  const [editing, setEditing] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payPreset, setPayPreset] = useState(null);
  const delPayment = useDeleteCustomerPayment(id);
  const [valueInput, setValueInput] = useState('');
  const data = query.data;

  useEffect(() => { if (data) setValueInput(data.projectValue ? String(data.projectValue) : ''); }, [data]);

  const saveValue = async () => {
    const value = Number(valueInput);
    if (!Number.isFinite(value) || value < 0) return toast.error('Enter a valid project value.');
    try {
      await updateSite.mutateAsync({ id, payload: { projectValue: value } });
      setEditing(false);
      toast.success('Project value updated.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update project value.');
    }
  };

  if (query.isLoading) return <div className="pd-page"><CardSkeleton /></div>;
  if (query.isError || !data) {
    return (
      <div className="pd-page">
        <Link className="pd-back" to="/sites"><ArrowLeft size={16} /> All sites</Link>
        <p className="pd-empty">{query.error?.response?.data?.message || 'Unable to load this project.'}</p>
      </div>
    );
  }

  const fmt = formatCurrency;
  const { totals, labour, cash, site } = data;
  const hasValue = data.projectValue > 0;
  const inProfit = totals.profit >= 0;
  const collected = Math.min(100, totals.receivedPercent ?? 0);
  const hasReceipts = totals.received > 0;
  const openPay = (preset = null) => { setPayPreset(preset); setPayOpen(true); };
  const removePayment = async (p) => {
    if (!window.confirm(`Remove ${fmt(p.amount)} received from ${p.customerName}?`)) return;
    try { await delPayment.mutateAsync(p._id); toast.success('Payment removed.'); } catch (e) { toast.error(e.response?.data?.message || 'Could not remove payment.'); }
  };
  const share = (n) => (totals.totalSpent ? (n / totals.totalSpent) * 100 : 0);
  const recentWeeks = data.weekly.slice(-8);
  const maxWeek = Math.max(1, ...recentWeeks.map((w) => w.total));
  let running = 0;
  const weeklyWithCum = data.weekly.map((w) => { running += w.total; return { ...w, cumulative: running }; });

  const exportCSV = () => {
    const lines = [
      ['Project', `"${site.name}"`], ['Project value', data.projectValue], ['Materials', totals.materials], ['Labour', totals.labour],
      ['Other expenses', totals.otherExpenses], ['Total spent', totals.totalSpent], ['Received from customers', totals.received], ['Net profit (received - spent)', totals.profit], [],
      ['Date', 'Customer', 'Unit', 'Type', 'Amount'], ...data.customerPayments.map((p) => [`"${formatDate(p.date)}"`, `"${p.customerName}"`, `"${p.unit}"`, STAGES[p.stage] || p.stage, p.amount]), [],
      ['Week (Sun-Sat)', 'Materials', 'Labour', 'Expenses', 'Total'],
      ...data.weekly.map((w) => [`"${weekLabel(w.weekStart)}"`, w.materials, w.labour, w.expenses, w.total]), [],
      ['Vendor', 'Purchased', 'Paid', 'Due'], ...data.vendors.map((v) => [`"${v.name}"`, v.purchased, v.paid, v.due]), [],
      ['Date', 'Material', 'Vendor', 'Invoice', 'Amount'],
      ...data.materialItems.map((m) => [`"${formatDate(m.date)}"`, `"${m.material}"`, `"${m.vendor}"`, `"${m.invoiceNumber}"`, m.totalAmount]), [],
      ['Date', 'Expense', 'Category', 'Amount'],
      ...data.expenseItems.map((e) => [`"${formatDate(e.date)}"`, `"${e.title}"`, `"${e.category}"`, e.amount]),
    ];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.map((l) => l.join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `Project_Report_${site.code}.csv`;
    a.click();
  };

  return (
    <div className="pd-page">
      <Link className="pd-back" to="/sites"><ArrowLeft size={16} /> All sites</Link>

      <header className="pd-hero">
        <div>
          <span className="pd-code">{site.code}</span>
          <h1>{site.name}</h1>
          <p>{[site.address, site.city].filter(Boolean).join(', ') || 'Project profit & loss'}{site.startDate ? ` · Started ${formatDate(site.startDate)}` : ''}</p>
        </div>
        <div className="pd-hero__side">
          <div className="pd-value">
            <small>Project value</small>
            {editing ? (
              <div className="pd-value__edit">
                <input type="number" min="0" autoFocus placeholder="e.g. 20000000" value={valueInput} onChange={(e) => setValueInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveValue(); if (e.key === 'Escape') setEditing(false); }} />
                <Button onClick={saveValue} isLoading={updateSite.isPending}><Check size={16} /> Save</Button>
                <Button variant="secondary" onClick={() => { setEditing(false); setValueInput(data.projectValue ? String(data.projectValue) : ''); }}><X size={16} /></Button>
              </div>
            ) : (
              <div className="pd-value__show">
                <strong>{hasValue ? fmt(data.projectValue) : 'Not set'}</strong>
                <Button variant="secondary" onClick={() => setEditing(true)}><Pencil size={14} /> {hasValue ? 'Edit' : 'Set value'}</Button>
              </div>
            )}
          </div>
          <div className="pd-hero__btns">
            <Button variant="secondary" onClick={exportCSV}><Download size={14} /> Export report</Button>
            <Button variant="secondary" onClick={() => window.print()}><Printer size={14} /> Print</Button>
          </div>
        </div>
      </header>

      {/* Net profit — always visible */}
      <section className={`pd-profit ${hasReceipts ? (inProfit ? 'pd-profit--good' : 'pd-profit--bad') : ''}`}>
        <div className="pd-profit__main">
          <span>Net {inProfit ? 'profit' : 'loss'} so far</span>
          <strong>{hasReceipts || totals.totalSpent > 0 ? `${inProfit ? '' : '−'}${fmt(Math.abs(totals.profit))}` : '—'}</strong>
          <small>
            {hasReceipts
              ? <>{inProfit ? <TrendingUp size={14} /> : <TrendingDown size={14} />} {fmt(totals.received)} received from customers − {fmt(totals.totalSpent)} spent{totals.marginPercent != null ? ` · ${totals.marginPercent}% margin` : ''}</>
              : 'Log customer payments to see your net profit'}
          </small>
          {hasValue && <small className="pd-profit__alt">Expected profit once fully paid: <b>{fmt(totals.expectedProfit)}</b></small>}
        </div>
        <div className="pd-profit__meter">
          <div className="pd-meter"><span style={{ width: `${hasValue ? collected : 0}%` }} /></div>
          <small>{hasValue ? `${totals.receivedPercent}% of project value collected · ${fmt(totals.outstanding)} yet to receive` : 'Set the project value to track collection'}</small>
          <Button onClick={() => openPay()}><Plus size={15} /> Log customer payment</Button>
        </div>
      </section>

      <nav className="pd-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-on' : ''} onClick={() => setTab(t.id)}>
            <t.icon size={16} /> {t.label}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <>
          <section className="pd-split pd-split--3">
            <Card className="pd-tile pd-tile--good"><HandCoins size={18} /><span>Received from customers</span><strong>{fmt(totals.received)}</strong><small>{totals.receivedPercent != null ? `${totals.receivedPercent}% of project value` : `${data.customerPayments.length} payment(s)`}</small></Card>
            <Card className="pd-tile"><HandCoins size={18} /><span>Yet to receive</span><strong>{hasValue ? fmt(totals.outstanding) : '—'}</strong><small>{hasValue ? `of ${fmt(data.projectValue)} project value` : 'Set project value'}</small></Card>
            <Card className="pd-tile"><Wallet size={18} /><span>Total spent</span><strong>{fmt(totals.totalSpent)}</strong><small>{hasReceipts ? `${Math.round((totals.totalSpent / totals.received) * 100)}% of money received` : 'materials + labour + expenses'}</small></Card>
          </section>
          <section className="pd-split">
            <Card className="pd-tile"><Package size={18} /><span>Materials</span><strong>{fmt(totals.materials)}</strong><small>{Math.round(share(totals.materials))}% of spend</small></Card>
            <Card className="pd-tile"><HardHat size={18} /><span>Labour (attendance)</span><strong>{fmt(totals.labour)}</strong><small>{Math.round(share(totals.labour))}% of spend · incl. OT {fmt(labour.overtime)}</small></Card>
            <Card className="pd-tile"><Receipt size={18} /><span>Other expenses</span><strong>{fmt(totals.otherExpenses)}</strong><small>{Math.round(share(totals.otherExpenses))}% of spend</small></Card>
            <Card className="pd-tile"><Wallet size={18} /><span>Still to pay out</span><strong>{fmt(cash.vendorsDue + cash.salaryUnpaid)}</strong><small>Vendors {fmt(cash.vendorsDue)} · Salary {fmt(cash.salaryUnpaid)}</small></Card>
          </section>

          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>Where the money is going</h3><strong>{fmt(totals.totalSpent)}</strong></div>
            <div className="pd-stack">
              <i className="mat" style={{ width: `${share(totals.materials)}%` }} />
              <i className="lab" style={{ width: `${share(totals.labour)}%` }} />
              <i className="exp" style={{ width: `${share(totals.otherExpenses)}%` }} />
            </div>
            <div className="pd-legend"><span className="mat">Materials</span><span className="lab">Labour</span><span className="exp">Other expenses</span></div>
          </Card>

          <Card className="pd-panel">
            <div className="pd-panel__head"><h3><CalendarRange size={16} /> Last {recentWeeks.length || 0} weeks (Sunday–Saturday)</h3></div>
            {recentWeeks.length === 0 ? <p className="pd-empty">Nothing spent on this project yet.</p> : (
              <div className="pd-months">
                {recentWeeks.map((w) => (
                  <div key={w.weekStart} className="pd-month">
                    <span className="pd-month__label">{formatDate(w.weekStart)}</span>
                    <div className="pd-month__bar" style={{ width: `${(w.total / maxWeek) * 100}%` }}>
                      <i className="mat" style={{ flex: w.materials }} title={`Materials ${fmt(w.materials)}`} />
                      <i className="lab" style={{ flex: w.labour }} title={`Labour ${fmt(w.labour)}`} />
                      <i className="exp" style={{ flex: w.expenses }} title={`Expenses ${fmt(w.expenses)}`} />
                    </div>
                    <strong>{fmt(w.total)}</strong>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}

      {tab === 'customer' && (
        <>
          <section className="pd-split pd-split--3">
            <Card className="pd-tile pd-tile--good"><HandCoins size={18} /><span>Received so far</span><strong>{fmt(totals.received)}</strong><small>{data.customerPayments.length} payment(s) from {data.customers.length} customer(s)</small></Card>
            <Card className="pd-tile"><HandCoins size={18} /><span>Yet to receive</span><strong>{hasValue ? fmt(totals.outstanding) : '—'}</strong><small>{hasValue ? `${Math.max(0, 100 - (totals.receivedPercent || 0)).toFixed(1)}% of project value` : 'Set the project value'}</small></Card>
            <Card className="pd-tile"><Wallet size={18} /><span>Net profit so far</span><strong>{fmt(totals.profit)}</strong><small>received − spent</small></Card>
          </section>
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>Customers</h3><Button onClick={() => openPay()}><Plus size={14} /> Log payment</Button></div>
            <DataTable
              empty="No customer payments logged yet. Click “Log payment” to add the advance." rows={data.customers}
              columns={[
                { label: 'Customer', render: (c) => <><strong>{c.name}</strong>{c.unit && <div className="pd-sub">{c.unit}</div>}</> },
                { label: 'Payments', render: (c) => c.count },
                { label: 'Last payment', render: (c) => formatDate(c.lastDate) },
                { label: '% of value', right: true, render: (c) => (c.percentOfValue != null ? `${c.percentOfValue}%` : '—') },
                { label: 'Paid', right: true, render: (c) => <strong className="pd-ok">{fmt(c.paid)}</strong> },
                { label: '', right: true, render: (c) => <button type="button" className="pd-link" style={{ background: 'none', border: 0, cursor: 'pointer' }} onClick={() => openPay({ name: c.name, unit: c.unit })}>+ Add</button> },
              ]}
              footer={['Total', '', '', '', fmt(totals.received), '']}
            />
          </Card>
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>Payment history</h3></div>
            <DataTable
              empty="Nothing received yet." rows={data.customerPayments}
              columns={[
                { label: 'Date', render: (p) => formatDate(p.date) },
                { label: 'Customer', render: (p) => <><strong>{p.customerName}</strong>{p.unit && <div className="pd-sub">{p.unit}</div>}</> },
                { label: 'Type', render: (p) => STAGES[p.stage] || p.stage },
                { label: 'Method', render: (p) => METHOD[p.paymentMethod] || p.paymentMethod },
                { label: 'Reference', render: (p) => p.reference || '—' },
                { label: '%', right: true, render: (p) => (p.percentOfValue != null ? `${p.percentOfValue}%` : '—') },
                { label: 'Amount', right: true, render: (p) => <strong>{fmt(p.amount)}</strong> },
                { label: '', right: true, render: (p) => <button type="button" className="pd-del" onClick={() => removePayment(p)} aria-label="Remove payment" title="Remove"><Trash2 size={14} /></button> },
              ]}
              footer={['Total', '', '', '', '', '', fmt(totals.received), '']}
            />
          </Card>
        </>
      )}

      {tab === 'vendors' && (
        <>
          <section className="pd-split pd-split--3">
            <Card className="pd-tile"><Store size={18} /><span>Bought from vendors</span><strong>{fmt(totals.materials)}</strong></Card>
            <Card className="pd-tile"><Wallet size={18} /><span>Paid to vendors</span><strong>{fmt(cash.paidToVendors)}</strong></Card>
            <Card className="pd-tile pd-tile--due"><Wallet size={18} /><span>Still owed to vendors</span><strong>{fmt(cash.vendorsDue)}</strong></Card>
          </section>
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>Vendor-wise for this project</h3><Link className="pd-link" to="/vendors">Record a payment →</Link></div>
            <DataTable
              empty="No purchases from vendors yet." rows={data.vendors}
              columns={[
                { label: 'Vendor', render: (v) => <><strong>{v.name}</strong>{v.category && <div className="pd-sub">{v.category}</div>}</> },
                { label: 'Bills', render: (v) => v.bills },
                { label: 'Purchased', right: true, render: (v) => fmt(v.purchased) },
                { label: 'Paid', right: true, render: (v) => fmt(v.paid) },
                { label: 'Balance', right: true, render: (v) => <strong className={v.due > 0 ? 'pd-due' : 'pd-ok'}>{v.due > 0 ? fmt(v.due) : v.due < 0 ? `${fmt(-v.due)} advance` : 'Settled'}</strong> },
              ]}
              footer={['Total', '', fmt(totals.materials), fmt(cash.paidToVendors), fmt(cash.vendorsDue)]}
            />
          </Card>
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>Payments made to vendors</h3></div>
            <DataTable
              empty="No vendor payments recorded for this project yet." rows={data.vendorPayments}
              columns={[
                { label: 'Date', render: (p) => formatDate(p.date) }, { label: 'Vendor', render: (p) => p.vendor },
                { label: 'Method', render: (p) => METHOD[p.paymentMethod] || p.paymentMethod }, { label: 'Reference', render: (p) => p.reference || '—' },
                { label: 'Amount', right: true, render: (p) => fmt(p.amount) },
              ]}
            />
          </Card>
        </>
      )}

      {tab === 'materials' && (
        <>
          <Breakdown title="Materials by category" icon={Package} rows={data.materialsByCategory} total={totals.materials} empty="No materials recorded for this site yet." />
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>All material purchases ({data.materialItems.length})</h3><Link className="pd-link" to="/materials">Add material →</Link></div>
            <DataTable
              empty="No materials recorded yet." rows={data.materialItems}
              columns={[
                { label: 'Date', render: (m) => formatDate(m.date) },
                { label: 'Material', render: (m) => <><strong>{m.material}</strong><div className="pd-sub">{m.category}</div></> },
                { label: 'Vendor', render: (m) => m.vendor }, { label: 'Invoice', render: (m) => m.invoiceNumber },
                { label: 'Qty', render: (m) => `${m.quantity} ${m.unit}` }, { label: 'Rate', right: true, render: (m) => fmt(m.rate) },
                { label: 'Amount', right: true, render: (m) => <strong>{fmt(m.totalAmount)}</strong> },
              ]}
              footer={['Total', '', '', '', '', '', fmt(totals.materials)]}
            />
          </Card>
        </>
      )}

      {tab === 'labour' && (
        <>
          <section className="pd-split">
            <Card className="pd-tile"><HardHat size={18} /><span>Labour cost</span><strong>{fmt(totals.labour)}</strong></Card>
            <Card className="pd-tile"><HardHat size={18} /><span>Of which overtime</span><strong>{fmt(labour.overtime)}</strong><small>{labour.overtimeHours} OT hrs logged</small></Card>
            <Card className="pd-tile"><HardHat size={18} /><span>Labour-days</span><strong>{labour.labourDays}</strong><small>over {labour.daysRecorded} day(s)</small></Card>
            <Card className="pd-tile"><Wallet size={18} /><span>Salary paid so far</span><strong>{fmt(labour.paidSoFar)}</strong><small>{fmt(cash.salaryUnpaid)} unpaid</small></Card>
          </section>
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>Weekly labour cost (Sunday–Saturday)</h3><Link className="pd-link" to="/attendance">Open weekly payroll →</Link></div>
            <DataTable
              empty="No attendance recorded yet." rows={[...data.weekly].reverse().filter((w) => w.labour > 0)}
              columns={[
                { label: 'Week', render: (w) => weekLabel(w.weekStart) },
                { label: 'Wages', right: true, render: (w) => fmt(w.labour - w.overtime) },
                { label: 'Overtime', right: true, render: (w) => fmt(w.overtime) },
                { label: 'Labour total', right: true, render: (w) => <strong>{fmt(w.labour)}</strong> },
              ]}
              footer={['Total', fmt(totals.labour - labour.overtime), fmt(labour.overtime), fmt(totals.labour)]}
            />
          </Card>
        </>
      )}

      {tab === 'expenses' && (
        <>
          <Breakdown title="Expenses by category" icon={Receipt} rows={data.expensesByCategory} total={totals.otherExpenses} empty="No expenses recorded for this site yet." />
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>All expenses ({data.expenseItems.length})</h3><Link className="pd-link" to="/expenses">Add expense →</Link></div>
            <DataTable
              empty="No expenses recorded yet." rows={data.expenseItems}
              columns={[
                { label: 'Date', render: (e) => formatDate(e.date) },
                { label: 'Expense', render: (e) => <><strong>{e.title}</strong>{e.vendor && <div className="pd-sub">{e.vendor}</div>}</> },
                { label: 'Category', render: (e) => e.category }, { label: 'Method', render: (e) => METHOD[e.paymentMethod] || e.paymentMethod },
                { label: 'Status', render: (e) => <span className={`pd-pill pd-pill--${e.status}`}>{e.status}</span> },
                { label: 'Amount', right: true, render: (e) => <strong>{fmt(e.amount)}</strong> },
              ]}
              footer={['Total', '', '', '', '', fmt(totals.otherExpenses)]}
            />
          </Card>
        </>
      )}

      {tab === 'weekly' && (
        <>
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>Week-by-week spend (Sunday–Saturday)</h3><strong>{fmt(totals.totalSpent)}</strong></div>
            <DataTable
              empty="Nothing spent on this project yet." rows={[...weeklyWithCum].reverse()}
              columns={[
                { label: 'Week', render: (w) => weekLabel(w.weekStart) },
                { label: 'Materials', right: true, render: (w) => fmt(w.materials) },
                { label: 'Labour', right: true, render: (w) => fmt(w.labour) },
                { label: 'Expenses', right: true, render: (w) => fmt(w.expenses) },
                { label: 'Week total', right: true, render: (w) => <strong>{fmt(w.total)}</strong> },
                { label: 'Cumulative', right: true, render: (w) => fmt(w.cumulative) },
              ]}
              footer={['Total', fmt(totals.materials), fmt(totals.labour), fmt(totals.otherExpenses), fmt(totals.totalSpent), '']}
            />
          </Card>
          <Card className="pd-panel">
            <div className="pd-panel__head"><h3>Month-by-month</h3></div>
            <DataTable
              empty="Nothing spent on this project yet." rows={[...data.monthly].reverse()}
              columns={[
                { label: 'Month', render: (m) => monthLabel(m.month) },
                { label: 'Materials', right: true, render: (m) => fmt(m.materials) },
                { label: 'Labour', right: true, render: (m) => fmt(m.labour) },
                { label: 'Expenses', right: true, render: (m) => fmt(m.expenses) },
                { label: 'Total', right: true, render: (m) => <strong>{fmt(m.total)}</strong> },
              ]}
            />
          </Card>
        </>
      )}
      <CustomerPaymentDrawer isOpen={payOpen} onClose={() => setPayOpen(false)} siteId={id} projectValue={data.projectValue} customers={data.customers} presetCustomer={payPreset} />
    </div>
  );
}
