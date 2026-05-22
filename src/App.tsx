import { lazy, Suspense, memo } from 'react';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom';
import Login from './pages/Login';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProtectedRoute } from './components/ProtectedRoute';

// ═══════════════════════════════════════
// Lazy-loaded pages — split by route
// Login is eager-loaded (first page most users see)
// ═══════════════════════════════════════
const AdminLayout = lazy(() =>
  import('./pages/admin/AdminLayout').then((m) => ({
    default: m.default,
  }))
);
const ManageJudges = lazy(() => import('./pages/admin/ManageJudges'));
const ManageScores = lazy(() => import('./pages/admin/ManageScores'));
const ScoreboardPreview = lazy(
  () => import('./pages/admin/ScoreboardPreview')
);
const AuditLog = lazy(() => import('./pages/admin/AuditLog'));
const JudgeLayout = lazy(() => import('./pages/judge/JudgeLayout'));
const Scoreboard = lazy(() => import('./pages/Scoreboard'));
const NotFound = lazy(() => import('./pages/NotFound'));

// ═══════════════════════════════════════
// Page Loader — memoized, never re-renders
// ═══════════════════════════════════════
const PageLoader = memo(function PageLoader() {
  return (
    <div className="page-loader" role="status" aria-label="Loading page">
      <div className="spinner-ring" />
    </div>
  );
});

// ═══════════════════════════════════════
// App
// ═══════════════════════════════════════
function App() {
  return (
    <Router>
      <ErrorBoundary>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            {/* ── Redirects ─────────────────────── */}
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route
              path="/index.html"
              element={<Navigate to="/login" replace />}
            />

            {/* ── Public ────────────────────────── */}
            <Route path="/login" element={<Login />} />
            <Route path="/scoreboard" element={<Scoreboard />} />

            {/* ── Admin (nested) ────────────────── */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route
                index
                element={<Navigate to="/admin/judges" replace />}
              />
              <Route path="judges" element={<ManageJudges />} />
              <Route path="scores" element={<ManageScores />} />
              <Route path="preview" element={<ScoreboardPreview />} />
              <Route path="audit" element={<AuditLog />} />
            </Route>

            {/* ── Judge ─────────────────────────── */}
            <Route
              path="/judge-panel"
              element={
                <ProtectedRoute allowedRoles={['judge', 'admin']}>
                  <JudgeLayout />
                </ProtectedRoute>
              }
            />

            {/* ── 404 ───────────────────────────── */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Router>
  );
}

export default App;