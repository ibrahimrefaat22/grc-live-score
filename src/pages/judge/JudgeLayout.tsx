import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { sanitizeId, getCriteriaForJudge } from '../../constants/competitions';
import type { TeamData } from '../../types/competition';

import StandardScoring from './components/StandardScoring';
import ExpoScoring from './components/ExpoScoring';
import BilliardsScoring from './components/BilliardsScoring';
import RampRushScoring from './components/RampRushScoring';
import LineRacersScoring from './components/LineRacersScoring';
import TugOfWarScoring from './components/TugOfWarScoring';

export default function JudgeLayout() {
  const { user, logout } = useAuth();
  const { showToast } = useUI();
  const navigate = useNavigate();

  const [teams, setTeams] = useState<TeamData[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');

  useEffect(() => {
    document.body.classList.add('page-judge');
    return () => document.body.classList.remove('page-judge');
  }, []);

  useEffect(() => {
    if (!user?.assignedCompetition || !user?.assignedCategory) return;

    const compId = sanitizeId(user.assignedCompetition);
    const catId = sanitizeId(user.assignedCategory);

    const q = query(
      collection(db, 'scores', compId, 'categories', catId, 'teams'),
      orderBy('score', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const teamsList: TeamData[] = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        } as TeamData));

        const withScore = teamsList.filter(t => t.score != null);
        const withoutScore = teamsList.filter(t => t.score == null);
        setTeams([
          ...withScore.sort((a, b) => (b.score || 0) - (a.score || 0)),
          ...withoutScore
        ]);
      },
      (error) => {
        console.error('Teams listener error:', error);
        showToast('Error loading teams.', 'error');
      }
    );

    return () => unsubscribe();
  }, [user?.assignedCompetition, user?.assignedCategory]);

  if (!user) return null;

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const criteria = getCriteriaForJudge(user.assignedCompetition || '', user.assignedCategory);
  const competitionType = (criteria as any)?.type || 'standard';
  const hasOwnTeamSelector = ['billiards', 'tug_of_war', 'line_racers'].includes(competitionType);

  const renderScoringInterface = () => {
    if (!user.assignedCompetition || !user.assignedCategory) {
      return (
        <div className="card" style={{ padding: '20px', textAlign: 'center' }}>
          ⚠️ No competition assigned. Please contact admin.
        </div>
      );
    }

    const baseProps = {
      judge: user,
      teams,
      competition: user.assignedCompetition,
      category: user.assignedCategory,
    };

    switch (competitionType) {
      case 'tabs':
        return <ExpoScoring {...baseProps} teamId={selectedTeamId} />;
      case 'billiards':
        return <BilliardsScoring {...baseProps} />;
      case 'ramp_rush':
        return <RampRushScoring {...baseProps} teamId={selectedTeamId} />;
      case 'line_racers':
        return <LineRacersScoring {...baseProps} />;
      case 'tug_of_war':
        return <TugOfWarScoring {...baseProps} />;
      default:
        return <StandardScoring {...baseProps} teamId={selectedTeamId} />;
    }
  };

  const renderTableHeaders = () => {
    if (competitionType === 'line_racers') {
      return (
        <>
          <th style={{ width: '90px' }}>Map 1</th>
          <th style={{ width: '90px' }}>Map 2</th>
          <th style={{ width: '100px' }}>Best Score</th>
        </>
      );
    }
    if (!criteria?.type && (criteria as any)?.missions > 0) {
      const mCount = (criteria as any).missions;
      return (
        <>
          {Array.from({ length: mCount }, (_, i) => (
            <th key={`r${i + 1}`} style={{ width: '70px' }}>R {i + 1}</th>
          ))}
          <th style={{ width: '100px' }}>Total Score</th>
        </>
      );
    }
    return <th style={{ width: '100px' }}>Total Score</th>;
  };

  const renderTableRow = (team: TeamData, rankCounter: number) => {
    const hasScore = team.score != null;
    const medal = hasScore
      ? rankCounter === 1 ? 'gold' : rankCounter === 2 ? 'silver' : rankCounter === 3 ? 'bronze' : ''
      : '';

    const scoreCells = () => {
      if (competitionType === 'line_racers') {
        return (
          <>
            <td><span className="text-muted">{team.map1Score ?? '—'}</span></td>
            <td><span className="text-muted">{team.map2Score ?? '—'}</span></td>
            <td><span className={`score-display ${medal}`}>{hasScore ? team.score : '—'}</span></td>
          </>
        );
      }
      if (!criteria?.type && (criteria as any)?.missions > 0) {
        const mCount = (criteria as any).missions;
        return (
          <>
            {Array.from({ length: mCount }, (_, i) => {
              const mScore = (team as any)[`mission${i + 1}Score`];
              return (
                <td key={`m${i + 1}`}>
                  <span className="text-muted" style={{ fontSize: '13px', fontWeight: 'bold' }}>
                    {mScore != null ? mScore : '—'}
                  </span>
                </td>
              );
            })}
            <td><span className={`score-display ${medal}`}>{hasScore ? team.score : '—'}</span></td>
          </>
        );
      }
      return (
        <td>
          <span className={`score-display ${medal}`}>
            {hasScore ? team.score : <span className="text-muted">Not scored</span>}
          </span>
        </td>
      );
    };

    return (
      <tr key={team.id}>
        <td><span className={`rank-circle ${medal}`}>{rankCounter}</span></td>
        <td><div style={{ fontWeight: 700 }}>{team.teamName}</div></td>
        <td><span className="text-muted">{team.teamNumber || '—'}</span></td>
        {scoreCells()}
        <td className="cell-email">{team.updatedBy || '—'}</td>
        <td>
          <button
            className="btn btn-xs btn-outline-primary"
            title="Select team"
            onClick={() => {
              setSelectedTeamId(team.id);
              document.getElementById('scoring-section')?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            📝 Score
          </button>
        </td>
      </tr>
    );
  };

  return (
    <>
      <header className="top-header">
        <div className="header-left">
          <span className="header-icon">⚖️</span>
          <h1 className="header-title">Judge Panel</h1>
        </div>
        <div className="header-right">
          <span className="user-pill">👤 <span>{user.name}</span></span>
          <button className="btn btn-sm btn-danger" onClick={handleLogout}>🚪 Logout</button>
        </div>
      </header>

      <main className="judge-content">
        <div className="assignment-cards">
          <div className="info-card">
            <span className="info-label">🏟️ Competition</span>
            <span className="info-value">{user.assignedCompetition || '—'}</span>
          </div>
          <div className="info-card">
            <span className="info-label">📂 Category</span>
            <span className="info-value">{user.assignedCategory || '—'}</span>
          </div>
        </div>

        {!hasOwnTeamSelector && (
          <div className="card">
            <h2 className="card-title">👥 Select Team</h2>
            <div className="form-group">
              <label>Team</label>
              <select
                value={selectedTeamId}
                onChange={(e) => setSelectedTeamId(e.target.value)}
              >
                <option value="">
                  {teams.length === 0 ? '— Loading teams... —' : '— Select a Team —'}
                </option>
                {teams.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.teamNumber ? `#${t.teamNumber} — ` : ''}{t.teamName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div id="scoring-section">
          {renderScoringInterface()}
        </div>

        <div className="card">
          <h2 className="card-title">📊 Current Scores</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '64px' }}>Rank</th>
                  <th>Team Name</th>
                  <th style={{ width: '80px' }}>Team #</th>
                  {renderTableHeaders()}
                  <th style={{ width: '150px' }}>Updated By</th>
                  <th style={{ width: '100px' }}>Action</th>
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
                  teams.map((team, index) => renderTableRow(team, index + 1))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </>
  );
}