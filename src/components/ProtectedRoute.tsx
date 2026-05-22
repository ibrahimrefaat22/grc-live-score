import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import type { ReactNode } from 'react';
import type { UserRole } from '../types/competition';

interface Props {
  children: ReactNode;
  allowedRoles: readonly UserRole[];
}

// ═══════════════════════════════════════
// Role-based redirect destinations
// ═══════════════════════════════════════
const ROLE_REDIRECTS: Record<UserRole, string> = {
  admin: '/admin',
  judge: '/judge-panel',
};

export function ProtectedRoute({ children, allowedRoles }: Props) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="page-loader" role="status" aria-label="Authenticating">
        <div className="spinner-ring" />
      </div>
    );
  }

  // Not logged in → login page
  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Logged in but wrong role → redirect to correct page
  if (!allowedRoles.includes(user.role)) {
    const correctRoute = ROLE_REDIRECTS[user.role];

    // Prevent infinite redirect
    if (correctRoute === location.pathname) {
      return <Navigate to="/login" replace />;
    }

    return <Navigate to={correctRoute} replace />;
  }

  return <>{children}</>;
}