import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../hooks/useScrollLock';
import type { TeamData } from '../types/competition';

interface Props {
  team: TeamData;
  onSave: (teamId: string, newScore: number) => void;
  onClose: () => void;
}

export function EditScoreModal({ team, onSave, onClose }: Props) {
  const [score, setScore] = useState(() => String(team.score ?? 0));
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useScrollLock(true);

  // Auto-focus + select all on mount
  useEffect(() => {
    const input = inputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, []);

  // Escape to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const validate = useCallback(
    (value: string): number | null => {
      const trimmed = value.trim();

      if (trimmed === '') {
        setError('Score is required.');
        return null;
      }

      const num = Number(trimmed);

      if (!Number.isFinite(num)) {
        setError('Please enter a valid number.');
        return null;
      }

      if (num < 0) {
        setError('Score cannot be negative.');
        return null;
      }

      return num;
    },
    []
  );

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();

      const validScore = validate(score);
      if (validScore === null) return;

      onSave(team.id, validScore);
      onClose();
    },
    [score, team.id, onSave, onClose, validate]
  );

  const handleScoreChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setScore(e.target.value);
      if (error) setError('');
    },
    [error]
  );

  const handleOverlayClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose]
  );

  return createPortal(
    <div
      className="modal-overlay modal-open"
      onClick={handleOverlayClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-score-title"
    >
      <div className="modal-card" onClick={stopPropagation}>
        <div className="modal-header">
          <h3 id="edit-score-title">✏️ Edit Score</h3>
          <button
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>

        <div className="modal-body">
          <p style={{ color: 'var(--text-secondary)', marginBottom: 16 }}>
            Team:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {team.teamName}
            </strong>
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group">
              <label htmlFor="edit-score-input">New Score</label>
              <input
                ref={inputRef}
                id="edit-score-input"
                type="number"
                min="0"
                step="1"
                value={score}
                onChange={handleScoreChange}
                style={{ fontSize: 18, textAlign: 'center' }}
                aria-invalid={!!error}
                aria-describedby={error ? 'edit-score-error' : undefined}
              />
              {error && (
                <span
                  id="edit-score-error"
                  role="alert"
                  style={{ color: 'var(--danger)', fontSize: 13 }}
                >
                  {error}
                </span>
              )}
            </div>

            <div
              className="modal-footer"
              style={{ padding: 0, marginTop: 16, borderTop: 'none' }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                💾 Save Score
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
}

function stopPropagation(e: React.MouseEvent) {
  e.stopPropagation();
}