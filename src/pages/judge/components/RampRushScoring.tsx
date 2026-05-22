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
import type { UserProfile, TeamData } from '../../../types/competition';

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

interface RampScores {
  cansVal: number;
  cupsVal: number;
  bottlesVal: number;
  timeVal: number;
  canScore: number;
  cupScore: number;
  bottleScore: number;
  gameScore: number;
  timeBonus: number;
  finalScore: number;
}

// ═══════════════════════════════════════
// Pure calculator
// ═══════════════════════════════════════
function calculateRampScores(
  metalCans: number,
  paperCups: number,
  plasticBottles: number,
  timeRemaining: number
): RampScores {
  const clamp = (v: number, max: number) =>
    Math.min(Math.max(Math.floor(v), 0), max);

  const cansVal    = clamp(metalCans, 999);
  const cupsVal    = clamp(paperCups, 999);
  const bottlesVal = clamp(plasticBottles, 999);
  const timeVal    = clamp(timeRemaining, 300);

  const canScore    = 2 * cansVal;
  const cupScore    = 3 * cupsVal;
  const bottleScore = 5 * bottlesVal;
  const gameScore   = canScore + cupScore + bottleScore;
  const timeBonus   =
    gameScore > 0 && timeVal > 0
      ? Math.round((timeVal / 300) * gameScore)
      : 0;
  const finalScore = gameScore + timeBonus;

  return {
    cansVal, cupsVal, bottlesVal, timeVal,
    canScore, cupScore, bottleScore,
    gameScore, timeBonus, finalScore,
  };
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function RampRushScoring({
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

  const [currentRound, setCurrentRound]       = useState(1);
  const [metalCans, setMetalCans]             = useState(0);
  const [paperCups, setPaperCups]             = useState(0);
  const [plasticBottles, setPlasticBottles]   = useState(0);
  const [timeRemaining, setTimeRemaining]     = useState(0);

  // ═══════════════════════════════════════
  // Scores — memoized
  // ═══════════════════════════════════════
  const scores = useMemo<RampScores>(
    () =>
      calculateRampScores(
        metalCans,
        paperCups,
        plasticBottles,
        timeRemaining
      ),
    [metalCans, paperCups, plasticBottles, timeRemaining]
  );

  // ═══════════════════════════════════════
  // Reset form
  // ═══════════════════════════════════════
  const resetForm = useCallback(() => {
    setMetalCans(0);
    setPaperCups(0);
    setPlasticBottles(0);
    setTimeRemaining(0);
  }, []);

  // ═══════════════════════════════════════
  // Load round data
  // ═══════════════════════════════════════
  useEffect(() => {
    if (!teamId) {
      resetForm();
      return;
    }

    let cancelled = false;

    const load = async () => {
      try {
        const snap = await getDoc(
          getMissionRef(teamId, `rr_round_${currentRound}`)
        );
        if (cancelled) return;

        if (snap.exists()) {
          const data = snap.data();
          setMetalCans(data.metalCans ?? 0);
          setPaperCups(data.paperCups ?? 0);
          setPlasticBottles(data.plasticBottles ?? 0);
          setTimeRemaining(data.timeRemaining ?? 0);
        } else {
          resetForm();
        }
      } catch (err) {
        if (!cancelled) {
          console.error('[RampRush] Load error:', err);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [teamId, currentRound, getMissionRef, resetForm]);

  // ═══════════════════════════════════════
  // Recalculate total across all rounds
  // ═══════════════════════════════════════
  const recalculateTotal = useCallback(
    async (tId: string): Promise<void> => {
      let total = 0;

      for (let r = 1; r <= 3; r++) {
        const snap = await getDoc(
          getMissionRef(tId, `rr_round_${r}`)
        );
        if (snap.exists()) {
          total += (snap.data().finalScore as number) || 0;
        }
      }

      const teamRef  = doc(
        db,
        'scores',
        compId,
        'categories',
        catId,
        'teams',
        tId
      );
      const teamSnap = await getDoc(teamRef);
      const oldScore = teamSnap.exists()
        ? (teamSnap.data().score as number | null)
        : null;

      await updateDoc(teamRef, {
        score: total,
        lastUpdated: serverTimestamp(),
        updatedBy: judge.name,
      });

      const selectedTeam = teams.find((t) => t.id === tId);

      await logAudit({
        judgeName: judge.name,
        judgeId: judge.uid,
        competition,
        category,
        teamName: selectedTeam?.teamName || '',
        oldScore,
        newScore: total,
        action: 'edit',
        mission: `Ramp Rush Round ${currentRound}`,
      });
    },
    [
      compId,
      catId,
      judge,
      teams,
      competition,
      category,
      currentRound,
      getMissionRef,
      logAudit,
    ]
  );

  // ═══════════════════════════════════════
  // Submit
  // ═══════════════════════════════════════
  const handleSubmit = useCallback(async () => {
    if (!teamId) {
      showToast('Please select a team.', 'error');
      return;
    }

    showSpinner();
    try {
      await setDoc(
        getMissionRef(teamId, `rr_round_${currentRound}`),
        {
          round: currentRound,
          metalCans: scores.cansVal,
          paperCups: scores.cupsVal,
          plasticBottles: scores.bottlesVal,
          timeRemaining: scores.timeVal,
          finalScore: scores.finalScore,
          updatedBy: judge.name,
          lastUpdated: serverTimestamp(),
        }
      );

      await recalculateTotal(teamId);
      showToast(
        `Round ${currentRound} saved! Score: ${scores.finalScore}`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, 'RampRush:submit', showToast);
    } finally {
      hideSpinner();
    }
  }, [
    teamId,
    currentRound,
    scores,
    judge.name,
    getMissionRef,
    recalculateTotal,
    showToast,
    showSpinner,
    hideSpinner,
  ]);

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <>
      {/* Round Selector */}
      <div className="card" style={{ border: '1px solid var(--accent)' }}>
        <label
          htmlFor="rr-round"
          style={{
            fontWeight: 'bold',
            color: 'var(--accent)',
            fontSize: 16,
          }}
        >
          🏁 Select Round (1, 2, or 3)
        </label>
        <select
          id="rr-round"
          value={currentRound}
          onChange={(e) => setCurrentRound(Number(e.target.value))}
          style={{
            fontWeight: 'bold',
            fontSize: 16,
            marginTop: 10,
            width: '100%',
            padding: 10,
            background: 'var(--bg-input)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-xs)',
            color: 'var(--text-primary)',
          }}
        >
          <option value={1}>Round 1</option>
          <option value={2}>Round 2</option>
          <option value={3}>Round 3</option>
        </select>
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
          🎯 Ramp Rush — Round {currentRound}
        </h2>

        <div className="form-row">
          <ItemScoreInput
            label="🥫 Metal Cans (×2 pts)"
            value={metalCans}
            onChange={setMetalCans}
            subLabel={`= ${scores.canScore} pts`}
          />
          <ItemScoreInput
            label="🥤 Paper Cups (×3 pts)"
            value={paperCups}
            onChange={setPaperCups}
            subLabel={`= ${scores.cupScore} pts`}
          />
          <ItemScoreInput
            label="🧴 Plastic Bottles (×5 pts)"
            value={plasticBottles}
            onChange={setPlasticBottles}
            subLabel={`= ${scores.bottleScore} pts`}
          />
        </div>

        <div className="form-group">
          <label>⏱️ Time Remaining (Sec — Max 300)</label>
          <input
            type="number"
            min={0}
            max={300}
            value={timeRemaining}
            onChange={(e) =>
              setTimeRemaining(Number(e.target.value))
            }
            style={{ textAlign: 'center' }}
          />
        </div>

        <ScoreSummary scores={scores} />

        <button
          className="btn btn-primary"
          onClick={handleSubmit}
          disabled={!teamId}
          style={{ width: '100%', marginTop: 20, fontSize: 16 }}
        >
          💾 Save Round {currentRound}
        </button>
      </div>
    </>
  );
}

// ═══════════════════════════════════════
// Sub-components — memoized
// ═══════════════════════════════════════
const ItemScoreInput = memo(function ItemScoreInput({
  label,
  value,
  onChange,
  subLabel,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  subLabel: string;
}) {
  return (
    <div className="form-group flex-1">
      <label>{label}</label>
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ textAlign: 'center' }}
      />
      <span
        className="text-muted"
        style={{
          textAlign: 'center',
          display: 'block',
          marginTop: 4,
        }}
      >
        {subLabel}
      </span>
    </div>
  );
});

const ScoreSummary = memo(function ScoreSummary({
  scores,
}: {
  scores: RampScores;
}) {
  return (
    <div
      style={{
        background: 'var(--bg-body)',
        padding: 16,
        borderRadius: 8,
        border: '1px solid var(--border)',
        marginTop: 16,
      }}
    >
      <ScoreRow label="🎮 Game Score:" value={scores.gameScore} />
      <ScoreRow
        label="⏱️ Time Bonus:"
        value={scores.timeBonus}
        color="var(--success)"
      />
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          paddingTop: 12,
          borderTop: '2px solid var(--border)',
        }}
      >
        <span style={{ fontWeight: 'bold', fontSize: 18 }}>
          🏆 Final Score:
        </span>
        <span
          style={{
            fontWeight: 'bold',
            fontSize: 24,
            color: 'var(--accent)',
          }}
        >
          {scores.finalScore}
        </span>
      </div>
    </div>
  );
});

const ScoreRow = memo(function ScoreRow({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color?: string;
}) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        marginBottom: 8,
      }}
    >
      <span>{label}</span>
      <span style={{ fontWeight: 'bold', color }}>
        {value}
      </span>
    </div>
  );
});