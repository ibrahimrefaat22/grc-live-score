import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { useUI } from '../context/UIContext';
import { useAuth } from '../context/AuthContext';

const ERROR_MAP: Record<string, string> = {
  'auth/invalid-credential': 'Invalid email or password.',
  'auth/user-not-found': 'No account found with this email.',
  'auth/wrong-password': 'Incorrect password.',
  'auth/too-many-requests': 'Too many failed attempts. Please wait.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/invalid-email': 'Invalid email format.',
  'auth/network-request-failed': 'Network error. Check your connection.',
};

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { showToast, showSpinner, hideSpinner } = useUI();
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    document.body.classList.add('page-login');
    return () => document.body.classList.remove('page-login');
  }, []);

  useEffect(() => {
    if (!loading && user) {
      if (user.role === 'admin') navigate('/admin', { replace: true });
      else if (user.role === 'judge') navigate('/judge-panel', { replace: true });
    }
  }, [user, loading, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setIsSubmitting(true);
    showSpinner();

    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      const uid = userCredential.user.uid;
      const userDoc = await getDoc(doc(db, 'users', uid));

      if (!userDoc.exists()) {
        await signOut(auth);
        showToast('Account not registered in the system.', 'error');
        return;
      }

      const userData = userDoc.data();

      if (userData.disabled === true) {
        await signOut(auth);
        showToast('Your account has been disabled by admin.', 'error');
        return;
      }

      if (userData.role !== 'admin' && userData.role !== 'judge') {
        await signOut(auth);
        showToast('Invalid account role. Access denied.', 'error');
        return;
      }

      showToast(`Welcome back, ${userData.name}!`, 'success');
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code ?? '';
      showToast(ERROR_MAP[code] || 'Login failed. Please try again.', 'error');
    } finally {
      setIsSubmitting(false);
      hideSpinner();
    }
  };

  if (loading) return null;

  return (
    <div className="login-wrapper">
      <div className="login-card">
        <div className="login-logo">🏆</div>
        <h1 className="login-title">Competition Scoring</h1>
        <p className="login-subtitle">Sign in with your credentials</p>

        <form autoComplete="off" onSubmit={handleSubmit}>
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

        <div className="login-footer">
          <Link to="/scoreboard">📊 View Public Scoreboard →</Link>
        </div>
      </div>
    </div>
  );
}