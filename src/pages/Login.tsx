import { useState, useEffect, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { useUI } from '../context/UIContext';
import { useAuth } from '../context/AuthContext';
import { handleFirestoreError } from '../lib/errorHandler';
import type { UserRole } from '../types/competition';

// ═══════════════════════════════════════
// Auth Error Map
// ═══════════════════════════════════════
const AUTH_ERROR_MAP: Record<string, string> = {
  'auth/invalid-credential':      'Invalid email or password.',
  'auth/user-not-found':          'No account found with this email.',
  'auth/wrong-password':          'Incorrect password.',
  'auth/too-many-requests':       'Too many failed attempts. Please wait.',
  'auth/user-disabled':           'This account has been disabled.',
  'auth/invalid-email':           'Invalid email format.',
  'auth/network-request-failed':  'Network error. Check your connection.',
};

// ═══════════════════════════════════════
// Role-based redirects
// ═══════════════════════════════════════
const ROLE_ROUTES: Record<UserRole, string> = {
  admin: '/admin',
  judge: '/judge-panel',
};

// ═══════════════════════════════════════
// Demo credentials
// ═══════════════════════════════════════
const DEMO_CREDENTIALS = {
  admin: {
    email:    import.meta.env.VITE_DEMO_ADMIN_EMAIL as string | undefined,
    password: import.meta.env.VITE_DEMO_ADMIN_PASSWORD as string | undefined,
  },
  judge: {
    email:    import.meta.env.VITE_DEMO_JUDGE_EMAIL as string | undefined,
    password: import.meta.env.VITE_DEMO_JUDGE_PASSWORD as string | undefined,
  },
} as const;

// ═══════════════════════════════════════
// Helpers — outside component (no re-creation)
// ═══════════════════════════════════════
function getAuthErrorMessage(code: string): string | null {
  return AUTH_ERROR_MAP[code] ?? null;
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function Login() {
  const [email, setEmail]           = useState('');
  const [password, setPassword]     = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { showToast, showSpinner, hideSpinner } = useUI();
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  // Body class + title
  useEffect(() => {
    document.body.classList.add('page-login');
    const prevTitle = document.title;
    document.title = 'GRC Competition Scoring';

    return () => {
      document.body.classList.remove('page-login');
      document.title = prevTitle;
    };
  }, []);

  // Auto-redirect if already logged in
  useEffect(() => {
    if (!loading && user) {
      const route = ROLE_ROUTES[user.role] ?? '/login';
      navigate(route, { replace: true });
    }
  }, [user, loading, navigate]);

  // ═══════════════════════════════════════
  // Validate Firestore user access
  // ═══════════════════════════════════════
  const validateUserAccess = useCallback(
    async (uid: string): Promise<boolean> => {
      const snapshot = await getDoc(doc(db, 'users', uid));

      if (!snapshot.exists()) {
        await signOut(auth);
        showToast('Account not registered in the system.', 'error');
        return false;
      }

      const data = snapshot.data();

      if (data.disabled === true) {
        await signOut(auth);
        showToast('Your account has been disabled by admin.', 'error');
        return false;
      }

      if (data.role !== 'admin' && data.role !== 'judge') {
        await signOut(auth);
        showToast('Invalid account role. Access denied.', 'error');
        return false;
      }

      showToast(`Welcome, ${data.name as string}!`, 'success');
      return true;
    },
    [showToast]
  );

  // ═══════════════════════════════════════
  // Shared sign-in flow
  // ═══════════════════════════════════════
  const performSignIn = useCallback(
    async (emailVal: string, passwordVal: string): Promise<void> => {
      if (isSubmitting) return;

      setIsSubmitting(true);
      showSpinner();

      try {
        const credential = await signInWithEmailAndPassword(
          auth,
          emailVal,
          passwordVal
        );
        await validateUserAccess(credential.user.uid);
      } catch (error: unknown) {
        const code = (error as { code?: string })?.code ?? '';
        const knownMessage = getAuthErrorMessage(code);

        if (knownMessage) {
          showToast(knownMessage, 'error');
        } else {
          handleFirestoreError(
            error,
            'Login:performSignIn',
            showToast,
            'Login failed. Please try again.'
          );
        }
      } finally {
        setIsSubmitting(false);
        hideSpinner();
      }
    },
    [
      isSubmitting,
      showToast,
      showSpinner,
      hideSpinner,
      validateUserAccess,
    ]
  );

  // ═══════════════════════════════════════
  // Normal login handler
  // ═══════════════════════════════════════
  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();

      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        showToast('Please fill in all fields.', 'error');
        return;
      }

      await performSignIn(trimmedEmail, password);
    },
    [email, password, showToast, performSignIn]
  );

  // ═══════════════════════════════════════
  // Demo login handler
  // ═══════════════════════════════════════
  const handleDemoLogin = useCallback(
    async (type: UserRole) => {
      const creds = DEMO_CREDENTIALS[type];

      if (!creds.email || !creds.password) {
        showToast(
          'Demo credentials are not configured.',
          'error'
        );
        return;
      }

      await performSignIn(creds.email, creds.password);
    },
    [showToast, performSignIn]
  );

  // ═══════════════════════════════════════
  // Loading state
  // ═══════════════════════════════════════
  if (loading) {
    return (
      <div className="page-loader" role="status" aria-label="Loading">
        <div className="spinner-ring" />
      </div>
    );
  }

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <div className="login-wrapper">
      <div className="score-portfolio-layout">

        {/* ── Left: Showcase ────────────────── */}
        <section className="score-showcase">
          <div className="score-showcase-badge">
            ✨ Portfolio Demo Ready
          </div>

          <h1 className="score-showcase-title">
            GRC Competition Scoring Platform
          </h1>

          <p className="score-showcase-subtitle">
            Real-time judging and scoring platform for programming and
            robotics competitions. Built with role-based access, live
            scoreboard, judge workflows, and full admin management tools.
          </p>

          <div className="score-showcase-actions">
            <button
              type="button"
              className="btn btn-primary score-showcase-btn"
              onClick={() => handleDemoLogin('admin')}
              disabled={isSubmitting}
            >
              🛡️ Open Admin Demo
            </button>

            <button
              type="button"
              className="btn btn-secondary score-showcase-btn"
              onClick={() => handleDemoLogin('judge')}
              disabled={isSubmitting}
            >
              ⚖️ Open Judge Demo
            </button>

            <Link
              to="/scoreboard"
              className="btn btn-outline-primary score-showcase-btn"
            >
              📊 View Public Scoreboard
            </Link>
          </div>

          <div className="score-demo-note">
            <strong>No signup needed.</strong> Recruiters and visitors
            can explore the system instantly using the demo access buttons
            above.
          </div>

          <div className="score-feature-grid">
            {FEATURES.map((f) => (
              <div key={f.title} className="score-feature-card">
                <div className="score-feature-icon" aria-hidden="true">
                  {f.icon}
                </div>
                <h3>{f.title}</h3>
                <p>{f.description}</p>
              </div>
            ))}
          </div>

          <div className="score-tech-stack">
            {TECH_STACK.map((tech) => (
              <span key={tech} className="score-tech-pill">
                {tech}
              </span>
            ))}
          </div>
        </section>

        {/* ── Right: Login Card ─────────────── */}
        <div className="login-card score-login-card">
          <div className="login-logo" aria-hidden="true">🏆</div>
          <h2 className="login-title">Competition Login</h2>
          <p className="login-subtitle">
            For admins, judges, and organizers with personal accounts
          </p>

          <div className="score-login-info-box">
            👋 Recruiter or visitor? Use the instant demo buttons on
            the left.
          </div>

          <form autoComplete="off" onSubmit={handleSubmit} noValidate>
            <div className="form-group">
              <label htmlFor="login-email">Email Address</label>
              <input
                type="email"
                id="login-email"
                placeholder="you@example.com"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSubmitting}
                autoComplete="username"
              />
            </div>

            <div className="form-group">
              <label htmlFor="login-password">Password</label>
              <input
                type="password"
                id="login-password"
                placeholder="Enter your password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
                autoComplete="current-password"
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={isSubmitting}
            >
              {isSubmitting ? '⏳ Signing in...' : '🔐 Sign In'}
            </button>
          </form>

          <div className="score-login-divider">
            <span>Quick Visitor Access</span>
          </div>

          <div className="score-login-quick-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isSubmitting}
              onClick={() => handleDemoLogin('admin')}
            >
              🛡️ Admin Demo
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              disabled={isSubmitting}
              onClick={() => handleDemoLogin('judge')}
            >
              ⚖️ Judge Demo
            </button>
          </div>

          <div className="login-footer">
            <Link to="/scoreboard">📊 Open Public Scoreboard →</Link>
          </div>
        </div>

      </div>
    </div>
  );
}

// ═══════════════════════════════════════
// Static data — outside component
// Allocated once, never garbage collected
// ═══════════════════════════════════════
const FEATURES = [
  {
    icon: '📊',
    title: 'Live Scoreboard',
    description: 'Scores update instantly in real-time for all viewers.',
  },
  {
    icon: '⚖️',
    title: 'Judge Panel',
    description:
      'Dedicated judge workflows for standard and match-based competitions.',
  },
  {
    icon: '🛡️',
    title: 'Admin Dashboard',
    description:
      'Manage judges, teams, score edits, unlocks, audit logs, and previews.',
  },
  {
    icon: '🔥',
    title: 'Firebase Backend',
    description:
      'Authentication, Firestore, hosting, and live synchronization.',
  },
] as const;

const TECH_STACK = [
  'React',
  'TypeScript',
  'Firebase',
  'Firestore',
  'Realtime',
  'Role-Based Access',
] as const;