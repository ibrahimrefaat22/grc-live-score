import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  memo,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  collection,
  query,
  orderBy,
  onSnapshot,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import {
  sanitizeId,
  getCriteriaForJudge,
} from '../../constants/competitions';
import type { TeamData } from '../../types/competition';

import StandardScoring   from './components/StandardScoring';
import ExpoScoring       from './components/ExpoScoring';
import BilliardsScoring  from './components/BilliardsScoring';
import RampRushScoring   from './components/RampRushScoring';
import LineRacersScoring from './components/LineRacersScoring';
import TugOfWarScoring   from './components/TugOfWarScoring';

// ═══════════════════════════════════════
// Types that manage their own team selector
// ═══════════════════════════════════════
const SELF_SELECTING_TYPES = new Set([
  'billiards',
  'tug_of_war',
  'line_racers',
]);

// ═══════════════════════════════════════
// Sort teams: scored first, then by score desc, then unscored
// Pure function — outside component
// ═══════════════════════════════════════
function sortTeams(teams: TeamData[]): TeamData[] {
  const withScore    = teams
    .filter((t) => t.score != null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const withoutScore = teams.filter((t) => t.score == null);
  return [...withScore, ...withoutScore];
}

// ═══════════════════════════════════════
// Medal helper — pure, outside component
// ═══════════════════════════════════════
function getMedalClass(
  rank: number,
  hasScore: boolean
): 'gold' | 'silver' | 'bronze' | '' {
  if (!hasScore) return '';
  if (rank === 1) return 'gold';
  if (rank === 2) return 'silver';
  if (rank === 3) return 'bronze';
  return '';
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function JudgeLayout() {
  const { user, logout } = useAuth();
  const { showToast }    = useUI();
  const navigate         = useNavigate();

  const [teams, setTeams]               = useState<TeamData[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState('');

  // Body class
  useEffect(() => {
    document.body.classList.add('page-judge');
    return () => document.body.classList.remove('page-judge');
  }, []);

  // ═══════════════════════════════════════
  // Real-time teams listener
  // ═══════════════════════════════════════
  useEffect(() => {
    if (!user?.assignedCompetition || !user?.assignedCategory) return;

    const compId = sanitizeId(user.assignedCompetition);
    const catId  = sanitizeId(user.assignedCategory);

    const q = query(
      collection(
        db,
        'scores',
        compId,
        'categories',
        catId,
        'teams'
      ),
      orderBy('score', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: TeamData[] = snapshot.docs.map(
          (docSnap) =>
            ({ id: docSnap.id, ...docSnap.data() } as TeamData)
        );
        setTeams(sortTeams(list));
      },
      (error) => {
        console.error('[JudgeLayout] Teams listener error:', error);
        showToast('Error loading teams.', 'error');
      }
    );

    return () => unsubscribe();
  }, [user?.assignedCompetition, user?.assignedCategory, showToast]);

  // ═══════════════════════════════════════
  // Memoized values
  // ═══════════════════════════════════════
  const criteria = useMemo(
    () =>
      getCriteriaForJudge(
        user?.assignedCompetition ?? '',
        user?.assignedCategory
      ),
    [user?.assignedCompetition, user?.assignedCategory]
  );

  const competitionType = useMemo(() => {
    if (!criteria) return 'standard';
    return 'kind' in criteria ? criteria.kind : 'standard';
  }, [criteria]);

  const hasOwnTeamSelector = useMemo(
    () => SELF_SELECTING_TYPES.has(competitionType),
    [competitionType]
  );

  // ═══════════════════════════════════════
  // Handlers
  // ═══════════════════════════════════════
  const handleLogout = useCallback(async () => {
    await logout();
    navigate('/login', { replace: true });
  }, [logout, navigate]);

  const handleTeamSelect = useCallback((teamId: string) => {
    setSelectedTeamId(teamId);
    document
      .getElementById('scoring-section')
      ?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const handleTeamChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setSelectedTeamId(e.target.value);
    },
    []
  );

  if (!user) return null;

  // ═══════════════════════════════════════
  // Scoring interface switcher
  // ═══════════════════════════════════════
  const baseProps = {
    judge: user,
    teams,
    competition: user.assignedCompetition ?? '',
    category:    user.assignedCategory    ?? '',
  };

  const renderScoringInterface = () => {
    if (!user.assignedCompetition || !user.assignedCategory) {
      return (
        <div
          className="card"
          style={{ padding: 20, textAlign: 'center' }}
        >
          ⚠️ No competition assigned. Please contact admin.
        </div>
      );
    }

    switch (competitionType) {
      case 'tabs':
        return (
          <ExpoScoring {...baseProps} teamId={selectedTeamId} />
        );
      case 'billiards':
        return <BilliardsScoring {...baseProps} />;
      case 'ramp_rush':
        return (
          <RampRushScoring {...baseProps} teamId={selectedTeamId} />
        );
      case 'line_racers':
        return <LineRacersScoring {...baseProps} />;
      case 'tug_of_war':
        return <TugOfWarScoring {...baseProps} />;
      default:
        return (
          <StandardScoring
            {...baseProps}
            teamId={selectedTeamId}
          />
        );
    }
  };

  // ═══════════════════════════════════════
  // Table headers — memoized
  // ═══════════════════════════════════════
  const tableHeaders = useMemo(() => {
    if (!criteria) {
      return <th style={{ width: 100 }}>Total Score</th>;
    }

    switch (criteria.kind) {
      case 'line_racers':
        return (
          <>
            <th style={{ width: 90 }}>Map 1</th>
            <th style={{ width: 90 }}>Map 2</th>
            <th style={{ width: 100 }}>Best Score</th>
          </>
        );

      case 'standard':
        return (
          <>
            {Array.from({ length: criteria.missions }, (_, i) => (
              <th key={`r${i + 1}`} style={{ width: 70 }}>
                R {i + 1}
              </th>
            ))}
            <th style={{ width: 100 }}>Total Score</th>
          </>
        );

      default:
        return <th style={{ width: 100 }}>Total Score</th>;
    }
  }, [criteria]);

  // ═══════════════════════════════════════
  // Main Render
  // ═══════════════════════════════════════
  return (
    <>
      {/* ── Header ─────────────────────── */}
      <header className="top-header">
        <div className="header-left">
          <span className="header-icon" aria-hidden="true">⚖️</span>
          <h1 className="header-title">Judge Panel</h1>
        </div>
        <div className="header-right">
          <span className="user-pill">
            <span aria-hidden="true">👤</span>
            <span>{user.name}</span>
          </span>
          <button
            className="btn btn-sm btn-danger"
            onClick={handleLogout}
          >
            🚪 Logout
          </button>
        </div>
      </header>

      <main className="judge-content">
        {/* ── Assignment Cards ─────────── */}
        <div className="assignment-cards">
          <AssignmentCard
            label="🏟️ Competition"
            value={user.assignedCompetition}
          />
          <AssignmentCard
            label="📂 Category"
            value={user.assignedCategory}
          />
        </div>

        {/* ── Team Selector ────────────── */}
        {!hasOwnTeamSelector && (
          <div className="card">
            <h2 className="card-title">👥 Select Team</h2>
            <div className="form-group">
              <label htmlFor="judge-team-select">Team</label>
              <select
                id="judge-team-select"
                value={selectedTeamId}
                onChange={handleTeamChange}
              >
                <option value="">
                  {teams.length === 0
                    ? '— Loading teams... —'
                    : '— Select a Team —'}
                </option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teamNumber ? `#${t.teamNumber} — ` : ''}
                    {t.teamName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* ── Scoring Interface ─────────── */}
        <div id="scoring-section">
          {renderScoringInterface()}
        </div>

        {/* ── Current Scores Table ──────── */}
        <div className="card">
          <h2 className="card-title">📊 Current Scores</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 64 }}>Rank</th>
                  <th>Team Name</th>
                  <th style={{ width: 80 }}>Team #</th>
                  {tableHeaders}
                  <th style={{ width: 150 }}>Updated By</th>
                  <th style={{ width: 100 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {teams.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="cell-empty">
                      No teams found for your assigned category.
                    </td>
                  </tr>
                ) : (
                  teams.map((team, index) => (
                    <TeamRow
                      key={team.id}
                      team={team}
                      rank={index + 1}
                      criteria={criteria}
                      onSelect={handleTeamSelect}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </>
  );
}

// ═══════════════════════════════════════
// Sub-components — memoized
// ═══════════════════════════════════════
const AssignmentCard = memo(function AssignmentCard({
  label,
  value,
}: {
  label: string;
  value?: string;
}) {
  return (
    <div className="info-card">
      <span className="info-label">{label}</span>
      <span className="info-value">{value || '—'}</span>
    </div>
  );
});

interface TeamRowProps {
  team: TeamData;
  rank: number;
  criteria: ReturnType<typeof getCriteriaForJudge>;
  onSelect: (id: string) => void;
}

const TeamRow = memo(function TeamRow({
  team,
  rank,
  criteria,
  onSelect,
}: TeamRowProps) {
  const hasScore  = team.score != null;
  const medal     = getMedalClass(rank, hasScore);

  const renderScoreCells = () => {
    if (criteria?.kind === 'line_racers') {
      return (
        <>
          <td>
            <span className="text-muted">
              {team.map1Score ?? '—'}
            </span>
          </td>
          <td>
            <span className="text-muted">
              {team.map2Score ?? '—'}
            </span>
          </td>
          <td>
            <span className={`score-display ${medal}`}>
              {hasScore ? team.score : '—'}
            </span>
          </td>
        </>
      );
    }

    if (criteria?.kind === 'standard' && criteria.missions > 0) {
      return (
        <>
          {Array.from({ length: criteria.missions }, (_, i) => {
            const mScore = team[`mission${i + 1}Score`] as
              | number
              | null
              | undefined;
            return (
              <td key={`m${i + 1}`}>
                <span
                  className="text-muted"
                  style={{ fontSize: 13, fontWeight: 'bold' }}
                >
                  {mScore != null ? mScore : '—'}
                </span>
              </td>
            );
          })}
          <td>
            <span className={`score-display ${medal}`}>
              {hasScore ? team.score : '—'}
            </span>
          </td>
        </>
      );
    }

    return (
      <td>
        <span className={`score-display ${medal}`}>
          {hasScore ? (
            team.score
          ) : (
            <span className="text-muted">Not scored</span>
          )}
        </span>
      </td>
    );
  };

  return (
    <tr>
      <td>
        <span className={`rank-circle ${medal}`}>{rank}</span>
      </td>
      <td>
        <div style={{ fontWeight: 700 }}>{team.teamName}</div>
      </td>
      <td>
        <span className="text-muted">
          {team.teamNumber || '—'}
        </span>
      </td>
      {renderScoreCells()}
      <td className="cell-email">{team.updatedBy || '—'}</td>
      <td>
        <button
          className="btn btn-xs btn-outline-primary"
          onClick={() => onSelect(team.id)}
          aria-label={`Score team ${team.teamName}`}
        >
          📝 Score
        </button>
      </td>
    </tr>
  );
});