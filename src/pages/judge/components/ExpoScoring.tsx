import { useState, useEffect } from 'react';
import { doc, getDoc, setDoc, addDoc, updateDoc, collection, serverTimestamp } from 'firebase/firestore';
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

export default function ExpoScoring({ judge, teamId, teams, competition, category }: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [currentTabIndex, setCurrentTabIndex] = useState(0);
  const [criteriaValues, setCriteriaValues] = useState<Record<string, number>>({});
  const [isLocked, setIsLocked] = useState(false);
  const [tabTotal, setTabTotal] = useState(0);
  const [tabStatuses, setTabStatuses] = useState<Record<number, boolean>>({});

  const criteriaData = getCriteriaForJudge(competition, category);

  // Filter visible tabs based on judge's assigned round
  const getVisibleTabs = () => {
    if (!criteriaData || criteriaData.type !== 'tabs') return [];
    const assignedRound = Number((judge as any).assignedRound) || 0;
    return criteriaData.tabs.filter((tab: any) =>
      assignedRound === 0 || tab.round === 0 || tab.round === assignedRound
    );
  };

  const visibleTabs = getVisibleTabs();
  const currentTab = visibleTabs[currentTabIndex];

  // Load tab scores when team or tab changes
  useEffect(() => {
    if (!teamId || !currentTab) {
      setCriteriaValues({});
      setIsLocked(false);
      setTabTotal(0);
      return;
    }
    loadTabScores();
  }, [teamId, currentTabIndex]);

  // Update tab checkmarks when team changes
  useEffect(() => {
    if (teamId) updateTabStatuses();
  }, [teamId]);

  const loadTabScores = async () => {
    if (!currentTab || !teamId) return;
    showSpinner();
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);
      const docRef = doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', currentTab.tabId);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const data = docSnap.data();
        setCriteriaValues(data.criteria || {});
        setIsLocked(data.locked === true);

        let total = 0;
        if (data.criteria) {
          currentTab.criteria.forEach((c: any) => {
            const val = Number(data.criteria[c.label]) || 0;
            if (c.isPenalty && c.penaltyMultiplier) {
              total -= val * c.penaltyMultiplier;
            } else {
              total += val;
            }
          });
        }
        setTabTotal(total);
      } else {
        setCriteriaValues({});
        setIsLocked(false);
        setTabTotal(0);
      }
    } catch (err) {
      console.error('Load tab error:', err);
      showToast('Failed to load scores.', 'error');
    } finally {
      hideSpinner();
    }
  };

  const updateTabStatuses = async () => {
    if (!teamId) return;
    const compId = sanitizeId(competition);
    const catId = sanitizeId(category);
    const statuses: Record<number, boolean> = {};

    for (let i = 0; i < visibleTabs.length; i++) {
      const tab = visibleTabs[i];
      const docSnap = await getDoc(
        doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', tab.tabId)
      );
      statuses[i] = docSnap.exists();
    }
    setTabStatuses(statuses);
  };

  const handleCriterionChange = (label: string, value: string, max: number, _isPenalty?: boolean) => {
    let numValue = Number(value);
    if (numValue > max) numValue = max;
    if (numValue < 0) numValue = 0;

    const newValues = { ...criteriaValues, [label]: value === '' ? 0 : numValue };
    setCriteriaValues(newValues);

    // Recalculate total
    let total = 0;
    if (currentTab) {
      currentTab.criteria.forEach((c: any) => {
        const val = Number(newValues[c.label]) || 0;
        if (c.isPenalty && c.penaltyMultiplier) {
          total -= Math.min(val, c.max) * c.penaltyMultiplier;
        } else {
          total += Math.min(val, c.max);
        }
      });
    }
    setTabTotal(total);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamId) return showToast('Please select a team.', 'error');
    if (!currentTab) return;

    // Validation
    let hasError = false;
    currentTab.criteria.forEach((c: any) => {
      if (criteriaValues[c.label] === undefined && c.max > 0) {
        hasError = true;
      }
    });

    if (hasError) return showToast('Please fill in all criteria fields.', 'error');

    const selectedTeam = teams.find(t => t.id === teamId);
    if (!selectedTeam) return;

    showSpinner();
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);
      const tabRef = doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', currentTab.tabId);

      // Check lock
      const checkSnap = await getDoc(tabRef);
      if (checkSnap.exists() && checkSnap.data().locked === true) {
        hideSpinner();
        return showToast(`"${currentTab.title}" is locked.`, 'error');
      }

      // Save tab data
      const isGlobalTab = currentTab.round === 0;
      await setDoc(tabRef, {
        tabId: currentTab.tabId,
        criteria: criteriaValues,
        total: tabTotal,
        updatedBy: judge.name,
        lastUpdated: serverTimestamp(),
        locked: isGlobalTab
      });

      if (isGlobalTab) setIsLocked(true);

      // Recalculate total score across all tabs
      let roundTotals: Record<number, number> = {};
      let roundExists: Record<number, boolean> = {};
      let globalTotal = 0;

      for (const tab of criteriaData.tabs) {
        let tabScore = 0;

        if (tab.tabId === currentTab.tabId) {
          tabScore = tabTotal;
          if (tab.round > 0) roundExists[tab.round] = true;
        } else {
          const tSnap = await getDoc(
            doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', tab.tabId)
          );
          if (tSnap.exists()) {
            tabScore = tSnap.data().total || 0;
            if (tab.round > 0) roundExists[tab.round] = true;
          }
        }

        if (tab.round === 0) {
          globalTotal += tabScore;
        } else {
          roundTotals[tab.round] = (roundTotals[tab.round] || 0) + tabScore;
        }
      }

      // Calculate average of rounds that exist
      const existingRounds = Object.keys(roundExists).map(Number);
      let roundAverage = 0;
      if (existingRounds.length > 0) {
        const roundSum = existingRounds.reduce((sum, r) => sum + (roundTotals[r] || 0), 0);
        roundAverage = roundSum / existingRounds.length;
      }

      const finalScore = Math.round(roundAverage + globalTotal);

      // Update team total score
      const teamRef = doc(db, 'scores', compId, 'categories', catId, 'teams', teamId);
      const teamSnap = await getDoc(teamRef);
      const oldScore = teamSnap.exists() ? teamSnap.data().score : null;

      await updateDoc(teamRef, {
        score: finalScore,
        lastUpdated: serverTimestamp(),
        updatedBy: judge.name
      });

      // Audit log
      await addDoc(collection(db, 'auditLog'), {
        judgeName: judge.name,
        judgeId: judge.uid,
        competition,
        category,
        teamName: selectedTeam.teamName,
        oldScore,
        newScore: finalScore,
        action: 'edit',
        tab: currentTab.tabId,
        timestamp: serverTimestamp()
      });

      hideSpinner();
      showToast(`"${currentTab.title}" saved!`, 'success');
      await updateTabStatuses();

    } catch (err) {
      hideSpinner();
      console.error(err);
      showToast('Failed to save.', 'error');
    }
  };

  if (!criteriaData || criteriaData.type !== 'tabs') {
    return <p>Loading criteria...</p>;
  }

  // Calculate max total for current tab (excluding penalties)
  const tabMaxTotal = currentTab
    ? currentTab.criteria
        .filter((c: any) => !c.isPenalty)
        .reduce((sum: number, c: any) => sum + c.max, 0)
    : 0;

  return (
    <div id="expo-section">
      {/* Tab Selector */}
      <div className="card">
        <h2 className="card-title">📋 Select Section</h2>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {visibleTabs.map((tab: any, index: number) => (
            <button
              key={tab.tabId}
              type="button"
              className={`btn btn-sm ${currentTabIndex === index ? 'btn-primary' : 'btn-secondary'} expo-tab-btn`}
              onClick={() => {
                setCurrentTabIndex(index);
              }}
              disabled={!teamId}
            >
              {tab.title} {tabStatuses[index] ? '✓' : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Scoring Form */}
      <div className="card" style={{ opacity: teamId ? 1 : 0.5, pointerEvents: teamId ? 'auto' : 'none' }}>
        <h2 className="card-title">📋 {currentTab?.title || 'Score Criteria'}</h2>
        <form onSubmit={handleSubmit}>
          {currentTab && (
            <div className="criteria-section-block">
              {currentTab.criteria.map((criterion: any, cIdx: number) => {
                const isReadonly = criterion.max === 0 && !criterion.isPenalty;

                return (
                  <div
                    key={cIdx}
                    className="criterion-row"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '12px'
                    }}
                  >
                    <div className="criterion-label">
                      <span>{criterion.label}</span>
                    </div>
                    <div dir="ltr" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="number"
                        className={`criterion-input ${isReadonly ? 'input-readonly' : ''}`}
                        min="0"
                        max={criterion.max}
                        style={{ width: '80px', textAlign: 'center' }}
                        readOnly={isReadonly || isLocked}
                        disabled={isLocked}
                        value={criteriaValues[criterion.label] ?? ''}
                        onChange={(e) =>
                          handleCriterionChange(
                            criterion.label,
                            e.target.value,
                            criterion.max,
                            criterion.isPenalty
                          )
                        }
                      />
                      <span
                        className="criterion-max"
                        style={{
                          fontWeight: 'bold',
                          color: criterion.isPenalty ? 'var(--danger)' : 'var(--text-secondary)'
                        }}
                      >
                        {criterion.isPenalty ? '(-)' : `/ ${criterion.max}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Total Bar */}
          {currentTab && (
            <div
              className="criteria-total-bar"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginTop: '20px',
                paddingTop: '15px',
                borderTop: '2px solid var(--border)'
              }}
            >
              <span>{currentTab.title} Total:</span>
              <div dir="ltr" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: 'bold', fontSize: '18px', color: 'var(--accent)' }}>
                  {tabTotal}
                </span>
                <span>/ {tabMaxTotal}</span>
              </div>
            </div>
          )}

          <div className="form-actions" style={{ marginTop: '20px' }}>
            <button
              type="submit"
              className={`btn ${isLocked ? 'btn-secondary' : 'btn-primary'}`}
              disabled={isLocked || !teamId}
            >
              {isLocked ? '🔒 Locked (Ask Admin)' : '💾 Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}