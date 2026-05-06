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

const STAGE_ORDER = ['Final', 'Round 3', 'Round 2', 'Round 1', 'Match'];

export default function TugOfWarScoring({ judge, teams, competition, category }: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [matchStage, setMatchStage] = useState('Round 1');
  const [team1Id, setTeam1Id] = useState('');
  const [team2Id, setTeam2Id] = useState('');
  const [pulls, setPulls] = useState<string[]>(['none', 'none', 'none']);
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<MatchRecord | null>(null);

  const compId = sanitizeId(competition);
  const catId = sanitizeId(category);

  const team1 = teams.find(t => t.id === team1Id);
  const team2 = teams.find(t => t.id === team2Id);
  const team1Name = team1?.teamName || 'Team 1';
  const team2Name = team2?.teamName || 'Team 2';

  const team1Wins = pulls.filter(p => p === 'team1').length;
  const team2Wins = pulls.filter(p => p === 'team2').length;

  const getWinnerDisplay = () => {
    if (!team1Id || !team2Id || team1Id === team2Id) return '—';
    if (team1Wins >= 2) return `🏆 Winner: ${team1Name}`;
    if (team2Wins >= 2) return `🏆 Winner: ${team2Name}`;
    return '—';
  };

  const loadHistory = useCallback(async () => {
    const matchMap: Record<string, MatchRecord> = {};
    try {
      await Promise.all(
        teams.map(async (team) => {
          const mSnap = await getDocs(
            collection(db, 'scores', compId, 'categories', catId, 'teams', team.id, 'missions')
          );
          mSnap.forEach(d => {
            if (d.id.startsWith('tow_')) {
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

  const recalculateTotal = async (tId: string) => {
    const mSnap = await getDocs(
      collection(db, 'scores', compId, 'categories', catId, 'teams', tId, 'missions')
    );
    let matchWins = 0;
    let pullWins = 0;
    mSnap.forEach(d => {
      if (d.id.startsWith('tow_')) {
        const data = d.data();
        if (data.winnerId === tId) matchWins++;
        if (data.team1Id === tId) pullWins += data.team1Wins;
        if (data.team2Id === tId) pullWins += data.team2Wins;
      }
    });
    await updateDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', tId), {
      score: 100 * matchWins + pullWins,
      lastUpdated: serverTimestamp(),
      updatedBy: judge.name,
    });
  };

  const handleSubmit = async () => {
    if (!team1Id || !team2Id) { showToast('Select both teams.', 'error'); return; }
    if (team1Id === team2Id) { showToast('Select two different teams.', 'error'); return; }
    if (team1Wins === 0 && team2Wins === 0) {
      showToast('Please select a winner for at least one pull.', 'error');
      return;
    }

    const winnerId = team1Wins > team2Wins ? team1Id : team2Wins > team1Wins ? team2Id : null;
    const winnerName = winnerId === team1Id ? team1Name : winnerId === team2Id ? team2Name : 'Draw';

    showSpinner();
    try {
      const matchId = 'tow_' + Date.now();
      const matchData = {
        matchId, matchStage,
        team1Id, team1Name, team2Id, team2Name,
        rounds: pulls, team1Wins, team2Wins,
        winnerId, winnerName,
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
        teamName: `${team1Name} vs ${team2Name}`,
        action: 'tug_of_war_match', winnerName,
        timestamp: serverTimestamp(),
      });

      showToast(`Match Saved! Winner: ${winnerName}`, 'success');
      setTeam1Id('');
      setTeam2Id('');
      setPulls(['none', 'none', 'none']);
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
      await Promise.all([recalculateTotal(deleteTarget.team1Id), recalculateTotal(deleteTarget.team2Id)]);
      showToast('Match deleted.', 'success');
      await loadHistory();
    } catch {
      showToast('Error deleting match.', 'error');
    } finally {
      hideSpinner();
      setDeleteTarget(null);
    }
  };

  const groupedHistory: Record<string, MatchRecord[]> = {};
  history.forEach(m => {
    const stage = m.matchStage || 'Match';
    if (!groupedHistory[stage]) groupedHistory[stage] = [];
    groupedHistory[stage].push(m);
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
        <h2 className="card-title">🛡️ Tug of War Match</h2>
        <div className="form-group" style={{ marginBottom: '20px' }}>
          <label>Match Stage</label>
          <select value={matchStage} onChange={e => setMatchStage(e.target.value)}>
            <option value="Round 1">Round 1</option>
            <option value="Round 2">Round 2</option>
            <option value="Round 3">Round 3</option>
            <option value="Final">Final Match</option>
          </select>
        </div>

        <div className="teams-vs-row">
          <div className="form-group" style={{ flex: 1 }}>
            <label>Team 1</label>
            <select value={team1Id} onChange={e => setTeam1Id(e.target.value)}>
              <option value="">— Select Team —</option>
              {teams.map(t => (
                <option key={`t1-${t.id}`} value={t.id} disabled={t.id === team2Id}>
                  {t.teamNumber ? `#${t.teamNumber} — ` : ''}{t.teamName}
                </option>
              ))}
            </select>
          </div>
          <span className="vs-label">VS</span>
          <div className="form-group" style={{ flex: 1 }}>
            <label>Team 2</label>
            <select value={team2Id} onChange={e => setTeam2Id(e.target.value)}>
              <option value="">— Select Team —</option>
              {teams.map(t => (
                <option key={`t2-${t.id}`} value={t.id} disabled={t.id === team1Id}>
                  {t.teamNumber ? `#${t.teamNumber} — ` : ''}{t.teamName}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="pulls-container">
          <h4 className="pulls-title">Select Winner for Each Pull</h4>
          {[0, 1, 2].map(i => (
            <div key={i} className="pull-row">
              <span className="pull-label">Pull {i + 1}</span>
              <label className="pull-option">
                <input type="radio" name={`pull-${i}`} checked={pulls[i] === 'team1'}
                  onChange={() => { const p = [...pulls]; p[i] = 'team1'; setPulls(p); }} />
                {' '}🔵 {team1Name}
              </label>
              <label className="pull-option">
                <input type="radio" name={`pull-${i}`} checked={pulls[i] === 'none'}
                  onChange={() => { const p = [...pulls]; p[i] = 'none'; setPulls(p); }} />
                {' '}⚪ Draw/None
              </label>
              <label className="pull-option">
                <input type="radio" name={`pull-${i}`} checked={pulls[i] === 'team2'}
                  onChange={() => { const p = [...pulls]; p[i] = 'team2'; setPulls(p); }} />
                {' '}🔴 {team2Name}
              </label>
            </div>
          ))}
        </div>

        <div className="winner-display">{getWinnerDisplay()}</div>

        <button className="btn btn-primary btn-block" onClick={handleSubmit}>
          💾 Save Match
        </button>
      </div>

      <div className="card" style={{ marginTop: '20px' }}>
        <h2 className="card-title">📜 Match History</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Time</th><th>🔵 Team 1</th><th>🔴 Team 2</th><th>🏆 Winner</th><th>Action</th></tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr><td colSpan={5} className="cell-empty">No matches played yet.</td></tr>
              ) : (
                STAGE_ORDER.filter(s => groupedHistory[s]).flatMap(stage => [
                  <tr key={`h-${stage}`}>
                    <td colSpan={5} className="round-header-cell">🏁 {stage} 🏁</td>
                  </tr>,
                  ...groupedHistory[stage].map(match => {
                    const time = new Date(match.localTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    return (
                      <tr key={match.matchId}>
                        <td><span className="text-muted" style={{ fontWeight: 'bold' }}>{time}</span></td>
                        <td>🔵 {match.team1Name}<br /><span style={{ fontSize: '12px', fontWeight: 'bold' }}>({match.team1Wins} pulls)</span></td>
                        <td>🔴 {match.team2Name}<br /><span style={{ fontSize: '12px', fontWeight: 'bold' }}>({match.team2Wins} pulls)</span></td>
                        <td style={{ fontWeight: 'bold', color: 'var(--accent)' }}>{match.winnerName}</td>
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