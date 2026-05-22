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

interface MatchRecord {
  matchId: string;
  matchStage: string;
  team1Id: string;
  team1Name: string;
  team2Id: string;
  team2Name: string;
  team1Wins: number;
  team2Wins: number;
  winnerId: string | null;
  winnerName: string;
  localTime: number;
  [key: string]: unknown;
}

type PullResult = 'team1' | 'team2' | 'none';

// ═══════════════════════════════════════
// Constants
// ═══════════════════════════════════════
const STAGE_ORDER = [
  'Final',
  'Round 3',
  'Round 2',
  'Round 1',
  'Match',
] as const;

const MATCH_STAGES = [
  'Round 1',
  'Round 2',
  'Round 3',
  'Final Match',
] as const;

const INITIAL_PULLS: PullResult[] = ['none', 'none', 'none'];

// ═══════════════════════════════════════
// Pure helpers
// ═══════════════════════════════════════
function towCalculator(
  teamId: string,
  missions: { id: string; data: Record<string, unknown> }[]
): number {
  return missions.reduce((total, { id, data }) => {
    if (!id.startsWith('tow_')) return total;
    const matchWin = data.winnerId === teamId ? 100 : 0;
    const pullWins =
      data.team1Id === teamId
        ? ((data.team1Wins as number) || 0)
        : data.team2Id === teamId
          ? ((data.team2Wins as number) || 0)
          : 0;
    return total + matchWin + pullWins;
  }, 0);
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function TugOfWarScoring({
  judge,
  teams,
  competition,
  category,
}: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();
  const { compId, catId, logAudit } = useScoreData(competition, category);

  const [matchStage, setMatchStage]     = useState<string>(MATCH_STAGES[0]);
  const [team1Id, setTeam1Id]           = useState('');
  const [team2Id, setTeam2Id]           = useState('');
  const [pulls, setPulls]               = useState<PullResult[]>([...INITIAL_PULLS]);
  const [deleteTarget, setDeleteTarget] = useState<MatchRecord | null>(null);

  const {
    history,
    isLoading: historyLoading,
    loadHistory,
  } = useMatchHistory<MatchRecord>(competition, category, 'tow_');

  // ═══════════════════════════════════════
  // Derived values
  // ═══════════════════════════════════════
  const team1 = useMemo(
    () => teams.find((t) => t.id === team1Id),
    [teams, team1Id]
  );
  const team2 = useMemo(
    () => teams.find((t) => t.id === team2Id),
    [teams, team2Id]
  );

  const team1Name = team1?.teamName ?? 'Team 1';
  const team2Name = team2?.teamName ?? 'Team 2';

  const { team1Wins, team2Wins } = useMemo(() => ({
    team1Wins: pulls.filter((p) => p === 'team1').length,
    team2Wins: pulls.filter((p) => p === 'team2').length,
  }), [pulls]);

  const winnerDisplay = useMemo(() => {
    if (!team1Id || !team2Id || team1Id === team2Id) return '—';
    if (team1Wins >= 2) return `🏆 Winner: ${team1Name}`;
    if (team2Wins >= 2) return `🏆 Winner: ${team2Name}`;
    return '—';
  }, [team1Id, team2Id, team1Wins, team2Wins, team1Name, team2Name]);

  const groupedHistory = useMemo(() => {
    return history.reduce<Record<string, MatchRecord[]>>(
      (acc, match) => {
        const stage = match.matchStage || 'Match';
        if (!acc[stage]) acc[stage] = [];
        acc[stage].push(match);
        return acc;
      },
      {}
    );
  }, [history]);

  // Load history
  useEffect(() => {
    if (teams.length > 0) void loadHistory(teams);
  }, [teams, loadHistory]);

  // ═══════════════════════════════════════
  // Recalculate total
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

      const total = towCalculator(teamId, missions);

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
  // Submit
  // ═══════════════════════════════════════
  const handleSubmit = useCallback(async () => {
    if (!team1Id || !team2Id) {
      showToast('Select both teams.', 'error');
      return;
    }
    if (team1Id === team2Id) {
      showToast('Select two different teams.', 'error');
      return;
    }
    if (team1Wins === 0 && team2Wins === 0) {
      showToast('Please select a winner for at least one pull.', 'error');
      return;
    }

    const winnerId =
      team1Wins > team2Wins ? team1Id :
      team2Wins > team1Wins ? team2Id : null;

    const winnerName =
      winnerId === team1Id ? team1Name :
      winnerId === team2Id ? team2Name : 'Draw';

    showSpinner();

    try {
      const matchId   = `tow_${Date.now()}`;
      const matchData = {
        matchId,
        matchStage,
        team1Id,
        team1Name,
        team2Id,
        team2Name,
        rounds: pulls,
        team1Wins,
        team2Wins,
        winnerId,
        winnerName,
        judgeId: judge.uid,
        judgeName: judge.name,
        timestamp: serverTimestamp(),
        localTime: Date.now(),
      };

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
          matchId
        );

      await Promise.all([
        setDoc(missionRef(team1Id), matchData),
        setDoc(missionRef(team2Id), matchData),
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
        teamName: `${team1Name} vs ${team2Name}`,
        action: 'tug_of_war_match',
        winnerName,
      });

      showToast(`Match saved! Winner: ${winnerName}`, 'success');
      setTeam1Id('');
      setTeam2Id('');
      setPulls([...INITIAL_PULLS]);
      await loadHistory(teams);
    } catch (err) {
      handleFirestoreError(err, 'TugOfWar:submit', showToast);
    } finally {
      hideSpinner();
    }
  }, [
    team1Id, team2Id, team1Wins, team2Wins,
    team1Name, team2Name, matchStage, pulls,
    teams, judge, competition, category,
    compId, catId, recalculateTotal, logAudit,
    loadHistory, showToast, showSpinner, hideSpinner,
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
      handleFirestoreError(err, 'TugOfWar:delete', showToast);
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
  // Pull change handler
  // ═══════════════════════════════════════
  const handlePullChange = useCallback(
    (index: number, value: PullResult) => {
      setPulls((prev) => {
        const next = [...prev];
        next[index] = value;
        return next;
      });
    },
    []
  );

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
        <h2 className="card-title">🛡️ Tug of War Match</h2>

        <div className="form-group" style={{ marginBottom: 20 }}>
          <label htmlFor="tow-stage">Match Stage</label>
          <select
            id="tow-stage"
            value={matchStage}
            onChange={(e) => setMatchStage(e.target.value)}
          >
            {MATCH_STAGES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        {/* Teams VS Row */}
        <div className="teams-vs-row">
          <TeamSelect
            id="tow-team1"
            label="Team 1"
            value={team1Id}
            otherValue={team2Id}
            teams={teams}
            onChange={setTeam1Id}
          />
          <span className="vs-label">VS</span>
          <TeamSelect
            id="tow-team2"
            label="Team 2"
            value={team2Id}
            otherValue={team1Id}
            teams={teams}
            onChange={setTeam2Id}
          />
        </div>

        {/* Pulls */}
        <div className="pulls-container">
          <h4 className="pulls-title">
            Select Winner for Each Pull
          </h4>
          {([0, 1, 2] as const).map((i) => (
            <PullRow
              key={i}
              index={i}
              value={pulls[i]}
              team1Name={team1Name}
              team2Name={team2Name}
              onChange={handlePullChange}
            />
          ))}
        </div>

        <div className="winner-display" aria-live="polite">
          {winnerDisplay}
        </div>

        <button
          className="btn btn-primary btn-block"
          onClick={handleSubmit}
        >
          💾 Save Match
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
                <th>🏆 Winner</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr>
                  <td colSpan={5} className="cell-empty">
                    {historyLoading
                      ? 'Loading history...'
                      : 'No matches played yet.'}
                  </td>
                </tr>
              ) : (
                STAGE_ORDER.filter((s) => groupedHistory[s]).flatMap(
                  (stage) => [
                    <tr key={`h-${stage}`}>
                      <td colSpan={5} className="round-header-cell">
                        🏁 {stage} 🏁
                      </td>
                    </tr>,
                    ...groupedHistory[stage].map((match) => (
                      <TowHistoryRow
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
// Sub-components — all memoized
// ═══════════════════════════════════════
const TeamSelect = memo(function TeamSelect({
  id,
  label,
  value,
  otherValue,
  teams,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  otherValue: string;
  teams: TeamData[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="form-group" style={{ flex: 1 }}>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">— Select Team —</option>
        {teams.map((t) => (
          <option
            key={t.id}
            value={t.id}
            disabled={t.id === otherValue}
          >
            {t.teamNumber ? `#${t.teamNumber} — ` : ''}
            {t.teamName}
          </option>
        ))}
      </select>
    </div>
  );
});

const PullRow = memo(function PullRow({
  index,
  value,
  team1Name,
  team2Name,
  onChange,
}: {
  index: number;
  value: PullResult;
  team1Name: string;
  team2Name: string;
  onChange: (index: number, value: PullResult) => void;
}) {
  return (
    <div className="pull-row">
      <span className="pull-label">Pull {index + 1}</span>
      <label className="pull-option">
        <input
          type="radio"
          name={`pull-${index}`}
          checked={value === 'team1'}
          onChange={() => onChange(index, 'team1')}
        />{' '}
        🔵 {team1Name}
      </label>
      <label className="pull-option">
        <input
          type="radio"
          name={`pull-${index}`}
          checked={value === 'none'}
          onChange={() => onChange(index, 'none')}
        />{' '}
        ⚪ Draw/None
      </label>
      <label className="pull-option">
        <input
          type="radio"
          name={`pull-${index}`}
          checked={value === 'team2'}
          onChange={() => onChange(index, 'team2')}
        />{' '}
        🔴 {team2Name}
      </label>
    </div>
  );
});

const TowHistoryRow = memo(function TowHistoryRow({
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
        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
          ({match.team1Wins} pulls)
        </span>
      </td>
      <td>
        🔴 {match.team2Name}
        <br />
        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
          ({match.team2Wins} pulls)
        </span>
      </td>
      <td style={{ fontWeight: 'bold', color: 'var(--accent)' }}>
        {match.winnerName}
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