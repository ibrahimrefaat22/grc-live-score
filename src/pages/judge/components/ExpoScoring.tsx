import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  memo,
} from 'react';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useUI } from '../../../context/UIContext';
import { useScoreData } from '../../../hooks/useScoreData';
import { handleFirestoreError } from '../../../lib/errorHandler';
import { getCriteriaForJudge } from '../../../constants/competitions';
import type {
  UserProfile,
  TeamData,
  TabsCriteria,
  CompetitionTab,
  Criterion,
} from '../../../types/competition';

// ═══════════════════════════════════════
// Types
// ═══════════════════════════════════════
interface Props {
  judge: UserProfile;
  teamId: string;
  teams: TeamData[];
  competition: string;
  category: string;
}

// ═══════════════════════════════════════
// Pure helpers
// ═══════════════════════════════════════
function calculateTabTotal(
  criteria: readonly Criterion[],
  values: Record<string, number>
): number {
  return criteria.reduce((total, c) => {
    const val = Math.min(Number(values[c.label]) || 0, c.max);
    if (c.isPenalty && c.penaltyMultiplier) {
      return total - val * c.penaltyMultiplier;
    }
    return total + val;
  }, 0);
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function ExpoScoring({
  judge,
  teamId,
  teams,
  competition,
  category,
}: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();
  const { compId, catId, getMissionRef, logAudit } = useScoreData(
    competition,
    category
  );

  const [currentTabIndex, setCurrentTabIndex]   = useState(0);
  const [criteriaValues, setCriteriaValues]     = useState<Record<string, number>>({});
  const [isLocked, setIsLocked]                 = useState(false);
  const [tabTotal, setTabTotal]                 = useState(0);
  const [tabStatuses, setTabStatuses]           = useState<Record<number, boolean>>({});

  // ═══════════════════════════════════════
  // Criteria — memoized
  // ═══════════════════════════════════════
  const criteriaData = useMemo<TabsCriteria | null>(() => {
    const data = getCriteriaForJudge(competition, category);
    if (data?.kind === 'tabs') return data;
    return null;
  }, [competition, category]);

  // Visible tabs based on assigned round
  const visibleTabs = useMemo<readonly CompetitionTab[]>(() => {
    if (!criteriaData) return [];
    const assignedRound = Number(judge.assignedRound) || 0;
    return criteriaData.tabs.filter(
      (tab) =>
        assignedRound === 0 ||
        tab.round === 0 ||
        tab.round === assignedRound
    );
  }, [criteriaData, judge.assignedRound]);

  const currentTab = visibleTabs[currentTabIndex] ?? null;

  // Tab max (excluding penalties)
  const tabMaxTotal = useMemo(() => {
    if (!currentTab) return 0;
    return currentTab.criteria
      .filter((c) => !c.isPenalty)
      .reduce((sum, c) => sum + c.max, 0);
  }, [currentTab]);

  // ═══════════════════════════════════════
  // Load tab scores when team or tab changes
  // ═══════════════════════════════════════
  useEffect(() => {
    if (!teamId || !currentTab) {
      setCriteriaValues({});
      setIsLocked(false);
      setTabTotal(0);
      return;
    }

    let cancelled = false;

    const load = async () => {
      showSpinner();
      try {
        const snap = await getDoc(
          getMissionRef(teamId, currentTab.tabId)
        );
        if (cancelled) return;

        if (snap.exists()) {
          const data    = snap.data();
          const values  = (data.criteria || {}) as Record<
            string,
            number
          >;
          setCriteriaValues(values);
          setIsLocked(data.locked === true);
          setTabTotal(calculateTabTotal(currentTab.criteria, values));
        } else {
          setCriteriaValues({});
          setIsLocked(false);
          setTabTotal(0);
        }
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(
            err,
            'ExpoScoring:loadTab',
            showToast
          );
        }
      } finally {
        if (!cancelled) hideSpinner();
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    teamId,
    currentTabIndex,
    currentTab,
    getMissionRef,
    showSpinner,
    hideSpinner,
    showToast,
  ]);

  // ═══════════════════════════════════════
  // Update tab checkmarks when team changes
  // ═══════════════════════════════════════
  useEffect(() => {
    if (!teamId || visibleTabs.length === 0) {
      setTabStatuses({});
      return;
    }

    let cancelled = false;

    const loadStatuses = async () => {
      const statuses: Record<number, boolean> = {};
      try {
        await Promise.all(
          visibleTabs.map(async (tab, i) => {
            const snap = await getDoc(
              getMissionRef(teamId, tab.tabId)
            );
            if (!cancelled) {
              statuses[i] = snap.exists();
            }
          })
        );
        if (!cancelled) setTabStatuses(statuses);
      } catch (err) {
        if (!cancelled) {
          console.error('[ExpoScoring] Status load error:', err);
        }
      }
    };

    void loadStatuses();
    return () => {
      cancelled = true;
    };
  }, [teamId, visibleTabs, getMissionRef]);

  // ═══════════════════════════════════════
  // Criterion change
  // ═══════════════════════════════════════
  const handleCriterionChange = useCallback(
    (label: string, value: string, max: number) => {
      const clamped =
        value === ''
          ? 0
          : Math.min(Math.max(Number(value), 0), max);

      setCriteriaValues((prev) => {
        const next = { ...prev, [label]: clamped };
        if (currentTab) {
          setTabTotal(
            calculateTabTotal(currentTab.criteria, next)
          );
        }
        return next;
      });
    },
    [currentTab]
  );

  // ═══════════════════════════════════════
  // Submit
  // ═══════════════════════════════════════
  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();

      if (!teamId) {
        showToast('Please select a team.', 'error');
        return;
      }
      if (!currentTab || !criteriaData) return;

      const selectedTeam = teams.find((t) => t.id === teamId);
      if (!selectedTeam) return;

      showSpinner();

      try {
        // Lock check
        const tabRef  = getMissionRef(teamId, currentTab.tabId);
        const checkSnap = await getDoc(tabRef);

        if (checkSnap.exists() && checkSnap.data().locked) {
          hideSpinner();
          showToast(`"${currentTab.title}" is locked.`, 'error');
          return;
        }

        const isGlobalTab = currentTab.round === 0;

        // Save tab
        await setDoc(tabRef, {
          tabId: currentTab.tabId,
          criteria: criteriaValues,
          total: tabTotal,
          updatedBy: judge.name,
          lastUpdated: serverTimestamp(),
          locked: isGlobalTab,
        });

        if (isGlobalTab) setIsLocked(true);

        // Recalculate total across all tabs
        const roundTotals: Record<number, number>  = {};
        const roundExists: Record<number, boolean> = {};
        let globalTotal = 0;

        for (const tab of criteriaData.tabs) {
          let tabScore = 0;

          if (tab.tabId === currentTab.tabId) {
            tabScore = tabTotal;
            if (tab.round && tab.round > 0)
              roundExists[tab.round] = true;
          } else {
            const tSnap = await getDoc(
              getMissionRef(teamId, tab.tabId)
            );
            if (tSnap.exists()) {
              tabScore = (tSnap.data().total as number) || 0;
              if (tab.round && tab.round > 0)
                roundExists[tab.round] = true;
            }
          }

          if (!tab.round || tab.round === 0) {
            globalTotal += tabScore;
          } else {
            roundTotals[tab.round] =
              (roundTotals[tab.round] || 0) + tabScore;
          }
        }

        const existingRounds = Object.keys(roundExists).map(Number);
        const roundAverage =
          existingRounds.length > 0
            ? existingRounds.reduce(
                (sum, r) => sum + (roundTotals[r] || 0),
                0
              ) / existingRounds.length
            : 0;

        const finalScore = Math.round(roundAverage + globalTotal);

        // Update team total
        const teamRef  = doc(
          db,
          'scores',
          compId,
          'categories',
          catId,
          'teams',
          teamId
        );
        const teamSnap = await getDoc(teamRef);
        const oldScore = teamSnap.exists()
          ? (teamSnap.data().score as number | null)
          : null;

        await updateDoc(teamRef, {
          score: finalScore,
          lastUpdated: serverTimestamp(),
          updatedBy: judge.name,
        });

        await logAudit({
          judgeName: judge.name,
          judgeId: judge.uid,
          competition,
          category,
          teamName: selectedTeam.teamName,
          oldScore,
          newScore: finalScore,
          action: 'edit',
          tab: currentTab.tabId,
        });

        hideSpinner();
        showToast(`"${currentTab.title}" saved!`, 'success');

        setTabStatuses((prev) => ({
          ...prev,
          [currentTabIndex]: true,
        }));
      } catch (err) {
        hideSpinner();
        handleFirestoreError(
          err,
          'ExpoScoring:submit',
          showToast
        );
      }
    },
    [
      teamId,
      currentTab,
      currentTabIndex,
      criteriaData,
      criteriaValues,
      tabTotal,
      teams,
      judge,
      competition,
      category,
      compId,
      catId,
      getMissionRef,
      logAudit,
      showToast,
      showSpinner,
      hideSpinner,
    ]
  );

  if (!criteriaData) {
    return (
      <div className="card" style={{ textAlign: 'center' }}>
        <p className="text-muted">Loading criteria...</p>
      </div>
    );
  }

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <div id="expo-section">
      {/* Tab Selector */}
      <div className="card">
        <h2 className="card-title">📋 Select Section</h2>
        <div className="expo-tabs-wrapper">
          {visibleTabs.map((tab, index) => (
            <button
              key={tab.tabId}
              type="button"
              className={`btn btn-sm ${
                currentTabIndex === index
                  ? 'btn-primary'
                  : 'btn-secondary'
              } expo-tab-btn`}
              onClick={() => setCurrentTabIndex(index)}
              disabled={!teamId}
              aria-pressed={currentTabIndex === index}
            >
              {tab.title} {tabStatuses[index] ? '✓' : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Scoring Form */}
      <div
        className="card"
        style={{
          opacity: teamId ? 1 : 0.5,
          pointerEvents: teamId ? 'auto' : 'none',
        }}
      >
        <h2 className="card-title">
          📋 {currentTab?.title || 'Score Criteria'}
        </h2>

        <form onSubmit={handleSubmit}>
          {currentTab && (
            <ExpoTabCriteria
              tab={currentTab}
              values={criteriaValues}
              isLocked={isLocked}
              onChange={handleCriterionChange}
            />
          )}

          {/* Total Bar */}
          {currentTab && (
            <div className="criteria-total-bar">
              <span>{currentTab.title} Total:</span>
              <div
                dir="ltr"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span
                  style={{
                    fontWeight: 'bold',
                    fontSize: 18,
                    color: 'var(--accent)',
                  }}
                >
                  {tabTotal}
                </span>
                <span>/ {tabMaxTotal}</span>
              </div>
            </div>
          )}

          <div className="form-actions" style={{ marginTop: 20 }}>
            <button
              type="submit"
              className={`btn ${
                isLocked ? 'btn-secondary' : 'btn-primary'
              }`}
              disabled={isLocked || !teamId}
            >
              {isLocked
                ? '🔒 Locked (Ask Admin)'
                : '💾 Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════
// Sub-components
// ═══════════════════════════════════════
interface ExpoTabCriteriaProps {
  tab: CompetitionTab;
  values: Record<string, number>;
  isLocked: boolean;
  onChange: (label: string, value: string, max: number) => void;
}

const ExpoTabCriteria = memo(function ExpoTabCriteria({
  tab,
  values,
  isLocked,
  onChange,
}: ExpoTabCriteriaProps) {
  return (
    <div className="criteria-section-block">
      {tab.criteria.map((criterion, idx) => {
        const isReadonly =
          criterion.max === 0 && !criterion.isPenalty;
        return (
          <div key={idx} className="criterion-row">
            <div className="criterion-label">
              <span>{criterion.label}</span>
            </div>
            <div
              dir="ltr"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <input
                type="number"
                className={`criterion-input ${
                  isReadonly ? 'input-readonly' : ''
                }`}
                min={0}
                max={criterion.max}
                style={{ width: 80, textAlign: 'center' }}
                readOnly={isReadonly || isLocked}
                disabled={isLocked}
                value={values[criterion.label] ?? ''}
                onChange={(e) =>
                  onChange(
                    criterion.label,
                    e.target.value,
                    criterion.max
                  )
                }
                aria-label={criterion.label}
              />
              <span
                className="criterion-max"
                style={{
                  color: criterion.isPenalty
                    ? 'var(--danger)'
                    : 'var(--text-secondary)',
                }}
              >
                {criterion.isPenalty
                  ? '(-)'
                  : `/ ${criterion.max}`}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
});