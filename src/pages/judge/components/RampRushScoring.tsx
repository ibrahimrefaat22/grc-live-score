import { useState, useEffect } from 'react';
import { doc, getDoc, setDoc, addDoc, updateDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useUI } from '../../../context/UIContext';
import { sanitizeId } from '../../../constants/competitions';
import type { UserProfile, TeamData } from '../../../types/competition';

interface Props {
  judge: UserProfile;
  teamId: string;
  teams: TeamData[];
  competition: string;
  category: string;
}

export default function RampRushScoring({ judge, teamId, teams, competition, category }: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [currentRound, setCurrentRound] = useState(1);
  const [metalCans, setMetalCans] = useState(0);
  const [paperCups, setPaperCups] = useState(0);
  const [plasticBottles, setPlasticBottles] = useState(0);
  const [timeRemaining, setTimeRemaining] = useState(0);

  // Load data when team or round changes
  useEffect(() => {
    if (teamId) {
      loadRoundData();
    } else {
      resetForm();
    }
  }, [teamId, currentRound]);

  const loadRoundData = async () => {
    if (!teamId) return;
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);
      const docSnap = await getDoc(
        doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', `rr_round_${currentRound}`)
      );

      if (docSnap.exists()) {
        const data = docSnap.data();
        setMetalCans(data.metalCans ?? 0);
        setPaperCups(data.paperCups ?? 0);
        setPlasticBottles(data.plasticBottles ?? 0);
        setTimeRemaining(data.timeRemaining ?? 0);
      } else {
        resetForm();
      }
    } catch (err) {
      console.error('Load ramp rush error:', err);
    }
  };

  const resetForm = () => {
    setMetalCans(0);
    setPaperCups(0);
    setPlasticBottles(0);
    setTimeRemaining(0);
  };

  // Score calculations
  const clamp = (val: number, max: number) => Math.min(Math.max(Math.floor(val), 0), max);
  const cansVal = clamp(metalCans, 999);
  const cupsVal = clamp(paperCups, 999);
  const bottlesVal = clamp(plasticBottles, 999);
  const timeVal = clamp(timeRemaining, 300);

  const canScore = 2 * cansVal;
  const cupScore = 3 * cupsVal;
  const bottleScore = 5 * bottlesVal;
  const gameScore = canScore + cupScore + bottleScore;
  const timeBonus = (gameScore > 0 && timeVal > 0) ? Math.round((timeVal / 300) * gameScore) : 0;
  const finalScore = gameScore + timeBonus;

  const recalculateTotal = async (tId: string, compId: string, catId: string) => {
    let total = 0;
    for (let r = 1; r <= 3; r++) {
      const rSnap = await getDoc(
        doc(db, 'scores', compId, 'categories', catId, 'teams', tId, 'missions', `rr_round_${r}`)
      );
      if (rSnap.exists()) {
        total += rSnap.data().finalScore || 0;
      }
    }

    const teamRef = doc(db, 'scores', compId, 'categories', catId, 'teams', tId);
    const teamSnap = await getDoc(teamRef);
    const oldScore = teamSnap.exists() ? teamSnap.data().score : null;

    await updateDoc(teamRef, {
      score: total,
      lastUpdated: serverTimestamp(),
      updatedBy: judge.name
    });

    const selectedTeam = teams.find(t => t.id === tId);
    await addDoc(collection(db, 'auditLog'), {
      judgeName: judge.name,
      judgeId: judge.uid,
      competition,
      category,
      teamName: selectedTeam?.teamName || '',
      oldScore,
      newScore: total,
      action: 'edit',
      mission: `Ramp Rush Round ${currentRound}`,
      timestamp: serverTimestamp()
    });
  };

  const handleSubmit = async () => {
    if (!teamId) return showToast('Please select a team.', 'error');

    showSpinner();
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);

      await setDoc(
        doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', `rr_round_${currentRound}`),
        {
          round: currentRound,
          metalCans: cansVal,
          paperCups: cupsVal,
          plasticBottles: bottlesVal,
          timeRemaining: timeVal,
          finalScore,
          updatedBy: judge.name,
          lastUpdated: serverTimestamp()
        }
      );

      await recalculateTotal(teamId, compId, catId);

      hideSpinner();
      showToast(`Round ${currentRound} saved! Score: ${finalScore}`, 'success');
    } catch (err) {
      hideSpinner();
      console.error(err);
      showToast('Failed to save.', 'error');
    }
  };

  return (
    <>
      {/* Round Selector */}
      <div className="card" style={{ border: '1px solid var(--accent)' }}>
        <label style={{ fontWeight: 'bold', color: 'var(--accent)', fontSize: '16px' }}>
          🏁 Select Round (1, 2, or 3)
        </label>
        <select
          value={currentRound}
          onChange={e => setCurrentRound(Number(e.target.value))}
          style={{ fontWeight: 'bold', fontSize: '16px', marginTop: '10px', width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 'var(--radius-xs)', color: 'var(--text-primary)' }}
        >
          <option value={1}>Round 1</option>
          <option value={2}>Round 2</option>
          <option value={3}>Round 3</option>
        </select>
      </div>

      {/* Scoring Form */}
      <div className="card" style={{ opacity: teamId ? 1 : 0.5, pointerEvents: teamId ? 'auto' : 'none' }}>
        <h2 className="card-title">🎯 Ramp Rush — Round {currentRound}</h2>

        <div className="form-row">
          <div className="form-group flex-1">
            <label>🥫 Metal Cans (×2 pts)</label>
            <input
              type="number" min="0" value={metalCans}
              onChange={e => setMetalCans(Number(e.target.value))}
              style={{ textAlign: 'center' }}
            />
            <span className="text-muted" style={{ textAlign: 'center', display: 'block', marginTop: '4px' }}>
              = {canScore} pts
            </span>
          </div>
          <div className="form-group flex-1">
            <label>🥤 Paper Cups (×3 pts)</label>
            <input
              type="number" min="0" value={paperCups}
              onChange={e => setPaperCups(Number(e.target.value))}
              style={{ textAlign: 'center' }}
            />
            <span className="text-muted" style={{ textAlign: 'center', display: 'block', marginTop: '4px' }}>
              = {cupScore} pts
            </span>
          </div>
          <div className="form-group flex-1">
            <label>🧴 Plastic Bottles (×5 pts)</label>
            <input
              type="number" min="0" value={plasticBottles}
              onChange={e => setPlasticBottles(Number(e.target.value))}
              style={{ textAlign: 'center' }}
            />
            <span className="text-muted" style={{ textAlign: 'center', display: 'block', marginTop: '4px' }}>
              = {bottleScore} pts
            </span>
          </div>
        </div>

        <div className="form-group">
          <label>⏱️ Time Remaining (Sec — Max 300)</label>
          <input
            type="number" min="0" max="300" value={timeRemaining}
            onChange={e => setTimeRemaining(Number(e.target.value))}
            style={{ textAlign: 'center' }}
          />
        </div>

        {/* Score Summary */}
        <div style={{ background: 'var(--bg-body)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border)', marginTop: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
            <span>🎮 Game Score:</span>
            <span style={{ fontWeight: 'bold' }}>{gameScore}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
            <span>⏱️ Time Bonus:</span>
            <span style={{ fontWeight: 'bold', color: 'var(--success)' }}>{timeBonus}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '12px', borderTop: '2px solid var(--border)' }}>
            <span style={{ fontWeight: 'bold', fontSize: '18px' }}>🏆 Final Score:</span>
            <span style={{ fontWeight: 'bold', fontSize: '24px', color: 'var(--accent)' }}>{finalScore}</span>
          </div>
        </div>

        <button
          className="btn btn-primary"
          onClick={handleSubmit}
          disabled={!teamId}
          style={{ width: '100%', marginTop: '20px', fontSize: '16px' }}
        >
          💾 Save Round {currentRound}
        </button>
      </div>
    </>
  );
}