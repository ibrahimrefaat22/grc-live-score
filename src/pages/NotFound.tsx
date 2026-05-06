import { Link } from 'react-router-dom';
import { useEffect } from 'react';

export default function NotFound() {
  useEffect(() => {
    document.title = '404 — Page Not Found';
    return () => { document.title = 'Competition Scoring'; };
  }, []);

  return (
    <div className="not-found-wrapper">
      <div className="not-found-emoji">🏆</div>
      <h1 className="not-found-code">404</h1>
      <h2 className="not-found-title">Page Not Found</h2>
      <p className="not-found-desc">
        The page you're looking for doesn't exist or you don't have access to it.
      </p>
      <div className="not-found-actions">
        <Link to="/login" className="btn btn-primary">🔐 Login Page</Link>
        <Link to="/scoreboard" className="btn btn-secondary">📊 View Scoreboard</Link>
      </div>
    </div>
  );
}