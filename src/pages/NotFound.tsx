import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';

const REDIRECT_SECONDS = 15;
const REDIRECT_URL = '/login';

export default function NotFound() {
  const [countdown, setCountdown] = useState(REDIRECT_SECONDS);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = '404 — Page Not Found';

    return () => {
      document.title = prevTitle;
    };
  }, []);

  useEffect(() => {
    intervalRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          window.location.replace(REDIRECT_URL);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  return (
    <div className="not-found-wrapper">
      <div className="not-found-emoji" aria-hidden="true">
        🏆
      </div>
      <h1 className="not-found-code">404</h1>
      <h2 className="not-found-title">Page Not Found</h2>
      <p className="not-found-desc">
        The page you&apos;re looking for doesn&apos;t exist or you
        don&apos;t have access to it.
      </p>
      <p className="text-muted" style={{ marginBottom: 24 }}>
        Redirecting to login in{' '}
        <strong style={{ color: 'var(--accent)' }}>
          {countdown}s
        </strong>
        ...
      </p>
      <nav className="not-found-actions" aria-label="Recovery options">
        <Link to="/login" className="btn btn-primary">
          🔐 Login Page
        </Link>
        <Link to="/scoreboard" className="btn btn-secondary">
          📊 View Scoreboard
        </Link>
      </nav>
    </div>
  );
}