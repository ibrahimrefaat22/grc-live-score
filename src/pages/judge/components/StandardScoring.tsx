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
  StandardCriteria,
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

type MissionId = number | 'tiebreaker';

interface MissionStatuses {
  [key: string]: boolean;
}

// ═══════════════════════════════════════
// Pure helpers
// ═══════════════════════════════════════
function sumCriteriaValues(
  values: Record<string, number>
): number {
  return Object.values(values).reduce(
    (sum, v) => sum + (Number(v) || 0),
    0
  );
}

function isMissionEnabled(
  missionNum: MissionId,
  teamId: string,
  criteriaData: StandardCriteria,
  statuses: MissionStatuses
): boolean {
  if (!teamId) return false;
  if (missionNum === 1) return true;
  if (missionNum === 'tiebreaker') {
    return statuses[`mission_${criteriaData.missions}`] === true;
  }
  return statuses[`mission_${(missionNum as number) - 1}`] === true;
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function StandardScoring({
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

  const [currentMission, setCurrentMission] =
    useState<MissionId>(1);
  const [criteriaValues, setCriteriaValues] =
    useState<Record<string, number>>({});
  const [isLocked, setIsLocked]     = useState(false);
  const [missionTotal, setMissionTotal] = useState(0);
  const [missionStatuses, setMissionStatuses] =
    useState<MissionStatuses>({});

  // Tiebreaker
  const [tbScore, setTbScore] = useState<number | ''>('');
  const [tbTime, setTbTime]   = useState('');

  // ═══════════════════════════════════════
  // Criteria data — memoized
  // ═══════════════════════════════════════
  const criteriaData = useMemo<StandardCriteria | null>(() => {
    const data = getCriteriaForJudge(competition, category);
    if (data?.kind === 'standard') return data;
    return null;
  }, [competition, category]);

  // Current mission max — memoized
  const currentMissionMax = useMemo(() => {
    if (!criteriaData || currentMission === 'tiebreaker') return 0;
    return criteriaData.sections
      .filter(
        (s) =>
          !s.missionNumber ||
          s.missionNumber === currentMission
      )
      .reduce(
        (acc, s) =>
          acc + s.criteria.reduce((cAcc, c) => cAcc + c.max, 0),
        0
      );
  }, [criteriaData, currentMission]);

  // ═══════════════════════════════════════
  // Load scores when team or mission changes
  // ═══════════════════════════════════════
  useEffect(() => {
    if (!teamId || !criteriaData) {
      setCriteriaValues({});
      setTbScore('');
      setTbTime('');
      setIsLocked(false);
      setMissionTotal(0);
      return;
    }

    let cancelled = false;

    const load = async () => {
      showSpinner();
      try {
        if (currentMission === 'tiebreaker') {
          const snap = await getDoc(
            getMissionRef(teamId, 'tiebreaker')
          );
          if (cancelled) return;

          if (snap.exists()) {
            const data = snap.data();
            setTbScore(data.practicalScore ?? '');
            setTbTime(data.completionTime ?? '');
          } else {
            setTbScore('');
            setTbTime('');
          }
          setIsLocked(false);
        } else {
          const snap = await getDoc(
            getMissionRef(teamId, `mission_${currentMission}`)
          );
          if (cancelled) return;

          if (snap.exists()) {
            const data = snap.data();
            const values = (data.criteria || {}) as Record<
              string,
              number
            >;
            setCriteriaValues(values);
            setIsLocked(data.locked === true);
            setMissionTotal(sumCriteriaValues(values));
          } else {
            setCriteriaValues({});
            setIsLocked(false);
            setMissionTotal(0);
          }
        }
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(
            err,
            'StandardScoring:load',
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
    currentMission,
    criteriaData,
    getMissionRef,
    showSpinner,
    hideSpinner,
    showToast,
  ]);

  // ═══════════════════════════════════════
  // Update mission statuses when team changes
  // ═══════════════════════════════════════
  useEffect(() => {
    if (!teamId || !criteriaData) {
      setMissionStatuses({});
      return;
    }

    let cancelled = false;

    const updateStatuses = async () => {
      const statuses: MissionStatuses = {};

      try {
        for (let i = 1; i <= criteriaData.missions; i++) {
          const snap = await getDoc(
            getMissionRef(teamId, `mission_${i}`)
          );
          if (cancelled) return;
          statuses[`mission_${i}`] = snap.exists();
        }

        if (criteriaData.hasTiebreaker) {
          const tbSnap = await getDoc(
            getMissionRef(teamId, 'tiebreaker')
          );
          if (cancelled) return;
          statuses['tiebreaker'] = tbSnap.exists();
        }

        setMissionStatuses(statuses);
        setCurrentMission(1);
      } catch (err) {
        if (!cancelled) {
          console.error('[StandardScoring] Status load error:', err);
        }
      }
    };

    void updateStatuses();
    return () => {
      cancelled = true;
    };
  }, [teamId, criteriaData, getMissionRef]);

  // ═══════════════════════════════════════
  // Criterion change handler
  // ═══════════════════════════════════════
  const handleCriterionChange = useCallback(
    (label: string, value: string, max: number) => {
      const clamped =
        value === ''
          ? 0
          : Math.min(Math.max(Number(value), 0), max);

      setCriteriaValues((prev) => {
        const next = { ...prev, [label]: clamped };
        setMissionTotal(sumCriteriaValues(next));
        return next;
      });
    },
    []
  );

  // ═══════════════════════════════════════
  // Submit
  // ═══════════════════════════════════════
  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!teamId || !criteriaData) return;

      const selectedTeam = teams.find((t) => t.id === teamId);
      if (!selectedTeam) return;

      showSpinner();

      try {
        // ── Tiebreaker save ──────────────────
        if (currentMission === 'tiebreaker') {
          if (tbScore === '') {
            hideSpinner();
            showToast('Enter the practical score.', 'error');
            return;
          }

          await setDoc(getMissionRef(teamId, 'tiebreaker'), {
            practicalScore: Number(tbScore),
            completionTime: tbTime,
            updatedBy: judge.name,
            lastUpdated: serverTimestamp(),
          });

          await logAudit({
            judgeName: judge.name,
            judgeId: judge.uid,
            competition,
            category,
            teamName: selectedTeam.teamName,
            oldScore: null,
            newScore: Number(tbScore),
            action: 'tiebreaker',
          });

          hideSpinner();
          showToast('Tie-breaker saved!', 'success');
          setMissionStatuses((prev) => ({
            ...prev,
            tiebreaker: true,
          }));
          return;
        }

        // ── Validation ───────────────────────
        const visibleSections = criteriaData.sections.filter(
          (s) =>
            !s.missionNumber ||
            s.missionNumber === currentMission
        );

        const hasEmptyField = visibleSections.some((section) =>
          section.criteria.some(
            (c) =>
              c.max > 0 &&
              criteriaValues[c.label] === undefined
          )
        );

        if (hasEmptyField) {
          hideSpinner();
          showToast('Please fill in all criteria fields.', 'error');
          return;
        }

        // ── Lock check ───────────────────────
        const missionRef = getMissionRef(
          teamId,
          `mission_${currentMission}`
        );
        const checkSnap = await getDoc(missionRef);

        if (checkSnap.exists() && checkSnap.data().locked) {
          hideSpinner();
          showToast(
            `Mission ${currentMission} is locked. Ask admin to unlock.`,
            'error'
          );
          return;
        }

        // ── Save mission ─────────────────────
        await setDoc(missionRef, {
          missionNumber: currentMission,
          criteria: criteriaValues,
          total: missionTotal,
          updatedBy: judge.name,
          lastUpdated: serverTimestamp(),
          locked: true,
        });

        setIsLocked(true);

        // ── Recalculate total ────────────────
        let totalTeamScore = 0;
        const missionScores: Record<string, number | null> = {};

        for (let i = 1; i <= criteriaData.missions; i++) {
          const mSnap = await getDoc(
            getMissionRef(teamId, `mission_${i}`)
          );
          if (mSnap.exists()) {
            const t = (mSnap.data().total as number) || 0;
            totalTeamScore += t;
            missionScores[`mission${i}Score`] = t;
          } else {
            missionScores[`mission${i}Score`] = null;
          }
        }

        await updateDoc(
          doc(
            db,
            'scores',
            compId,
            'categories',
            catId,
            'teams',
            teamId
          ),
          {
            score: totalTeamScore,
            ...missionScores,
            lastUpdated: serverTimestamp(),
            updatedBy: judge.name,
          }
        );

        await logAudit({
          judgeName: judge.name,
          judgeId: judge.uid,
          competition,
          category,
          teamName: selectedTeam.teamName,
          oldScore: selectedTeam.score ?? null,
          newScore: totalTeamScore,
          mission: currentMission,
          action: 'edit',
        });

        hideSpinner();
        showToast(
          `Mission ${currentMission} saved for "${selectedTeam.teamName}"!`,
          'success'
        );

        // Update statuses
        setMissionStatuses((prev) => ({
          ...prev,
          [`mission_${currentMission}`]: true,
        }));

        // Auto-advance to next mission
        if (
          typeof currentMission === 'number' &&
          currentMission < criteriaData.missions
        ) {
          setCurrentMission(currentMission + 1);
        } else if (criteriaData.hasTiebreaker) {
          setCurrentMission('tiebreaker');
        }
      } catch (err) {
        hideSpinner();
        handleFirestoreError(
          err,
          'StandardScoring:submit',
          showToast
        );
      }
    },
    [
      teamId,
      criteriaData,
      currentMission,
      criteriaValues,
      missionTotal,
      tbScore,
      tbTime,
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
    <div id="criteria-section">
      {/* Mission Selector */}
      <div className="card">
        <h2 className="card-title">🎯 Select Mission</h2>
        <div className="mission-selector">
          <MissionSelector
            criteriaData={criteriaData}
            currentMission={currentMission}
            missionStatuses={missionStatuses}
            teamId={teamId}
            onSelect={setCurrentMission}
            isMissionEnabled={(m) =>
              isMissionEnabled(
                m,
                teamId,
                criteriaData,
                missionStatuses
              )
            }
          />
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
        <h2 className="card-title">📋 Score Criteria</h2>
        <form onSubmit={handleSubmit}>
          {/* Tiebreaker */}
          {currentMission === 'tiebreaker' && (
            <TiebreakerForm
              criteriaData={criteriaData}
              tbScore={tbScore}
              tbTime={tbTime}
              onScoreChange={setTbScore}
              onTimeChange={setTbTime}
            />
          )}

          {/* Standard Missions */}
          {currentMission !== 'tiebreaker' &&
            criteriaData.sections
              .filter(
                (s) =>
                  !s.missionNumber ||
                  s.missionNumber === currentMission
              )
              .map((section, idx) => (
                <CriteriaSection
                  key={idx}
                  title={section.title}
                  criteria={section.criteria}
                  values={criteriaValues}
                  isLocked={isLocked}
                  onChange={handleCriterionChange}
                />
              ))}

          {/* Total Bar */}
          {currentMission !== 'tiebreaker' && (
            <div className="criteria-total-bar">
              <span>Mission {currentMission} Total:</span>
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
                  {missionTotal}
                </span>
                <span>/ {currentMissionMax}</span>
              </div>
            </div>
          )}

          <div className="form-actions">
            <button
              type="submit"
              className={`btn ${
                isLocked ? 'btn-secondary' : 'btn-primary'
              }`}
              disabled={isLocked || !teamId}
            >
              {isLocked
                ? '🔒 Locked (Ask Admin)'
                : '💾 Save Scores'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════
// Sub-components — all memoized
// ═══════════════════════════════════════
interface MissionSelectorProps {
  criteriaData: StandardCriteria;
  currentMission: MissionId;
  missionStatuses: MissionStatuses;
  teamId: string;
  onSelect: (m: MissionId) => void;
  isMissionEnabled: (m: MissionId) => boolean;
}

const MissionSelector = memo(function MissionSelector({
  criteriaData,
  currentMission,
  missionStatuses,
  onSelect,
  isMissionEnabled,
}: MissionSelectorProps) {
  return (
    <>
      {Array.from({ length: criteriaData.missions }, (_, i) => {
        const mNum    = i + 1;
        const enabled = isMissionEnabled(mNum);
        const done    = missionStatuses[`mission_${mNum}`];

        return (
          <button
            key={`m${mNum}`}
            type="button"
            className={`btn btn-sm ${
              currentMission === mNum
                ? 'btn-primary'
                : 'btn-secondary'
            }`}
            onClick={() => onSelect(mNum)}
            disabled={!enabled}
            title={
              !enabled
                ? `Complete Mission ${mNum - 1} first`
                : undefined
            }
            aria-pressed={currentMission === mNum}
          >
            Mission {mNum} {done ? '✓' : ''}
          </button>
        );
      })}

      {criteriaData.hasTiebreaker && (
        <button
          key="tb"
          type="button"
          className={`btn btn-sm ${
            currentMission === 'tiebreaker'
              ? 'btn-primary'
              : 'btn-secondary'
          }`}
          onClick={() => onSelect('tiebreaker')}
          disabled={!isMissionEnabled('tiebreaker')}
          title={
            !isMissionEnabled('tiebreaker')
              ? `Complete Mission ${criteriaData.missions} first`
              : undefined
          }
          aria-pressed={currentMission === 'tiebreaker'}
        >
          Tie-breaker{' '}
          {missionStatuses['tiebreaker'] ? '✓' : ''}
        </button>
      )}
    </>
  );
});

// ─────────────────────────────────────
interface CriteriaSectionProps {
  title: string;
  criteria: readonly Criterion[];
  values: Record<string, number>;
  isLocked: boolean;
  onChange: (label: string, value: string, max: number) => void;
}

const CriteriaSection = memo(function CriteriaSection({
  title,
  criteria,
  values,
  isLocked,
  onChange,
}: CriteriaSectionProps) {
  return (
    <div className="criteria-section-block">
      <h4 className="criteria-section-title">{title}</h4>
      {criteria.map((criterion, idx) => (
        <CriterionRow
          key={idx}
          criterion={criterion}
          value={values[criterion.label]}
          isLocked={isLocked}
          onChange={onChange}
        />
      ))}
    </div>
  );
});

// ─────────────────────────────────────
interface CriterionRowProps {
  criterion: Criterion;
  value: number | undefined;
  isLocked: boolean;
  onChange: (label: string, value: string, max: number) => void;
}

const CriterionRow = memo(function CriterionRow({
  criterion,
  value,
  isLocked,
  onChange,
}: CriterionRowProps) {
  const isReadonly = criterion.max === 0;

  return (
    <div className="criterion-row">
      <div className="criterion-label">
        <span>{criterion.label}</span>
      </div>
      <div
        dir="ltr"
        style={{ display: 'flex', alignItems: 'center', gap: 8 }}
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
          value={value ?? ''}
          onChange={(e) =>
            onChange(criterion.label, e.target.value, criterion.max)
          }
          aria-label={criterion.label}
        />
        <span className="criterion-max">/ {criterion.max}</span>
      </div>
    </div>
  );
});

// ─────────────────────────────────────
interface TiebreakerFormProps {
  criteriaData: StandardCriteria;
  tbScore: number | '';
  tbTime: string;
  onScoreChange: (v: number | '') => void;
  onTimeChange: (v: string) => void;
}

const TiebreakerForm = memo(function TiebreakerForm({
  criteriaData,
  tbScore,
  tbTime,
  onScoreChange,
  onTimeChange,
}: TiebreakerFormProps) {
  return (
    <div className="criteria-section-block">
      <h4 className="criteria-section-title">
        ⏱️ Tie-breaker Record
      </h4>
      <p className="text-muted" style={{ marginBottom: 16 }}>
        للتسجيل فقط — لا يُضاف للنتيجة النهائية.
      </p>
      <div className="criterion-row">
        <div className="criterion-label">
          <span>{criteriaData.tiebreakerLabel}</span>
        </div>
        <div
          dir="ltr"
          style={{ display: 'flex', alignItems: 'center', gap: 8 }}
        >
          <input
            type="number"
            className="criterion-input"
            min={0}
            max={criteriaData.tiebreakerMax}
            style={{ width: 80, textAlign: 'center' }}
            value={tbScore}
            onChange={(e) =>
              onScoreChange(
                e.target.value === '' ? '' : Number(e.target.value)
              )
            }
            aria-label={criteriaData.tiebreakerLabel}
          />
          <span className="criterion-max">
            / {criteriaData.tiebreakerMax}
          </span>
        </div>
      </div>
      <div className="criterion-row">
        <div className="criterion-label">
          <span>Completion Time</span>
        </div>
        <div
          dir="ltr"
          style={{ display: 'flex', alignItems: 'center', gap: 8 }}
        >
          <input
            type="text"
            className="criterion-input"
            placeholder="e.g. 14:32"
            style={{ width: 80, textAlign: 'center' }}
            value={tbTime}
            onChange={(e) => onTimeChange(e.target.value)}
            aria-label="Completion Time"
          />
        </div>
      </div>
    </div>
  );
});