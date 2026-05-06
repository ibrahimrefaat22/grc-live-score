import { useState, useEffect } from 'react';
import { doc, getDoc, setDoc, updateDoc, collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useUI } from '../../../context/UIContext';
import { getCriteriaForJudge, sanitizeId } from '../../../constants/competitions';
import type { UserProfile, TeamData } from '../../../types/competition';

interface Props {
  judge: UserProfile;
  teamId: string;
  teams: TeamData[];
  competition: string;
  category: string;
}

export default function StandardScoring({ judge, teamId, teams, competition, category }: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [currentMission, setCurrentMission] = useState<number | 'tiebreaker'>(1);
  const [criteriaValues, setCriteriaValues] = useState<Record<string, number>>({});
  const [isLocked, setIsLocked] = useState(false);
  const [missionTotal, setMissionTotal] = useState(0);
  const [missionStatuses, setMissionStatuses] = useState<Record<string, boolean>>({});

  // Tiebreaker
  const [tbScore, setTbScore] = useState<number | ''>('');
  const [tbTime, setTbTime] = useState('');

  const criteriaData = getCriteriaForJudge(competition, category);

  // Load when team or mission changes
  useEffect(() => {
    if (!teamId || !criteriaData) {
      setCriteriaValues({});
      setTbScore('');
      setTbTime('');
      setIsLocked(false);
      setMissionTotal(0);
      return;
    }
    loadMissionScores();
  }, [teamId, currentMission]);

  // Update mission button statuses when team changes
  useEffect(() => {
    if (teamId && criteriaData) {
      updateMissionStatuses();
      setCurrentMission(1);
    } else {
      setMissionStatuses({});
    }
  }, [teamId]);

  const updateMissionStatuses = async () => {
    if (!teamId || !criteriaData) return;
    const compId = sanitizeId(competition);
    const catId = sanitizeId(category);
    const statuses: Record<string, boolean> = {};

    for (let i = 1; i <= criteriaData.missions; i++) {
      const docSnap = await getDoc(
        doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', `mission_${i}`)
      );
      statuses[`mission_${i}`] = docSnap.exists();
    }

    if (criteriaData.hasTiebreaker) {
      const tbSnap = await getDoc(
        doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', 'tiebreaker')
      );
      statuses['tiebreaker'] = tbSnap.exists();
    }

    setMissionStatuses(statuses);
  };

  const isMissionEnabled = (missionNum: number | 'tiebreaker') => {
    if (!teamId) return false;
    if (missionNum === 1) return true;
    if (missionNum === 'tiebreaker') {
      return missionStatuses[`mission_${criteriaData.missions}`] === true;
    }
    return missionStatuses[`mission_${(missionNum as number) - 1}`] === true;
  };

  const loadMissionScores = async () => {
    if (!teamId || !criteriaData) return;
    showSpinner();
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);

      if (currentMission === 'tiebreaker') {
        const docRef = doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', 'tiebreaker');
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          setTbScore(data.practicalScore ?? '');
          setTbTime(data.completionTime ?? '');
        } else {
          setTbScore('');
          setTbTime('');
        }
        setIsLocked(false);
      } else {
        const docRef = doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', `mission_${currentMission}`);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          setCriteriaValues(data.criteria || {});
          setIsLocked(data.locked === true);
          let total = 0;
          if (data.criteria) {
            Object.values(data.criteria).forEach((val: any) => total += Number(val));
          }
          setMissionTotal(total);
        } else {
          setCriteriaValues({});
          setIsLocked(false);
          setMissionTotal(0);
        }
      }
    } catch (error) {
      console.error('Error loading mission scores', error);
      showToast('Failed to load scores.', 'error');
    } finally {
      hideSpinner();
    }
  };

  const handleCriterionChange = (label: string, value: string, max: number) => {
    let numValue = Number(value);
    if (numValue > max) numValue = max;
    if (numValue < 0) numValue = 0;

    const newValues = { ...criteriaValues, [label]: value === '' ? 0 : numValue };
    setCriteriaValues(newValues);

    let total = 0;
    Object.values(newValues).forEach(val => total += Number(val));
    setMissionTotal(total);
  };

  const handleCriteriaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamId) return showToast('Please select a team.', 'error');
    if (!criteriaData) return;

    const selectedTeam = teams.find(t => t.id === teamId);
    if (!selectedTeam) return;

    showSpinner();
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);

      // Tiebreaker save
      if (currentMission === 'tiebreaker') {
        if (tbScore === '') {
          hideSpinner();
          return showToast('Enter the practical score.', 'error');
        }

        await setDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', 'tiebreaker'), {
          practicalScore: Number(tbScore),
          completionTime: tbTime,
          updatedBy: judge.name,
          lastUpdated: serverTimestamp()
        });

        await addDoc(collection(db, 'auditLog'), {
          judgeName: judge.name, judgeId: judge.uid, competition, category,
          teamName: selectedTeam.teamName, oldScore: null, newScore: Number(tbScore),
          action: 'tiebreaker', timestamp: serverTimestamp()
        });

        hideSpinner();
        showToast('Tie-breaker saved!', 'success');
        await updateMissionStatuses();
        return;
      }

      // Validation
      let hasError = false;
      const visibleSections = criteriaData.sections.filter((s: any) => !s.missionNumber || s.missionNumber === currentMission);
      visibleSections.forEach((section: any) => {
        section.criteria.forEach((criterion: any) => {
          if (criteriaValues[criterion.label] === undefined && criterion.max > 0) {
            hasError = true;
          }
        });
      });

      if (hasError) {
        hideSpinner();
        return showToast('Please fill in all criteria fields.', 'error');
      }

      // Check lock
      const missionRef = doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', `mission_${currentMission}`);
      const checkSnap = await getDoc(missionRef);
      if (checkSnap.exists() && checkSnap.data().locked) {
        hideSpinner();
        return showToast(`Mission ${currentMission} is locked. Ask admin to unlock.`, 'error');
      }

      // Save mission
      await setDoc(missionRef, {
        missionNumber: currentMission,
        criteria: criteriaValues,
        total: missionTotal,
        updatedBy: judge.name,
        lastUpdated: serverTimestamp(),
        locked: true
      });
      setIsLocked(true);

      // Recalculate total
      let totalTeamScore = 0;
      const missionScores: Record<string, number | null> = {};

      for (let i = 1; i <= criteriaData.missions; i++) {
        const mSnap = await getDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', `mission_${i}`));
        if (mSnap.exists()) {
          const t = mSnap.data().total || 0;
          totalTeamScore += t;
          missionScores[`mission${i}Score`] = t;
        } else {
          missionScores[`mission${i}Score`] = null;
        }
      }

      await updateDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', teamId), {
        score: totalTeamScore, ...missionScores,
        lastUpdated: serverTimestamp(), updatedBy: judge.name
      });

      await addDoc(collection(db, 'auditLog'), {
        judgeName: judge.name, judgeId: judge.uid, competition, category,
        teamName: selectedTeam.teamName, oldScore: selectedTeam.score || null,
        newScore: totalTeamScore, mission: currentMission, action: 'edit',
        timestamp: serverTimestamp()
      });

      hideSpinner();
      showToast(`Mission ${currentMission} saved for "${selectedTeam.teamName}"!`, 'success');
      await updateMissionStatuses();

      // Auto-advance
      if (typeof currentMission === 'number' && currentMission < criteriaData.missions) {
        setCurrentMission(currentMission + 1);
      } else if (criteriaData.hasTiebreaker) {
        setCurrentMission('tiebreaker');
      }

    } catch (error) {
      hideSpinner();
      console.error(error);
      showToast('Failed to save scores.', 'error');
    }
  };

  if (!criteriaData) return <p>Loading criteria...</p>;

  const renderMissionSelector = () => {
    const buttons = [];
    for (let i = 1; i <= criteriaData.missions; i++) {
      const enabled = isMissionEnabled(i);
      const done = missionStatuses[`mission_${i}`];
      buttons.push(
        <button
          key={`m${i}`}
          type="button"
          className={`btn btn-sm ${currentMission === i ? 'btn-primary' : 'btn-secondary'} mission-btn`}
          onClick={() => setCurrentMission(i)}
          disabled={!enabled}
          title={!enabled ? `Complete Mission ${i - 1} first` : ''}
        >
          Mission {i} {done ? '✓' : ''}
        </button>
      );
    }

    if (criteriaData.hasTiebreaker) {
      const enabled = isMissionEnabled('tiebreaker');
      const done = missionStatuses['tiebreaker'];
      buttons.push(
        <button
          key="tb"
          type="button"
          className={`btn btn-sm ${currentMission === 'tiebreaker' ? 'btn-primary' : 'btn-secondary'} mission-btn`}
          onClick={() => setCurrentMission('tiebreaker')}
          disabled={!enabled}
          title={!enabled ? `Complete Mission ${criteriaData.missions} first` : ''}
        >
          Tie-breaker {done ? '✓' : ''}
        </button>
      );
    }
    return buttons;
  };

  return (
    <div id="criteria-section">
      {/* Mission Selector */}
      <div className="card">
        <h2 className="card-title">🎯 Select Mission</h2>
        <div className="mission-selector">
          {renderMissionSelector()}
        </div>
      </div>

      {/* Scoring Form */}
      <div className="card" style={{ opacity: teamId ? 1 : 0.5, pointerEvents: teamId ? 'auto' : 'none' }}>
        <h2 className="card-title">📋 Score Criteria</h2>
        <form onSubmit={handleCriteriaSubmit}>

          {/* Tiebreaker */}
          {currentMission === 'tiebreaker' && (
            <div className="criteria-section-block">
              <h4 className="criteria-section-title">⏱️ Tie-breaker Record</h4>
              <p className="text-muted" style={{ marginBottom: '16px' }}>للتسجيل فقط — لا يُضاف للنتيجة النهائية.</p>
              <div className="criterion-row">
                <div className="criterion-label"><span>{criteriaData.tiebreakerLabel}</span></div>
                <div dir="ltr" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="number" className="criterion-input" min="0" max={criteriaData.tiebreakerMax}
                    style={{ width: '80px', textAlign: 'center' }}
                    value={tbScore} onChange={e => setTbScore(e.target.value === '' ? '' : Number(e.target.value))} />
                  <span className="criterion-max">/ {criteriaData.tiebreakerMax}</span>
                </div>
              </div>
              <div className="criterion-row">
                <div className="criterion-label"><span>Completion Time</span></div>
                <div dir="ltr" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="text" className="criterion-input" placeholder="e.g. 14:32"
                    style={{ width: '80px', textAlign: 'center' }}
                    value={tbTime} onChange={e => setTbTime(e.target.value)} />
                  <span className="criterion-max" style={{ visibility: 'hidden' }}>/ 000</span>
                </div>
              </div>
            </div>
          )}

          {/* Standard Missions */}
          {currentMission !== 'tiebreaker' && criteriaData.sections
            .filter((s: any) => !s.missionNumber || s.missionNumber === currentMission)
            .map((section: any, sIdx: number) => (
              <div key={sIdx} className="criteria-section-block">
                <h4 className="criteria-section-title">{section.title}</h4>
                {section.criteria.map((criterion: any, cIdx: number) => (
                  <div key={cIdx} className="criterion-row">
                    <div className="criterion-label"><span>{criterion.label}</span></div>
                    <div dir="ltr" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="number"
                        className={`criterion-input ${criterion.max === 0 ? 'input-readonly' : ''}`}
                        min="0" max={criterion.max}
                        style={{ width: '80px', textAlign: 'center' }}
                        readOnly={criterion.max === 0 || isLocked}
                        disabled={isLocked}
                        value={criteriaValues[criterion.label] ?? ''}
                        onChange={(e) => handleCriterionChange(criterion.label, e.target.value, criterion.max)}
                      />
                      <span className="criterion-max">/ {criterion.max}</span>
                    </div>
                  </div>
                ))}
              </div>
            ))}

          {/* Total Bar */}
          {currentMission !== 'tiebreaker' && (
            <div className="criteria-total-bar">
              <span>Mission {currentMission} Total:</span>
              <div dir="ltr" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: 'bold', fontSize: '18px', color: 'var(--accent)' }}>{missionTotal}</span>
                <span>/ {
                  criteriaData.sections
                    .filter((s: any) => !s.missionNumber || s.missionNumber === currentMission)
                    .reduce((acc: number, s: any) => acc + s.criteria.reduce((cAcc: number, c: any) => cAcc + c.max, 0), 0)
                }</span>
              </div>
            </div>
          )}

          <div className="form-actions">
            <button
              type="submit"
              className={`btn ${isLocked ? 'btn-secondary' : 'btn-primary'}`}
              disabled={isLocked || !teamId}
            >
              {isLocked ? '🔒 Locked (Ask Admin)' : '💾 Save Scores'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}