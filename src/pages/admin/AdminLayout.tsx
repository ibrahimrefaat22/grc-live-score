import { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { showToast, lockScroll, unlockScroll } = useUI();
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useEffect(() => {
    document.body.classList.add('page-admin');
    return () => document.body.classList.remove('page-admin');
  }, []);

  // Lock/unlock scroll when sidebar opens/closes on mobile
  useEffect(() => {
    if (isSidebarOpen) {
      lockScroll();
    } else {
      unlockScroll();
    }
    return () => {
      if (isSidebarOpen) unlockScroll();
    };
  }, [isSidebarOpen, lockScroll, unlockScroll]);

  const handleLogout = async () => {
    await logout();
    showToast('Logged out successfully.', 'success');
    navigate('/login', { replace: true });
  };

  const toggleSidebar = () => setIsSidebarOpen(prev => !prev);
  const closeSidebar = () => setIsSidebarOpen(false);

  if (!user) return null;

  return (
    <>
      <header className="mobile-topbar">
        <button className="btn btn-sm" onClick={toggleSidebar} aria-label="Toggle menu">
          {isSidebarOpen ? '✕' : '☰'}
        </button>
        <h1>🛡️ Admin Panel</h1>
        <span></span>
      </header>

      <div className="admin-layout-container">
        {isSidebarOpen && (
          <div
            className="sidebar-overlay"
            onClick={closeSidebar}
            aria-hidden="true"
          />
        )}

        <aside className={`sidebar ${isSidebarOpen ? 'sidebar-open' : ''}`}>
          <div className="sidebar-brand">
            <span className="brand-icon">🛡️</span>
            <h2 className="brand-text">Admin Panel</h2>
          </div>
          <nav className="sidebar-nav" aria-label="Admin navigation">
            <NavLink
              to="/admin/judges"
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={closeSidebar}
            >
              <span className="nav-icon">👥</span><span>Manage Judges</span>
            </NavLink>
            <NavLink
              to="/admin/scores"
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={closeSidebar}
            >
              <span className="nav-icon">📊</span><span>Manage Scores</span>
            </NavLink>
            <NavLink
              to="/admin/preview"
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={closeSidebar}
            >
              <span className="nav-icon">🏆</span><span>Scoreboard Preview</span>
            </NavLink>
            <NavLink
              to="/admin/audit"
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={closeSidebar}
            >
              <span className="nav-icon">📝</span><span>Audit Log</span>
            </NavLink>
          </nav>
          <div className="sidebar-bottom">
            <div className="admin-user-info">👤 {user.name || 'Admin'}</div>
            <button className="btn btn-danger btn-block btn-sm" onClick={handleLogout}>
              🚪 Logout
            </button>
          </div>
        </aside>

        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </>
  );
}