import { NavLink } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { LogOut, X, Settings } from 'lucide-react';
import { NAV_GROUPS } from '../constants/navigation';
import { useAuth } from '../contexts/AuthContext';
import { ChevronLeft, ChevronRight } from "lucide-react";
import './Sidebar.css';

/**
 * `isOpen`/`onClose` drive the off-canvas drawer behavior on mobile/tablet.
 * `isCollapsed` drives the icon-only rail behavior on desktop.
 */
const MARK = 'https://res.cloudinary.com/rlokioxu/image/upload/v1784539749/mala_favicon_zzxouc.png';

function Brand({ compact }) {
  return (
    <div className={`sidebar__brand${compact ? ' sidebar__brand--collapsed' : ''}`}>
      <img src={MARK} alt="Mala Constructions" className="sidebar__logo-icon" />
      {!compact && (
        <div className="sidebar__wordmark">
          <strong>MALA</strong>
          <span>Constructions</span>
        </div>
      )}
    </div>
  );
}

const ROLE_LABEL = { super_admin: 'Super admin', site_admin: 'Site admin' };

function UserCard({ compact, user, role, onLogout }) {
  const name = user?.name || 'Account';
  return (
    <div className={`sidebar__user${compact ? ' sidebar__user--collapsed' : ''}`}>
      <div className="sidebar__avatar">
        {user?.photo?.url ? <img src={user.photo.url} alt="" /> : name[0]?.toUpperCase()}
      </div>
      {!compact && (
        <div className="sidebar__user-text">
          <strong>{name}</strong>
          <span>{ROLE_LABEL[role] || role}</span>
        </div>
      )}
      <button type="button" className="sidebar__logout touch-target" onClick={onLogout} aria-label="Log out" title="Log out">
        <LogOut size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}

export default function Sidebar({ isOpen, onClose, isCollapsed, onToggleCollapse }) {
  const { role, user, requestLogout } = useAuth();

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.roles || item.roles.includes(role)),
  })).filter((group) => group.items.length > 0);

  const sidebarContent = (
    <nav className="sidebar__nav" aria-label="Main navigation">
      {visibleGroups.map((group, idx) => (
        <div className="sidebar__group" key={group.label ?? `group-${idx}`}>
          {group.label && !isCollapsed && <span className="sidebar__group-label">{group.label}</span>}
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onClose}
              className={({ isActive }) => `sidebar__link${isActive ? ' sidebar__link--active' : ''}`}
              title={isCollapsed ? item.label : undefined}
            >
              <item.icon size={20} strokeWidth={1.75} aria-hidden="true" />
              {!isCollapsed && <span>{item.label}</span>}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );

  return (
    <>
      {/* Desktop rail - collapses width, no overlay */}
      <aside className={`sidebar${isCollapsed ? ' sidebar--collapsed' : ''}`}>
        <div className="sidebar__header">
          <Brand compact={isCollapsed} />
          <button
            type="button"
            className="sidebar__collapse-btn touch-target"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? (
              <ChevronRight size={18} strokeWidth={2.5} />
            ) : (
              <ChevronLeft size={18} strokeWidth={2.5} />
            )}
          </button>
        </div>
        {sidebarContent}

        {/* <div className="sidebar__tools">
          <NavLink to="/settings" className={({isActive}) => `sidebar__link${isActive ? ' sidebar__link--active' : ''}`}>
            <Settings size={18} strokeWidth={1.5} />
            {!isCollapsed && <span>Settings</span>}
          </NavLink>
        </div> */}

        <UserCard compact={isCollapsed} user={user} role={role} onLogout={requestLogout} />

        {/* <div className="sidebar__cta" role="note">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(255,255,255,0.12)' }} />
            <div style={{ fontSize: 14, fontWeight: 600 }}>Optimize operations</div>
          </div>
          <button type="button" className="btn btn--primary btn--sm">Upgrade</button>
        </div> */}
      </aside>

      {/* Mobile/tablet off-canvas drawer */}
      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              className="sidebar__scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={onClose}
            />
            <motion.aside
              className="sidebar sidebar--drawer"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
            >
              <div className="sidebar__header">
                <Brand />
                <button type="button" className="sidebar__collapse-btn touch-target" onClick={onClose} aria-label="Close menu">
                  <X size={20} />
                </button>
              </div>
              {sidebarContent}
              <UserCard user={user} role={role} onLogout={requestLogout} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
