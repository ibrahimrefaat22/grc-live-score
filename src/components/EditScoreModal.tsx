import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../hooks/useScrollLock';
import type { TeamData } from '../types/competition';

interface Props {
  team: TeamData;
  onSave: (teamId: string, newScore: number) => void;
  onClose: () => void;
}

export function EditScoreModal({ team, onSave, onClose }: Props) {
  const [score, setScore] = useState<string>(String(team.score || 0));
  const [error, setError] = useState('');

  useScrollLock(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(score);
    if (isNaN(num) || num < 0) {
      setError('Please enter a valid score (0 or above)');
      return;
    }
    onSave(team.id, num);
    onClose();
  };

  return createPortal(
    <div
      className="modal-overlay modal-open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>✏️ Edit Score</h3>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <p style={{ color: 'var(--text-secondary)', marginBottom: '16px' }}>
            Team: <strong style={{ color: 'var(--text-primary)' }}>{team.teamName}</strong>
          </p>
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>New Score</label>
              <input
                type="number"
                min="0"
                value={score}
                onChange={e => { setScore(e.target.value); setError(''); }}
                autoFocus
                style={{ fontSize: '18px', textAlign: 'center' }}
              />
              {error && (
                <span style={{ color: 'var(--danger)', fontSize: '13px' }}>{error}</span>
              )}
            </div>
            <div className="modal-footer" style={{ padding: 0, marginTop: '16px', borderTop: 'none' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn btn-primary">💾 Save Score</button>
            </div>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
}