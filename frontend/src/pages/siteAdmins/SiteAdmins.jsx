import { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Mail, Phone, MapPin, RotateCcw, Search, ChevronLeft, ChevronRight, Inbox, KeyRound, ShieldAlert, ShieldX, ShieldCheck } from 'lucide-react';
import Button from '../../components/common/Button';
import ConfirmDialog from '../../components/modals/ConfirmDialog';
import SiteAdminFormModal from './SiteAdminFormModal';
import TempPasswordModal from './TempPasswordModal';
import FilterToolbar from '../../components/common/FilterToolbar';
import { useSiteAdmins, useDeleteSiteAdmin, useRestoreSiteAdmin, useResetSiteAdminPassword, useSetSiteAdminStatus } from '../../hooks/useSiteAdmins';
import { useSites } from '../../hooks/useSites';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useToast } from '../../contexts/ToastContext';
import Card from '../../components/ui/Card';
import '../../styles/operational-page.css';
import '../sites/Sites.css';
import './SiteAdmins.css';

import { GridCardSkeleton } from '../../components/ui/Skeleton';

export default function SiteAdmins() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [showDeleted, setShowDeleted] = useState(false);
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [filters, setFilters] = useState({
    role: '',
    assignedSite: '',
    status: '',
    verificationStatus: '',
    createdFrom: '',
    createdTo: '',
    lastLoginFrom: '',
    lastLoginTo: '',
    department: '',
    employeeId: '',
  });
  const [editing, setEditing] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [newAdminCreds, setNewAdminCreds] = useState(null);
  const [resetCreds, setResetCreds] = useState(null);
  const [confirmTarget, setConfirmTarget] = useState(null); // { type: 'delete' | 'restore' | 'suspend' | 'activate' | 'resetPassword', admin }

  const debouncedSearch = useDebouncedValue(search);
  const queryParams = useMemo(() => ({
    page,
    limit: 9,
    search: debouncedSearch || undefined,
    role: filters.role || undefined,
    assignedSite: filters.assignedSite || undefined,
    status: filters.status || undefined,
    verificationStatus: filters.verificationStatus || undefined,
    createdFrom: filters.createdFrom || undefined,
    createdTo: filters.createdTo || undefined,
    lastLoginFrom: filters.lastLoginFrom || undefined,
    lastLoginTo: filters.lastLoginTo || undefined,
    department: filters.department || undefined,
    employeeId: filters.employeeId || undefined,
    sortBy,
    sortOrder,
    showDeleted,
  }), [page, debouncedSearch, filters, showDeleted, sortBy, sortOrder]);
  const { data, isLoading, isError, isFetching } = useSiteAdmins(queryParams);
  const { data: sitesData } = useSites({ limit: 100, sortBy: 'name', sortOrder: 'asc' });
  const deleteAdmin = useDeleteSiteAdmin();
  const restoreAdmin = useRestoreSiteAdmin();
  const resetPassword = useResetSiteAdminPassword();
  const setStatus = useSetSiteAdminStatus();
  const toast = useToast();

  const handleConfirm = async () => {
    if (!confirmTarget) return;
    try {
      if (confirmTarget.type === 'restore') {
        await restoreAdmin.mutateAsync(confirmTarget.admin._id);
        toast.success(`${confirmTarget.admin.name} restored.`);
      } else if (confirmTarget.type === 'delete') {
        await deleteAdmin.mutateAsync(confirmTarget.admin._id);
        toast.success(`${confirmTarget.admin.name} deleted.`);
      } else if (confirmTarget.type === 'suspend') {
        await setStatus.mutateAsync({ id: confirmTarget.admin._id, status: 'suspended' });
        toast.success(`${confirmTarget.admin.name} suspended.`);
      } else if (confirmTarget.type === 'activate') {
        await setStatus.mutateAsync({ id: confirmTarget.admin._id, status: 'active' });
        toast.success(`${confirmTarget.admin.name} activated.`);
      } else if (confirmTarget.type === 'resetPassword') {
        const res = await resetPassword.mutateAsync(confirmTarget.admin._id);
        toast.success(`Password reset for ${confirmTarget.admin.name}.`);
        setResetCreds({ name: confirmTarget.admin.name, password: res.tempPassword });
      }
      setConfirmTarget(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed.');
    }
  };

  const updateFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const filterConfig = [
    // { key: 'createdFrom', label: 'Created From', type: 'date', value: filters.createdFrom, onChange: (val) => updateFilter('createdFrom', val) },
    // { key: 'createdTo', label: 'Created To', type: 'date', value: filters.createdTo, onChange: (val) => updateFilter('createdTo', val) },
    // { key: 'lastLoginFrom', label: 'Last Login From', type: 'date', value: filters.lastLoginFrom, onChange: (val) => updateFilter('lastLoginFrom', val) },
    // { key: 'lastLoginTo', label: 'Last Login To', type: 'date', value: filters.lastLoginTo, onChange: (val) => updateFilter('lastLoginTo', val) },
    { key: 'assignedSite', label: 'Assigned Site', type: 'select', value: filters.assignedSite, onChange: (val) => updateFilter('assignedSite', val), options: (sitesData?.items || []).map((site) => ({ value: site._id, label: `${site.name} (${site.code})` })) },
    { key: 'status', label: 'Status', type: 'select', value: filters.status, onChange: (val) => updateFilter('status', val), options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'suspended', label: 'Suspended' }] },
    // { key: 'verificationStatus', label: 'Verification Status', type: 'select', value: filters.verificationStatus, onChange: (val) => updateFilter('verificationStatus', val), options: [{ value: 'verified', label: 'Verified' }, { value: 'pending', label: 'Pending' }, { value: 'rejected', label: 'Rejected' }] },
    // { key: 'employeeId', label: 'Employee ID', type: 'text', value: filters.employeeId, onChange: (val) => updateFilter('employeeId', val), placeholder: 'Employee ID' },
    // { key: 'role', label: 'Role', type: 'select', value: filters.role, onChange: (val) => updateFilter('role', val), options: [{ value: 'super_admin', label: 'Super Admin' }, { value: 'site_admin', label: 'Site Admin' }] },
    // { key: 'department', label: 'Department', type: 'text', value: filters.department, onChange: (val) => updateFilter('department', val), placeholder: 'Department' },
  ];

  const handleReset = () => {
    setSearch('');
    setFilters({
      role: '',
      assignedSite: '',
      status: '',
      verificationStatus: '',
      createdFrom: '',
      createdTo: '',
      lastLoginFrom: '',
      lastLoginTo: '',
      department: '',
      employeeId: '',
    });
    setShowDeleted(false);
    setSortBy('createdAt');
    setSortOrder('desc');
    setPage(1);
  };

  const hasActiveFilters = !!search || Object.values(filters).some((value) => !!value) || showDeleted;
  const counts = data?.counts || {};

  return (
    <div className="module-page">
      <div className="module-page__header">
        <div>
          <h1>Site Supervisors</h1>
          <p>Register and oversee supervisors assigned to project fields.</p>
        </div>
        <Button onClick={() => { setEditing(null); setNewAdminCreds(null); setIsFormOpen(true); }}>
          <Plus size={18} /> New Supervisor
        </Button>
      </div>

      <div className="sites-page__toolbar-inline">
        <FilterToolbar
          search={search}
          onSearchChange={(v) => { setSearch(v); setPage(1); }}
          searchPlaceholder="Search supervisors by name, email, username, or employee ID..."
          filters={filterConfig}
          onReset={handleReset}
        />
        {/* <div className="sites-page__sort-controls" role="group" aria-label="Sort supervisors">
          <label className="sites-page__sort-label" htmlFor="supervisor-sort-by">Sort by</label>
          <select id="supervisor-sort-by" className="sites-page__sort-select" value={sortBy} onChange={(e) => { setSortBy(e.target.value); setPage(1); }}>
            <option value="name">Name</option>
            <option value="email">Email</option>
            <option value="createdAt">Created Date</option>
            <option value="lastLoginAt">Last Login</option>
          </select>
          <select className="sites-page__sort-select" value={sortOrder} onChange={(e) => { setSortOrder(e.target.value); setPage(1); }}>
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </div> */}
      </div>

      <div className="sites-page__summary">
        <span>{counts.total ?? 0} matching supervisors</span>
        <span>{counts.active ?? 0} active</span>
        <span>{counts.siteAdminCount ?? 0} site admins</span>
        {!!counts.superAdminCount && <span>{counts.superAdminCount} super admins</span>}
      </div>

      {newAdminCreds && (
        <Card style={{ border: '1px solid var(--color-primary-300)', padding: 'var(--space-md)', marginBottom: 'var(--space-md)' }}>
          <h4 style={{ color: 'var(--color-primary-800)', marginBottom: 6 }}>Supervisor Profile Generated!</h4>
          <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-primary-700)' }}>
            Credential packet for <strong>{newAdminCreds.name}</strong>. Share these details to allow login:
          </p>
          <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: 'var(--space-sm)', marginTop: 8, fontFamily: 'monospace', fontSize: 'var(--font-size-sm)', userSelect: 'all' }}>
            Temporary Password: {newAdminCreds.password}
          </div>
          <Button variant="ghost" size="sm" onClick={() => setNewAdminCreds(null)} style={{ marginTop: 8 }}>Dismiss credentials banner</Button>
        </Card>
      )}

      {isError && (
        <div className="sites-page__state sites-page__state--error" role="alert">
          Something went wrong loading the supervisors list. Please refresh.
        </div>
      )}

      {!isError && (isLoading || (isFetching && !data?.items?.length)) && (
        <div className="sites-page__grid">
          <GridCardSkeleton count={6} />
        </div>
      )}

      {!isError && !isLoading && (data?.items ?? []).length === 0 && (
        <div className="sites-page__state sites-page__state--empty">
          <Inbox size={32} />
          <span>{hasActiveFilters ? 'No supervisors match the selected filters.' : 'No supervisors listed. Create a new supervisor file.'}</span>
        </div>
      )}

      {!isError && !isLoading && (data?.items ?? []).length > 0 && (
        <>
          <div className="sites-page__grid">
            {data.items.map((admin) => (
              <div key={admin._id} className="site-card-wrap">
                <article className={`sup-card ${admin.isDeleted ? 'sup-card--deleted' : ''}`}>
                  <div className="sup-card__top">
                    {admin.photo?.url ? (
                      <img className="sup-card__avatar" src={admin.photo.url} alt={admin.name} />
                    ) : (
                      <div className="sup-card__avatar sup-card__avatar--ph">{admin.name?.[0]}</div>
                    )}
                    <div className="sup-card__who">
                      <h3 title={admin.name}>{admin.name}</h3>
                      <small>Supervisor</small>
                    </div>
                    {admin.isDeleted ? (
                      <span className="status-badge status-badge--suspended">Deleted</span>
                    ) : admin.status === 'suspended' ? (
                      <span className="status-badge status-badge--suspended">Suspended</span>
                    ) : (
                      <span className="status-badge status-badge--active">Active</span>
                    )}
                  </div>

                  <div className="sup-card__info">
                    <a href={`mailto:${admin.email}`} title={admin.email}><Mail size={14} /><span>{admin.email}</span></a>
                    <div><Phone size={14} /><span>{admin.phone}</span></div>
                    <div className="sup-card__site">
                      <MapPin size={14} />
                      {admin.assignedSite ? (
                        <span title={admin.assignedSite.name}>{admin.assignedSite.name} <em>{admin.assignedSite.code}</em></span>
                      ) : (
                        <span className="site-card__unassigned">No project site assigned</span>
                      )}
                    </div>
                  </div>

                  <div className="sup-card__actions">
                    {admin.isDeleted ? (
                      <button type="button" className="sup-card__btn sup-card__btn--ok" onClick={() => setConfirmTarget({ type: 'restore', admin })} title="Restore account" aria-label="Restore account">
                        <RotateCcw size={15} /><span>Restore</span>
                      </button>
                    ) : (
                      <>
                      <button type="button" className="sup-card__btn" onClick={() => { setEditing(admin); setIsFormOpen(true); }} title="Edit details" aria-label="Edit details">
                        <Pencil size={15} /><span>Edit</span>
                      </button>
                        {admin.status === 'suspended' ? (
                      <button type="button" className="sup-card__btn" onClick={() => setConfirmTarget({ type: 'activate', admin })} title="Activate account" aria-label="Activate account">
                        <ShieldCheck size={15} /><span>Activate</span>
                      </button>
                        ) : (
                      <button type="button" className="sup-card__btn" onClick={() => setConfirmTarget({ type: 'suspend', admin })} title="Suspend account" aria-label="Suspend account">
                        <ShieldX size={15} /><span>Suspend</span>
                      </button>
                        )}
                      <button type="button" className="sup-card__btn" onClick={() => setConfirmTarget({ type: 'resetPassword', admin })} title="Reset password" aria-label="Reset password">
                        <KeyRound size={15} /><span>Reset</span>
                      </button>
                      <button type="button" className="sup-card__btn sup-card__btn--danger" onClick={() => setConfirmTarget({ type: 'delete', admin })} title="Delete supervisor" aria-label="Delete supervisor">
                        <Trash2 size={15} /><span>Delete</span>
                      </button>
                      </>
                    )}
                  </div>
                </article>
              </div>
            ))}
          </div>

          {data.totalPages > 1 && (
            <div className="sites-page__pagination">
              <button
                type="button"
                className="pagination-btn touch-target"
                onClick={() => setPage(page - 1)}
                disabled={page <= 1}
                aria-label="Previous page"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="pagination-label">
                Page {page} of {data.totalPages}
              </span>
              <button
                type="button"
                className="pagination-btn touch-target"
                onClick={() => setPage(page + 1)}
                disabled={page >= data.totalPages}
                aria-label="Next page"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}

      <SiteAdminFormModal isOpen={isFormOpen} onClose={() => setIsFormOpen(false)} admin={editing} onCreated={setNewAdminCreds} />
      {resetCreds && (
        <TempPasswordModal tempPassword={resetCreds} onClose={() => setResetCreds(null)} />
      )}
      <ConfirmDialog
        isOpen={!!confirmTarget}
        onClose={() => setConfirmTarget(null)}
        onConfirm={handleConfirm}
        isLoading={deleteAdmin.isPending || restoreAdmin.isPending || resetPassword.isPending || setStatus.isPending}
        title={
          confirmTarget?.type === 'restore'
            ? 'Restore supervisor account?'
            : confirmTarget?.type === 'delete'
              ? 'Delete supervisor account?'
              : confirmTarget?.type === 'suspend'
                ? 'Suspend supervisor account?'
                : confirmTarget?.type === 'activate'
                  ? 'Activate supervisor account?'
                  : 'Reset supervisor password?'
        }
        message={
          confirmTarget?.type === 'restore'
            ? `Are you sure you want to restore access for ${confirmTarget?.admin?.name}?`
            : confirmTarget?.type === 'delete'
              ? `Are you sure you want to delete ${confirmTarget?.admin?.name}? This action soft-deletes their user profile.`
              : confirmTarget?.type === 'suspend'
                ? `Are you sure you want to suspend ${confirmTarget?.admin?.name}? This supervisor will be logged out and will not be able to log in to their account.`
                : confirmTarget?.type === 'activate'
                  ? `Are you sure you want to activate ${confirmTarget?.admin?.name}'s account?`
                  : `Are you sure you want to reset the password for ${confirmTarget?.admin?.name}? A new temporary password will be generated.`
        }
        confirmLabel={
          confirmTarget?.type === 'restore'
            ? 'Restore'
            : confirmTarget?.type === 'delete'
              ? 'Delete'
              : confirmTarget?.type === 'suspend'
                ? 'Suspend'
                : confirmTarget?.type === 'activate'
                  ? 'Activate'
                  : 'Reset Password'
        }
        isDestructive={confirmTarget?.type === 'delete' || confirmTarget?.type === 'suspend'}
      />
    </div>
  );
}
