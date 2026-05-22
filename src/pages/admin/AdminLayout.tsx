import {
  useState,
  useEffect,
  useCallback,
} from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useScrollLock } from '../../hooks/useScrollLock';

// ═══════════════════════════════════════
// Nav items — static, allocated once
// ═══════════════════════════════════════
const NAV_ITEMS = [
  { to: '/admin/judges',  icon: '👥', label: 'Manage Judges'      },
  { to: '/admin/scores',  icon: '📊', label: 'Manage Scores'      },
  { to: '/admin/preview', icon: '🏆', label: 'Scoreboard Preview' },
  { to: '/admin/audit',   icon: '📝', label: 'Audit Log'          },
] as const;

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function AdminLayout() {
  const { user, logout }  = useAuth();
  const { showToast }     = useUI();
  const navigate          = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useScrollLock(isSidebarOpen);

  // Body class
  useEffect(() => {
    document.body.classList.add('page-admin');
    return () => document.body.classList.remove('page-admin');
  }, []);

  // ═══════════════════════════════════════
  // Handlers
  // ═══════════════════════════════════════
  const handleLogout = useCallback(async () => {
    await logout();
    showToast('Logged out successfully.', 'success');
    navigate('/login', { replace: true });
  }, [logout, showToast, navigate]);

  const toggleSidebar = useCallback(
    () => setIsSidebarOpen((prev) => !prev),
    []
  );

  const closeSidebar = useCallback(
    () => setIsSidebarOpen(false),
    []
  );

  if (!user) return null;

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <>
      {/* ── Mobile Top Bar ─────────────── */}
      <header className="mobile-topbar">
        <button
          className="btn btn-sm"
          onClick={toggleSidebar}
          aria-label={isSidebarOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={isSidebarOpen}
          aria-controls="admin-sidebar"
        >
          {isSidebarOpen ? '✕' : '☰'}
        </button>
        <h1>🛡️ Admin Panel</h1>
        <span aria-hidden="true" />
      </header>

      <div className="admin-layout-container">
        {/* ── Overlay ──────────────────── */}
        {isSidebarOpen && (
          <div
            className="sidebar-overlay"
            onClick={closeSidebar}
            aria-hidden="true"
          />
        )}

        {/* ── Sidebar ──────────────────── */}
        <aside
          id="admin-sidebar"
          className={`sidebar ${isSidebarOpen ? 'sidebar-open' : ''}`}
          aria-label="Admin navigation"
        >
          <div className="sidebar-brand">
            <span className="brand-icon" aria-hidden="true">
              🛡️
            </span>
            <h2 className="brand-text">Admin Panel</h2>
          </div>

          <nav className="sidebar-nav">
            {NAV_ITEMS.map(({ to, icon, label }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `nav-item ${isActive ? 'active' : ''}`
                }
                onClick={closeSidebar}
              >
                <span className="nav-icon" aria-hidden="true">
                  {icon}
                </span>
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="sidebar-bottom">
            <div className="admin-user-info">
              👤 {user.name || 'Admin'}
            </div>
            <button
              className="btn btn-danger btn-block btn-sm"
              onClick={handleLogout}
            >
              🚪 Logout
            </button>
          </div>
        </aside>

        {/* ── Main Content ─────────────── */}
        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </>
  );
}