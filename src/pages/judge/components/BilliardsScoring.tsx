import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  memo,
} from 'react';
import {
  doc,
  setDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  collection,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useUI } from '../../../context/UIContext';
import { useScoreData } from '../../../hooks/useScoreData';
import { useMatchHistory } from '../../../hooks/useMatchHistory';
import { handleFirestoreError } from '../../../lib/errorHandler';
import type { UserProfile, TeamData } from '../../../types/competition';
import { ConfirmModal } from '../../../components/ConfirmModal';

// ═══════════════════════════════════════
// Types
// ═══════════════════════════════════════
interface Props {
  judge: UserProfile;
  teams: TeamData[];
  competition: string;
  category: string;
}

interface TeamStats {
  balls: number;
  eightBall: boolean;
  time: number;
  penEarly: string;
  penContact: string;
  penInterf: string;
  penBlock: string;
}

interface MatchRecord {
  matchId: string;
  round: string;
  team1Id: string;
  team1Name: string;
  team1Score: number;
  team2Id: string;
  team2Name: string;
  team2Score: number;
  localTime: number;
  [key: string]: unknown;
}

// ═══════════════════════════════════════
// Constants
// ═══════════════════════════════════════
const DEFAULT_STATS: Readonly<TeamStats> = {
  balls: 0,
  eightBall: false,
  time: 0,
  penEarly: '',
  penContact: '',
  penInterf: '',
  penBlock: '',
};

const ROUND_ORDER = [
  'Final',
  '3rd Place Match',
  'Semi-Final',
  'Round 3 (Top 6)',
  'Round 2',
  'Round 1',
] as const;

const MATCH_STAGES = [
  'Round 1',
  'Round 2',
  'Round 3 (Top 6 Teams)',
  'Semi-Final',
  '3rd Place Match',
  'Final Match',
] as const;

// ═══════════════════════════════════════
// Pure score calculator
// ═══════════════════════════════════════
function calculateBilliardsScore(stats: TeamStats): number {
  const balls      = Math.min(Math.max(stats.balls, 0), 7);
  const eightBall  = stats.eightBall ? 1 : 0;
  const time       = Math.min(Math.max(stats.time, 0), 300);
  const baseScore  = 5 * balls + 10 * eightBall;
  const bonus =
    balls === 7 && eightBall === 1 && time > 0
      ? Math.round((time / 300) * baseScore)
      : 0;
  return baseScore + bonus;
}

// ═══════════════════════════════════════
// Total calculator for recalculation
// ═══════════════════════════════════════
function billiardsCalculator(
  teamId: string,
  missions: { id: string; data: Record<string, unknown> }[]
): number {
  return missions.reduce((total, { id, data }) => {
    if (!id.startsWith('b_match_')) return total;
    if (data.team1Id === teamId) return total + ((data.team1Score as number) || 0);
    if (data.team2Id === teamId) return total + ((data.team2Score as number) || 0);
    return total;
  }, 0);
}

// ═══════════════════════════════════════
// Main Component
// ═══════════════════════════════════════
export default function BilliardsScoring({
  judge,
  teams,
  competition,
  category,
}: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();
  const { compId, catId, logAudit } = useScoreData(competition, category);

  const [matchStage, setMatchStage] = useState<string>(MATCH_STAGES[0]);
  const [team1Id, setTeam1Id]       = useState('');
  const [team2Id, setTeam2Id]       = useState('');
  const [t1Stats, setT1Stats]       = useState<TeamStats>({ ...DEFAULT_STATS });
  const [t2Stats, setT2Stats]       = useState<TeamStats>({ ...DEFAULT_STATS });
  const [deleteTarget, setDeleteTarget] = useState<MatchRecord | null>(null);

  const {
    history,
    isLoading: historyLoading,
    loadHistory,
  } = useMatchHistory<MatchRecord>(competition, category, 'b_match_');

  // ═══════════════════════════════════════
  // Scores — memoized
  // ═══════════════════════════════════════
  const t1Score = useMemo(
    () => calculateBilliardsScore(t1Stats),
    [t1Stats]
  );
  const t2Score = useMemo(
    () => calculateBilliardsScore(t2Stats),
    [t2Stats]
  );

  // ═══════════════════════════════════════
  // Grouped history — memoized
  // ═══════════════════════════════════════
  const groupedHistory = useMemo(() => {
    return history.reduce<Record<string, MatchRecord[]>>(
      (acc, match) => {
        const round = match.round || 'Match';
        if (!acc[round]) acc[round] = [];
        acc[round].push(match);
        return acc;
      },
      {}
    );
  }, [history]);

  // Load history when teams change
  useEffect(() => {
    if (teams.length > 0) void loadHistory(teams);
  }, [teams, loadHistory]);

  // ═══════════════════════════════════════
  // Recalculate team total
  // ═══════════════════════════════════════
  const recalculateTotal = useCallback(
    async (teamId: string): Promise<void> => {
      const snapshot = await getDocs(
        collection(
          db,
          'scores',
          compId,
          'categories',
          catId,
          'teams',
          teamId,
          'missions'
        )
      );

      const missions = snapshot.docs.map((d) => ({
        id: d.id,
        data: d.data() as Record<string, unknown>,
      }));

      const total = billiardsCalculator(teamId, missions);

      await updateDoc(
        doc(db, 'scores', compId, 'categories', catId, 'teams', teamId),
        {
          score: total,
          lastUpdated: serverTimestamp(),
          updatedBy: judge.name,
        }
      );
    },
    [compId, catId, judge.name]
  );

  // ═══════════════════════════════════════
  // Reset form
  // ═══════════════════════════════════════
  const resetForm = useCallback(() => {
    setT1Stats({ ...DEFAULT_STATS });
    setT2Stats({ ...DEFAULT_STATS });
    setTeam1Id('');
    setTeam2Id('');
  }, []);

  // ═══════════════════════════════════════
  // Submit match
  // ═══════════════════════════════════════
  const handleSubmit = useCallback(async () => {
    if (!team1Id || !team2Id) {
      showToast('Please select both teams.', 'error');
      return;
    }
    if (team1Id === team2Id) {
      showToast('Select two different teams.', 'error');
      return;
    }

    const t1 = teams.find((t) => t.id === team1Id);
    const t2 = teams.find((t) => t.id === team2Id);
    if (!t1 || !t2) return;

    showSpinner();

    try {
      const matchId = `b_match_${Date.now()}`;

      const buildStats = (stats: TeamStats) => ({
        ballsPocketed: Math.min(stats.balls, 7),
        eightBall: stats.eightBall,
        timeRemaining: Math.min(stats.time, 300),
        penalties: {
          earlyEightBall: stats.penEarly,
          excessiveContact: stats.penContact,
          manualInterference: stats.penInterf,
          blockOpponent: stats.penBlock,
        },
      });

      const matchData = {
        matchId,
        round: matchStage,
        team1Id,
        team1Name: t1.teamName,
        team1Stats: buildStats(t1Stats),
        team1Score: t1Score,
        team2Id,
        team2Name: t2.teamName,
        team2Stats: buildStats(t2Stats),
        team2Score: t2Score,
        judgeId: judge.uid,
        judgeName: judge.name,
        timestamp: serverTimestamp(),
        localTime: Date.now(),
      };

      const missionPath = (teamId: string) =>
        doc(
          db,
          'scores',
          compId,
          'categories',
          catId,
          'teams',
          teamId,
          'missions',
          matchId
        );

      await Promise.all([
        setDoc(missionPath(team1Id), matchData),
        setDoc(missionPath(team2Id), matchData),
      ]);

      await Promise.all([
        recalculateTotal(team1Id),
        recalculateTotal(team2Id),
      ]);

      await logAudit({
        judgeName: judge.name,
        judgeId: judge.uid,
        competition,
        category,
        teamName: `${t1.teamName} vs ${t2.teamName}`,
        action: 'billiards_match',
      });

      showToast('Match saved!', 'success');
      resetForm();
      await loadHistory(teams);
    } catch (err) {
      handleFirestoreError(err, 'Billiards:submit', showToast);
    } finally {
      hideSpinner();
    }
  }, [
    team1Id, team2Id, t1Stats, t2Stats, t1Score, t2Score,
    matchStage, teams, judge, competition, category,
    compId, catId, recalculateTotal, logAudit,
    loadHistory, resetForm, showToast, showSpinner, hideSpinner,
  ]);

  // ═══════════════════════════════════════
  // Delete match
  // ═══════════════════════════════════════
  const handleDeleteMatch = useCallback(async () => {
    if (!deleteTarget) return;

    showSpinner();
    try {
      const missionRef = (teamId: string) =>
        doc(
          db,
          'scores',
          compId,
          'categories',
          catId,
          'teams',
          teamId,
          'missions',
          deleteTarget.matchId
        );

      await Promise.all([
        deleteDoc(missionRef(deleteTarget.team1Id)),
        deleteDoc(missionRef(deleteTarget.team2Id)),
      ]);

      await Promise.all([
        recalculateTotal(deleteTarget.team1Id),
        recalculateTotal(deleteTarget.team2Id),
      ]);

      showToast('Match deleted.', 'success');
      await loadHistory(teams);
    } catch (err) {
      handleFirestoreError(err, 'Billiards:delete', showToast);
    } finally {
      hideSpinner();
      setDeleteTarget(null);
    }
  }, [
    deleteTarget, compId, catId, teams,
    recalculateTotal, loadHistory,
    showToast, showSpinner, hideSpinner,
  ]);

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <>
      {deleteTarget && (
        <ConfirmModal
          title="Delete Match?"
          message={`Delete the match between ${deleteTarget.team1Name} and ${deleteTarget.team2Name}?`}
          confirmText="Yes, Delete"
          danger
          onConfirm={handleDeleteMatch}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      <div className="card">
        <h2 className="card-title">
          🎱 Billiards Match Recorder (1 vs 1)
        </h2>

        <div className="form-group" style={{ marginBottom: 20 }}>
          <label htmlFor="billiards-stage">Match Stage (Round)</label>
          <select
            id="billiards-stage"
            value={matchStage}
            onChange={(e) => setMatchStage(e.target.value)}
          >
            {MATCH_STAGES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="teams-panels-row">
          <TeamPanel
            color="accent"
            label="Team 1"
            teamId={team1Id}
            otherTeamId={team2Id}
            stats={t1Stats}
            score={t1Score}
            teams={teams}
            onTeamChange={setTeam1Id}
            onStatsChange={setT1Stats}
          />
          <TeamPanel
            color="danger"
            label="Team 2"
            teamId={team2Id}
            otherTeamId={team1Id}
            stats={t2Stats}
            score={t2Score}
            teams={teams}
            onTeamChange={setTeam2Id}
            onStatsChange={setT2Stats}
          />
        </div>

        <button
          className="btn btn-primary btn-block"
          style={{ marginTop: 20, fontSize: 16 }}
          onClick={handleSubmit}
        >
          ⚔️ Save Match Scores
        </button>
      </div>

      {/* Match History */}
      <div className="card" style={{ marginTop: 20 }}>
        <h2 className="card-title">📜 Match History</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>🔵 Team 1</th>
                <th>🔴 Team 2</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr>
                  <td colSpan={4} className="cell-empty">
                    {historyLoading
                      ? 'Loading history...'
                      : 'No matches recorded yet.'}
                  </td>
                </tr>
              ) : (
                ROUND_ORDER.filter((r) => groupedHistory[r]).flatMap(
                  (round) => [
                    <tr key={`header-${round}`}>
                      <td colSpan={4} className="round-header-cell">
                        🏁 {round} 🏁
                      </td>
                    </tr>,
                    ...groupedHistory[round].map((match) => (
                      <MatchHistoryRow
                        key={match.matchId}
                        match={match}
                        onDelete={setDeleteTarget}
                      />
                    )),
                  ]
                )
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

// ═══════════════════════════════════════
// TeamPanel — memoized sub-component
// ═══════════════════════════════════════
interface TeamPanelProps {
  color: 'accent' | 'danger';
  label: string;
  teamId: string;
  otherTeamId: string;
  stats: TeamStats;
  score: number;
  teams: TeamData[];
  onTeamChange: (id: string) => void;
  onStatsChange: (s: TeamStats) => void;
}

const TeamPanel = memo(function TeamPanel({
  color,
  label,
  teamId,
  otherTeamId,
  stats,
  score,
  teams,
  onTeamChange,
  onStatsChange,
}: TeamPanelProps) {
  const colorVar = `var(--${color})`;
  const emoji = color === 'accent' ? '🔵' : '🔴';

  return (
    <div className="billiards-team-panel">
      <h3
        className="billiards-team-title"
        style={{ borderBottomColor: colorVar, color: colorVar }}
      >
        {emoji} {label}
      </h3>

      <div className="form-group">
        <label>Select {label}</label>
        <select
          value={teamId}
          onChange={(e) => onTeamChange(e.target.value)}
        >
          <option value="">— Select Team —</option>
          {teams.map((t) => (
            <option
              key={t.id}
              value={t.id}
              disabled={t.id === otherTeamId}
            >
              {t.teamNumber ? `#${t.teamNumber} — ` : ''}
              {t.teamName}
            </option>
          ))}
        </select>
      </div>

      <div className="form-row">
        <div className="form-group flex-1">
          <label>Balls Pocketed (0–7)</label>
          <input
            type="number"
            min={0}
            max={7}
            value={stats.balls}
            onChange={(e) =>
              onStatsChange({
                ...stats,
                balls: Number(e.target.value),
              })
            }
          />
        </div>
        <div className="form-group flex-1 checkbox-group">
          <input
            type="checkbox"
            id={`8ball-${label}`}
            checked={stats.eightBall}
            onChange={(e) =>
              onStatsChange({
                ...stats,
                eightBall: e.target.checked,
              })
            }
          />
          <label
            htmlFor={`8ball-${label}`}
            style={{ textTransform: 'none', letterSpacing: 0 }}
          >
            8-Ball Pocketed?
          </label>
        </div>
      </div>

      <div className="form-group">
        <label>Time Remaining (Sec)</label>
        <input
          type="number"
          min={0}
          max={300}
          value={stats.time}
          onChange={(e) =>
            onStatsChange({ ...stats, time: Number(e.target.value) })
          }
        />
      </div>

      <p className="penalties-label">Penalties (Record Only)</p>
      <div className="form-row">
        <PenaltyInput
          label="Early 8-Ball"
          value={stats.penEarly}
          onChange={(v) => onStatsChange({ ...stats, penEarly: v })}
        />
        <PenaltyInput
          label="Excessive Contact"
          value={stats.penContact}
          onChange={(v) => onStatsChange({ ...stats, penContact: v })}
        />
      </div>
      <div className="form-row">
        <PenaltyInput
          label="Manual Interf."
          value={stats.penInterf}
          onChange={(v) => onStatsChange({ ...stats, penInterf: v })}
        />
        <PenaltyInput
          label="Block Opponent"
          value={stats.penBlock}
          onChange={(v) => onStatsChange({ ...stats, penBlock: v })}
        />
      </div>

      <div
        className="match-score-display"
        style={{ borderColor: colorVar }}
      >
        <span>Match Score: </span>
        <span
          style={{
            color: colorVar,
            fontSize: 24,
            fontWeight: 900,
          }}
        >
          {score}
        </span>
      </div>
    </div>
  );
});

// ═══════════════════════════════════════
// PenaltyInput — tiny reusable component
// ═══════════════════════════════════════
const PenaltyInput = memo(function PenaltyInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="form-group flex-1">
      <label>{label}</label>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Count"
      />
    </div>
  );
});

// ═══════════════════════════════════════
// MatchHistoryRow — memoized
// ═══════════════════════════════════════
const MatchHistoryRow = memo(function MatchHistoryRow({
  match,
  onDelete,
}: {
  match: MatchRecord;
  onDelete: (m: MatchRecord) => void;
}) {
  const time = new Date(match.localTime).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <tr>
      <td>
        <span className="text-muted" style={{ fontWeight: 'bold' }}>
          {time}
        </span>
      </td>
      <td>
        🔵 {match.team1Name}
        <br />
        <strong style={{ color: 'var(--accent)' }}>
          ({match.team1Score} pts)
        </strong>
      </td>
      <td>
        🔴 {match.team2Name}
        <br />
        <strong style={{ color: 'var(--danger)' }}>
          ({match.team2Score} pts)
        </strong>
      </td>
      <td>
        <button
          className="btn btn-xs btn-outline-danger"
          onClick={() => onDelete(match)}
          aria-label={`Delete match between ${match.team1Name} and ${match.team2Name}`}
        >
          🗑️
        </button>
      </td>
    </tr>
  );
});