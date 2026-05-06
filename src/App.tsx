import { lazy, Suspense } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import Login from './pages/Login'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ProtectedRoute } from './components/ProtectedRoute'

const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'))
const ManageJudges = lazy(() => import('./pages/admin/ManageJudges'))
const ManageScores = lazy(() => import('./pages/admin/ManageScores'))
const ScoreboardPreview = lazy(() => import('./pages/admin/ScoreboardPreview'))
const AuditLog = lazy(() => import('./pages/admin/AuditLog'))
const JudgeLayout = lazy(() => import('./pages/judge/JudgeLayout'))
const Scoreboard = lazy(() => import('./pages/Scoreboard'))
const NotFound = lazy(() => import('./pages/NotFound'))

const PageLoader = () => (
  <div className="page-loader">
    <div className="spinner-ring"></div>
  </div>
)

function App() {
  return (
    <Router>
      <ErrorBoundary>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            {/* ✅ الصفحة الرئيسية توجه إلى /login */}
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/index.html" element={<Navigate to="/login" replace />} />

            <Route path="/login" element={<Login />} />
            <Route path="/scoreboard" element={<Scoreboard />} />

            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/admin/judges" replace />} />
              <Route path="judges" element={<ManageJudges />} />
              <Route path="scores" element={<ManageScores />} />
              <Route path="preview" element={<ScoreboardPreview />} />
              <Route path="audit" element={<AuditLog />} />
            </Route>

            <Route
              path="/judge-panel"
              element={
                <ProtectedRoute allowedRoles={['judge', 'admin']}>
                  <JudgeLayout />
                </ProtectedRoute>
              }
            />

            {/* 🛡️ أي مسار غير معروف = 404 */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Router>
  )
}

export default App