import { useState, useEffect, useCallback } from 'react';
import { doc, setDoc, getDocs, addDoc, deleteDoc, updateDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useUI } from '../../../context/UIContext';
import { sanitizeId } from '../../../constants/competitions';
import type { UserProfile, TeamData } from '../../../types/competition';
import { ConfirmModal } from '../../../components/ConfirmModal';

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

const defaultStats: TeamStats = {
  balls: 0, eightBall: false, time: 0,
  penEarly: '', penContact: '', penInterf: '', penBlock: '',
};

const ROUND_ORDER = ['Final', '3rd Place Match', 'Semi-Final', 'Round 3 (Top 6)', 'Round 2', 'Round 1'];

const calculateScore = (stats: TeamStats): number => {
  const balls = Math.min(Math.max(stats.balls, 0), 7);
  const eightBall = stats.eightBall ? 1 : 0;
  const time = Math.min(Math.max(stats.time, 0), 300);
  const baseScore = 5 * balls + 10 * eightBall;
  const bonus = (balls === 7 && eightBall === 1 && time > 0)
    ? Math.round((time / 300) * baseScore)
    : 0;
  return baseScore + bonus;
};

export default function BilliardsScoring({ judge, teams, competition, category }: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [matchStage, setMatchStage] = useState('Round 1');
  const [team1Id, setTeam1Id] = useState('');
  const [team2Id, setTeam2Id] = useState('');
  const [t1Stats, setT1Stats] = useState<TeamStats>({ ...defaultStats });
  const [t2Stats, setT2Stats] = useState<TeamStats>({ ...defaultStats });
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<MatchRecord | null>(null);

  const compId = sanitizeId(competition);
  const catId = sanitizeId(category);

  const t1Score = calculateScore(t1Stats);
  const t2Score = calculateScore(t2Stats);

  const loadHistory = useCallback(async () => {
    const matchMap: Record<string, MatchRecord> = {};
    try {
      await Promise.all(
        teams.map(async (team) => {
          const mSnap = await getDocs(
            collection(db, 'scores', compId, 'categories', catId, 'teams', team.id, 'missions')
          );
          mSnap.forEach(d => {
            if (d.id.startsWith('b_match_')) {
              matchMap[d.id] = d.data() as MatchRecord;
            }
          });
        })
      );
    } catch (err) {
      console.error('History error:', err);
    }
    setHistory(Object.values(matchMap).sort((a, b) => (b.localTime || 0) - (a.localTime || 0)));
  }, [teams, compId, catId]);

  useEffect(() => {
    if (teams.length > 0) loadHistory();
  }, [teams, loadHistory]);

  const recalculateTotal = async (teamId: string) => {
    const mSnap = await getDocs(
      collection(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions')
    );
    let total = 0;
    mSnap.forEach(d => {
      if (d.id.startsWith('b_match_')) {
        const data = d.data();
        if (data.team1Id === teamId) total += data.team1Score;
        else if (data.team2Id === teamId) total += data.team2Score;
      }
    });
    await updateDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', teamId), {
      score: total,
      lastUpdated: serverTimestamp(),
      updatedBy: judge.name,
    });
  };

  const handleSubmit = async () => {
    if (!team1Id || !team2Id) { showToast('Please select both teams.', 'error'); return; }
    if (team1Id === team2Id) { showToast('Select two different teams.', 'error'); return; }

    const t1 = teams.find(t => t.id === team1Id);
    const t2 = teams.find(t => t.id === team2Id);
    if (!t1 || !t2) return;

    showSpinner();
    try {
      const matchId = 'b_match_' + Date.now();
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
        matchId, round: matchStage,
        team1Id, team1Name: t1.teamName, team1Stats: buildStats(t1Stats), team1Score: t1Score,
        team2Id, team2Name: t2.teamName, team2Stats: buildStats(t2Stats), team2Score: t2Score,
        judgeId: judge.uid, judgeName: judge.name,
        timestamp: serverTimestamp(), localTime: Date.now(),
      };

      await Promise.all([
        setDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', team1Id, 'missions', matchId), matchData),
        setDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', team2Id, 'missions', matchId), matchData),
      ]);

      await Promise.all([recalculateTotal(team1Id), recalculateTotal(team2Id)]);

      await addDoc(collection(db, 'auditLog'), {
        judgeName: judge.name, judgeId: judge.uid, competition, category,
        teamName: `${t1.teamName} vs ${t2.teamName}`,
        action: 'billiards_match', timestamp: serverTimestamp(),
      });

      showToast('Match saved!', 'success');
      setT1Stats({ ...defaultStats });
      setT2Stats({ ...defaultStats });
      setTeam1Id('');
      setTeam2Id('');
      await loadHistory();
    } catch (err) {
      console.error(err);
      showToast('Failed to save match.', 'error');
    } finally {
      hideSpinner();
    }
  };

  const handleDeleteMatch = async () => {
    if (!deleteTarget) return;
    showSpinner();
    try {
      await Promise.all([
        deleteDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', deleteTarget.team1Id, 'missions', deleteTarget.matchId)),
        deleteDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', deleteTarget.team2Id, 'missions', deleteTarget.matchId)),
      ]);
      await Promise.all([
        recalculateTotal(deleteTarget.team1Id),
        recalculateTotal(deleteTarget.team2Id),
      ]);
      showToast('Match deleted.', 'success');
      await loadHistory();
    } catch {
      showToast('Error deleting match.', 'error');
    } finally {
      hideSpinner();
      setDeleteTarget(null);
    }
  };

  const renderTeamPanel = (
    colorVar: string, label: string,
    teamValue: string, setTeamValue: (v: string) => void,
    otherTeamId: string,
    stats: TeamStats, setStats: (s: TeamStats) => void,
    score: number
  ) => (
    <div className="billiards-team-panel">
      <h3 className="billiards-team-title" style={{ borderBottomColor: `var(--${colorVar})`, color: `var(--${colorVar})` }}>
        {colorVar === 'accent' ? '🔵' : '🔴'} {label}
      </h3>
      <div className="form-group">
        <label>Select {label}</label>
        <select value={teamValue} onChange={e => setTeamValue(e.target.value)}>
          <option value="">— Select Team —</option>
          {teams.map(t => (
            <option key={t.id} value={t.id} disabled={t.id === otherTeamId}>
              {t.teamNumber ? `#${t.teamNumber} — ` : ''}{t.teamName}
            </option>
          ))}
        </select>
      </div>
      <div className="form-row">
        <div className="form-group flex-1">
          <label>Balls Pocketed (0-7)</label>
          <input type="number" min={0} max={7} value={stats.balls}
            onChange={e => setStats({ ...stats, balls: Number(e.target.value) })} />
        </div>
        <div className="form-group flex-1 checkbox-group">
          <input type="checkbox" id={`8ball-${label}`} checked={stats.eightBall}
            onChange={e => setStats({ ...stats, eightBall: e.target.checked })} />
          <label htmlFor={`8ball-${label}`} style={{ textTransform: 'none', letterSpacing: 0 }}>
            8-Ball Pocketed?
          </label>
        </div>
      </div>
      <div className="form-group">
        <label>Time Remaining (Sec)</label>
        <input type="number" min={0} max={300} value={stats.time}
          onChange={e => setStats({ ...stats, time: Number(e.target.value) })} />
      </div>
      <p className="penalties-label">Penalties (Record Only)</p>
      <div className="form-row">
        <div className="form-group flex-1">
          <label>Early 8-Ball</label>
          <input type="number" value={stats.penEarly}
            onChange={e => setStats({ ...stats, penEarly: e.target.value })} placeholder="Count" />
        </div>
        <div className="form-group flex-1">
          <label>Excessive Contact</label>
          <input type="number" value={stats.penContact}
            onChange={e => setStats({ ...stats, penContact: e.target.value })} placeholder="Count" />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group flex-1">
          <label>Manual Interf.</label>
          <input type="number" value={stats.penInterf}
            onChange={e => setStats({ ...stats, penInterf: e.target.value })} placeholder="Count" />
        </div>
        <div className="form-group flex-1">
          <label>Block Opponent</label>
          <input type="number" value={stats.penBlock}
            onChange={e => setStats({ ...stats, penBlock: e.target.value })} placeholder="Count" />
        </div>
      </div>
      <div className="match-score-display" style={{ borderColor: `var(--${colorVar})` }}>
        <span>Match Score: </span>
        <span style={{ color: `var(--${colorVar})`, fontSize: '24px', fontWeight: 900 }}>{score}</span>
      </div>
    </div>
  );

  const groupedHistory: Record<string, MatchRecord[]> = {};
  history.forEach(m => {
    if (!groupedHistory[m.round]) groupedHistory[m.round] = [];
    groupedHistory[m.round].push(m);
  });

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
        <h2 className="card-title">🎱 Billiards Match Recorder (1 vs 1)</h2>
        <div className="form-group" style={{ marginBottom: '20px' }}>
          <label>Match Stage (Round)</label>
          <select value={matchStage} onChange={e => setMatchStage(e.target.value)}>
            <option value="Round 1">Round 1</option>
            <option value="Round 2">Round 2</option>
            <option value="Round 3 (Top 6)">Round 3 (Top 6 Teams)</option>
            <option value="Semi-Final">Semi-Final</option>
            <option value="3rd Place Match">3rd Place Match</option>
            <option value="Final">Final Match</option>
          </select>
        </div>

        <div className="teams-panels-row">
          {renderTeamPanel('accent', 'Team 1', team1Id, setTeam1Id, team2Id, t1Stats, setT1Stats, t1Score)}
          {renderTeamPanel('danger', 'Team 2', team2Id, setTeam2Id, team1Id, t2Stats, setT2Stats, t2Score)}
        </div>

        <button className="btn btn-primary btn-block" style={{ marginTop: '20px', fontSize: '16px' }} onClick={handleSubmit}>
          ⚔️ Save Match Scores
        </button>
      </div>

      <div className="card" style={{ marginTop: '20px' }}>
        <h2 className="card-title">📜 Match History</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Time</th><th>🔵 Team 1</th><th>🔴 Team 2</th><th>Action</th></tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr><td colSpan={4} className="cell-empty">No matches recorded yet.</td></tr>
              ) : (
                ROUND_ORDER.filter(r => groupedHistory[r]).flatMap(round => [
                  <tr key={`header-${round}`}>
                    <td colSpan={4} className="round-header-cell">🏁 {round} 🏁</td>
                  </tr>,
                  ...groupedHistory[round].map(match => {
                    const time = new Date(match.localTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    return (
                      <tr key={match.matchId}>
                        <td><span className="text-muted" style={{ fontWeight: 'bold' }}>{time}</span></td>
                        <td>🔵 {match.team1Name}<br /><strong style={{ color: 'var(--accent)' }}>({match.team1Score} pts)</strong></td>
                        <td>🔴 {match.team2Name}<br /><strong style={{ color: 'var(--danger)' }}>({match.team2Score} pts)</strong></td>
                        <td>
                          <button className="btn btn-xs btn-outline-danger" onClick={() => setDeleteTarget(match)}>🗑️</button>
                        </td>
                      </tr>
                    );
                  })
                ])
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}