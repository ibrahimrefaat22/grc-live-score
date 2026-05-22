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
  getDocs,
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
  map: number;
  team1Id: string | null;
  team1Name: string | null;
  team1Score: number | null;
  team2Id: string | null;
  team2Name: string | null;
  team2Score: number | null;
  localTime: number;
  [key: string]: unknown;
}

interface SectionDef {
  label: string;
  max: number;
}

interface TrackScore {
  gameScore: number;
  bonus: number;
  totalScore: number;
}

// ═══════════════════════════════════════
// Constants
// ═══════════════════════════════════════
const MAP_SECTIONS: Readonly<Record<number, readonly SectionDef[]>> =
{
  1: [
    { label: 'Section 1', max: 5 },
    { label: 'Section 2', max: 15 },
    { label: 'Section 3', max: 10 },
    { label: 'Section 4', max: 15 },
    { label: 'Section 5', max: 15 },
    { label: 'Section 6', max: 10 },
    { label: 'Section 7', max: 5 },
  ],
  2: [
    { label: 'Section 1', max: 5 },
    { label: 'Section 2', max: 15 },
    { label: 'Section 3', max: 5 },
    { label: 'Section 4', max: 15 },
    { label: 'Section 5', max: 15 },
    { label: 'Section 6', max: 5 },
    { label: 'Section 7', max: 15 },
  ],
};

const EMPTY_SECTIONS = new Array(7).fill(0) as number[];

// ═══════════════════════════════════════
// Pure calculator
// ═══════════════════════════════════════
function calculateTrackScore(
  secs: number[],
  time: number,
  sections: readonly SectionDef[]
): TrackScore {
  const gameScore = secs.reduce(
    (sum, val, i) =>
      sum + Math.min(Math.max(val, 0), sections[i].max),
    0
  );
  const clampedTime = Math.min(Math.max(time, 0), 180);
  const bonus =
    gameScore > 0 && clampedTime > 0
      ? Math.round((clampedTime / 180) * gameScore)
      : 0;
  return { gameScore, bonus, totalScore: gameScore + bonus };
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function LineRacersScoring({
  judge,
  teams,
  competition,
  category,
}: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();
  const { compId, catId, logAudit } = useScoreData(
    competition,
    category
  );

  const [currentMap, setCurrentMap] = useState(1);
  const [team1Id, setTeam1Id] = useState('');
  const [team2Id, setTeam2Id] = useState('');
  const [t1Sections, setT1Sections] = useState<number[]>([
    ...EMPTY_SECTIONS,
  ]);
  const [t2Sections, setT2Sections] = useState<number[]>([
    ...EMPTY_SECTIONS,
  ]);
  const [t1Time, setT1Time] = useState(0);
  const [t2Time, setT2Time] = useState(0);

  const {
    history,
    isLoading: historyLoading,
    loadHistory,
  } = useMatchHistory<MatchRecord>(competition, category, 'lr_match_');

  // Current map sections
  const sections = useMemo(
    () => MAP_SECTIONS[currentMap],
    [currentMap]
  );

  // ═══════════════════════════════════════
  // Scores — memoized
  // ═══════════════════════════════════════
  const t1Score = useMemo(
    () => calculateTrackScore(t1Sections, t1Time, sections),
    [t1Sections, t1Time, sections]
  );
  const t2Score = useMemo(
    () => calculateTrackScore(t2Sections, t2Time, sections),
    [t2Sections, t2Time, sections]
  );

  // Load history
  useEffect(() => {
    if (teams.length > 0) void loadHistory(teams);
  }, [teams, loadHistory]);

  // ═══════════════════════════════════════
  // Reset track helper
  // ═══════════════════════════════════════
  const resetTrack = useCallback((track: 't1' | 't2') => {
    if (track === 't1') {
      setT1Sections([...EMPTY_SECTIONS]);
      setT1Time(0);
    } else {
      setT2Sections([...EMPTY_SECTIONS]);
      setT2Time(0);
    }
  }, []);

  // ═══════════════════════════════════════
  // Load track data
  // ═══════════════════════════════════════
  const loadTrackData = useCallback(
    async (
      tId: string,
      track: 't1' | 't2',
      cancelRef: { cancelled: boolean }
    ) => {
      try {
        const snap = await getDoc(
          doc(
            db,
            'scores',
            compId,
            'categories',
            catId,
            'teams',
            tId,
            'missions',
            `lr_map${currentMap}`
          )
        );
        if (cancelRef.cancelled) return;

        if (snap.exists()) {
          const data = snap.data();
          if (track === 't1') {
            setT1Sections(
              (data.sections as number[]) || [...EMPTY_SECTIONS]
            );
            setT1Time((data.timeRemaining as number) || 0);
          } else {
            setT2Sections(
              (data.sections as number[]) || [...EMPTY_SECTIONS]
            );
            setT2Time((data.timeRemaining as number) || 0);
          }
        } else {
          resetTrack(track);
        }
      } catch (err) {
        if (!cancelRef.cancelled) {
          console.error('[LineRacers] Load track error:', err);
        }
      }
    },
    [compId, catId, currentMap, resetTrack]
  );

  // Load team 1 data
  useEffect(() => {
    if (!team1Id) {
      resetTrack('t1');
      return;
    }
    const ref = { cancelled: false };
    void loadTrackData(team1Id, 't1', ref);
    return () => {
      ref.cancelled = true;
    };
  }, [team1Id, currentMap, loadTrackData, resetTrack]);

  // Load team 2 data
  useEffect(() => {
    if (!team2Id) {
      resetTrack('t2');
      return;
    }
    const ref = { cancelled: false };
    void loadTrackData(team2Id, 't2', ref);
    return () => {
      ref.cancelled = true;
    };
  }, [team2Id, currentMap, loadTrackData, resetTrack]);

  // ═══════════════════════════════════════
  // Recalculate LR total
  // ═══════════════════════════════════════
  const recalculateLRTotal = useCallback(
    async (tId: string): Promise<void> => {
      const snapshot = await getDocs(
        collection(
          db,
          'scores',
          compId,
          'categories',
          catId,
          'teams',
          tId,
          'missions'
        )
      );

      let map1Best = 0;
      let map2Best = 0;

      snapshot.forEach((d) => {
        if (!d.id.startsWith('lr_match_')) return;
        const data = d.data();
        const score =
          data.team1Id === tId
            ? (data.team1Score as number)
            : data.team2Id === tId
              ? (data.team2Score as number)
              : 0;
        if (data.map === 1 && score > map1Best) map1Best = score;
        if (data.map === 2 && score > map2Best) map2Best = score;
      });

      const bestScore = Math.max(map1Best, map2Best);

      await updateDoc(
        doc(
          db,
          'scores',
          compId,
          'categories',
          catId,
          'teams',
          tId
        ),
        {
          score: bestScore,
          map1Score: map1Best,
          map2Score: map2Best,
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
    if (!team1Id && !team2Id) {
      showToast('Please select at least one team.', 'error');
      return;
    }
    if (team1Id && team2Id && team1Id === team2Id) {
      showToast('Select two different teams.', 'error');
      return;
    }

    const t1 = teams.find((t) => t.id === team1Id);
    const t2 = teams.find((t) => t.id === team2Id);

    showSpinner();
    try {
      const matchId = `lr_match_${Date.now()}`;
      const matchData = {
        matchId,
        map: currentMap,
        team1Id: team1Id || null,
        team1Name: t1?.teamName || null,
        team1Score: t1 ? t1Score.totalScore : null,
        team2Id: team2Id || null,
        team2Name: t2?.teamName || null,
        team2Score: t2 ? t2Score.totalScore : null,
        judgeId: judge.uid,
        judgeName: judge.name,
        timestamp: serverTimestamp(),
        localTime: Date.now(),
      };

      const missionRef = (tId: string, mId: string) =>
        doc(
          db,
          'scores',
          compId,
          'categories',
          catId,
          'teams',
          tId,
          'missions',
          mId
        );

      const mapRef = (tId: string) =>
        doc(
          db,
          'scores',
          compId,
          'categories',
          catId,
          'teams',
          tId,
          'missions',
          `lr_map${currentMap}`
        );

      // Save team 1
      if (team1Id) {
        await Promise.all([
          setDoc(missionRef(team1Id, matchId), matchData),
          setDoc(mapRef(team1Id), {
            map: currentMap,
            sections: t1Sections,
            timeRemaining: t1Time,
            finalScore: t1Score.totalScore,
            updatedBy: judge.name,
            lastUpdated: serverTimestamp(),
          }),
        ]);
        await recalculateLRTotal(team1Id);
      }

      // Save team 2
      if (team2Id) {
        await Promise.all([
          setDoc(missionRef(team2Id, matchId), matchData),
          setDoc(mapRef(team2Id), {
            map: currentMap,
            sections: t2Sections,
            timeRemaining: t2Time,
            finalScore: t2Score.totalScore,
            updatedBy: judge.name,
            lastUpdated: serverTimestamp(),
          }),
        ]);
        await recalculateLRTotal(team2Id);
      }

      await logAudit({
        judgeName: judge.name,
        judgeId: judge.uid,
        competition,
        category,
        teamName: `Map ${currentMap}: ${t1?.teamName || 'None'} vs ${t2?.teamName || 'None'}`,
        action: 'lineracers_match',
      });

      showToast('Runs saved!', 'success');
      resetTrack('t1');
      resetTrack('t2');
      setTeam1Id('');
      setTeam2Id('');
      await loadHistory(teams);
    } catch (err) {
      handleFirestoreError(err, 'LineRacers:submit', showToast);
    } finally {
      hideSpinner();
    }
  }, [
    team1Id, team2Id, t1Sections, t2Sections,
    t1Time, t2Time, t1Score, t2Score,
    currentMap, teams, judge, competition, category,
    compId, catId, recalculateLRTotal, resetTrack,
    logAudit, loadHistory, showToast, showSpinner, hideSpinner,
  ]);

  // ═══════════════════════════════════════
  // Delete run
  // ═══════════════════════════════════════
  const deleteRun = useCallback(
    async (
      matchId: string,
      t1Id: string,
      t2Id: string
    ): Promise<void> => {
      if (!window.confirm('Delete this run?')) return;

      showSpinner();
      try {
        const mRef = (tId: string) =>
          doc(
            db,
            'scores',
            compId,
            'categories',
            catId,
            'teams',
            tId,
            'missions',
            matchId
          );

        await Promise.all([
          t1Id ? deleteDoc(mRef(t1Id)) : Promise.resolve(),
          t2Id ? deleteDoc(mRef(t2Id)) : Promise.resolve(),
        ]);

        await Promise.all([
          t1Id ? recalculateLRTotal(t1Id) : Promise.resolve(),
          t2Id ? recalculateLRTotal(t2Id) : Promise.resolve(),
        ]);

        showToast('Run deleted.', 'success');
        await loadHistory(teams);
      } catch (err) {
        handleFirestoreError(err, 'LineRacers:delete', showToast);
      } finally {
        hideSpinner();
      }
    },
    [
      compId, catId, teams, recalculateLRTotal,
      loadHistory, showToast, showSpinner, hideSpinner,
    ]
  );

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <>
      <div className="card">
        <h2 className="card-title">
          🏎️ Line Racers Dual Run (Simultaneous)
        </h2>

        {/* Map Selector */}
        <div className="form-group" style={{ marginBottom: 20 }}>
          <label>Select Map</label>
          <div style={{ display: 'flex', gap: 10 }}>
            {[1, 2].map((m) => (
              <button
                key={m}
                className={`btn ${currentMap === m ? 'btn-primary' : 'btn-secondary'
                  }`}
                style={{ flex: 1 }}
                onClick={() => setCurrentMap(m)}
                aria-pressed={currentMap === m}
              >
                Map {m}
              </button>
            ))}
          </div>
        </div>

        <h3
          style={{
            textAlign: 'center',
            color: 'var(--text-primary)',
            marginBottom: 15,
          }}
        >
          📋 Map {currentMap} — Sections
        </h3>

        <div className="teams-panels-row">
          <TrackPanel
            color="accent"
            label="Track A"
            sections={sections}
            trackSections={t1Sections}
            trackTime={t1Time}
            teamId={team1Id}
            otherTeamId={team2Id}
            teams={teams}
            scoreData={t1Score}
            onTeamChange={setTeam1Id}
            onSectionsChange={setT1Sections}
            onTimeChange={setT1Time}
          />
          <TrackPanel
            color="danger"
            label="Track B"
            sections={sections}
            trackSections={t2Sections}
            trackTime={t2Time}
            teamId={team2Id}
            otherTeamId={team1Id}
            teams={teams}
            scoreData={t2Score}
            onTeamChange={setTeam2Id}
            onSectionsChange={setT2Sections}
            onTimeChange={setT2Time}
          />
        </div>

        <div style={{ marginTop: 20, textAlign: 'center' }}>
          <button
            className="btn btn-primary"
            onClick={handleSubmit}
            style={{ width: '100%', maxWidth: 400, fontSize: 18 }}
          >
            💾 Save Runs
          </button>
        </div>
      </div>

      {/* Run History */}
      <div className="card" style={{ marginTop: 20 }}>
        <h2 className="card-title">📜 Run History</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Map</th>
                <th>🔵 Track A</th>
                <th>🔴 Track B</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr>
                  <td colSpan={4} className="cell-empty">
                    {historyLoading
                      ? 'Loading history...'
                      : 'No runs recorded yet.'}
                  </td>
                </tr>
              ) : (
                history.map((match) => (
                  <LRHistoryRow
                    key={match.matchId}
                    match={match}
                    onDelete={deleteRun}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

// ═══════════════════════════════════════
// Sub-components — memoized
// ═══════════════════════════════════════
interface TrackPanelProps {
  color: 'accent' | 'danger';
  label: string;
  sections: readonly SectionDef[];
  trackSections: number[];
  trackTime: number;
  teamId: string;
  otherTeamId: string;
  teams: TeamData[];
  scoreData: TrackScore;
  onTeamChange: (v: string) => void;
  onSectionsChange: (s: number[]) => void;
  onTimeChange: (t: number) => void;
}

const TrackPanel = memo(function TrackPanel({
  color,
  label,
  sections,
  trackSections,
  trackTime,
  teamId,
  otherTeamId,
  teams,
  scoreData,
  onTeamChange,
  onSectionsChange,
  onTimeChange,
}: TrackPanelProps) {
  const colorVar = `var(--${color})`;
  const emoji = color === 'accent' ? '🔵' : '🔴';

  return (
    <div className="track-panel">
      <h3
        className="track-panel-title"
        style={{ color: colorVar, borderBottomColor: colorVar }}
      >
        {emoji} {label}
      </h3>

      <div className="form-group">
        <label>Select Team for {label}</label>
        <select
          value={teamId}
          onChange={(e) => onTeamChange(e.target.value)}
        >
          <option value="">— Select Team (Optional) —</option>
          {teams.map((t) => (
            <option
              key={t.id}
              value={t.id}
              disabled={t.id === otherTeamId}
            >
              {t.teamNumber ? `#${t.teamNumber} — ` : ''}
              {t.teamName}
            </option>
          ))}
        </select>
      </div>

      {sections.map((sec, i) => (
        <SectionInput
          key={i}
          section={sec}
          value={trackSections[i] ?? 0}
          onChange={(val) => {
            const next = [...trackSections];
            next[i] = Math.min(val, sec.max);
            onSectionsChange(next);
          }}
        />
      ))}

      <div className="form-group" style={{ marginTop: 15 }}>
        <label>Time Remaining (Sec - Max 180)</label>
        <input
          type="number"
          min={0}
          max={180}
          value={trackTime}
          onChange={(e) =>
            onTimeChange(
              Math.min(Number(e.target.value) || 0, 180)
            )
          }
          style={{ textAlign: 'center' }}
        />
      </div>

      <div
        className="track-score-display"
        style={{ borderColor: colorVar }}
      >
        <h4 style={{ margin: 0 }}>
          Score:{' '}
          <span
            style={{ color: colorVar, fontSize: 24 }}
          >
            {scoreData.totalScore}
          </span>
        </h4>
      </div>
    </div>
  );
});

// ─────────────────────────────────────
const SectionInput = memo(function SectionInput({
  section,
  value,
  onChange,
}: {
  section: SectionDef;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div
      className="criterion-row"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
      }}
    >
      <span style={{ fontSize: 13, fontWeight: 600 }}>
        {section.label}
      </span>
      <div
        dir="ltr"
        style={{ display: 'flex', alignItems: 'center', gap: 8 }}
      >
        <input
          type="number"
          min={0}
          max={section.max}
          value={value}
          onChange={(e) =>
            onChange(Number(e.target.value) || 0)
          }
          style={{
            width: 60,
            textAlign: 'center',
            padding: 6,
            background: 'var(--bg-input)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-xs)',
            color: 'var(--text-primary)',
          }}
          aria-label={`${section.label} score`}
        />
        <span
          style={{
            fontSize: 13,
            fontWeight: 'bold',
            color: 'var(--text-secondary)',
          }}
        >
          / {section.max}
        </span>
      </div>
    </div>
  );
});

// ─────────────────────────────────────
const LRHistoryRow = memo(function LRHistoryRow({
  match,
  onDelete,
}: {
  match: MatchRecord;
  onDelete: (matchId: string, t1Id: string, t2Id: string) => void;
}) {
  const time = new Date(match.localTime).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <tr>
      <td>
        <span
          style={{
            background: 'var(--accent)',
            color: '#fff',
            padding: '4px 8px',
            borderRadius: 4,
            fontSize: 12,
          }}
        >
          Map {match.map}
        </span>
        <br />
        <span
          style={{
            fontSize: 11,
            color: 'var(--text-muted)',
            fontWeight: 'bold',
          }}
        >
          {time}
        </span>
      </td>
      <td>
        {match.team1Id ? `🔵 ${match.team1Name}` : '—'}
        {match.team1Score !== null && (
          <>
            <br />
            <b>({match.team1Score} pts)</b>
          </>
        )}
      </td>
      <td>
        {match.team2Id ? `🔴 ${match.team2Name}` : '—'}
        {match.team2Score !== null && (
          <>
            <br />
            <b>({match.team2Score} pts)</b>
          </>
        )}
      </td>
      <td>
        <button
          className="btn btn-xs btn-outline-danger"
          onClick={() =>
            onDelete(
              match.matchId,
              match.team1Id || '',
              match.team2Id || ''
            )
          }
          aria-label={`Delete run at ${time}`}
        >
          🗑️
        </button>
      </td>
    </tr>
  );
});