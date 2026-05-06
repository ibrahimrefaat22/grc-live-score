import { useState, useEffect } from 'react';
import { doc, getDoc, setDoc, addDoc, updateDoc, getDocs, deleteDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useUI } from '../../../context/UIContext';
import { sanitizeId } from '../../../constants/competitions';
import type { UserProfile, TeamData } from '../../../types/competition';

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
  [key: string]: any;
}

const MAP_SECTIONS: Record<number, { label: string; max: number }[]> = {
  1: [
    { label: 'Section 1', max: 5 }, { label: 'Section 2', max: 15 }, { label: 'Section 3', max: 10 },
    { label: 'Section 4', max: 15 }, { label: 'Section 5', max: 15 }, { label: 'Section 6', max: 10 }, { label: 'Section 7', max: 5 }
  ],
  2: [
    { label: 'Section 1', max: 5 }, { label: 'Section 2', max: 15 }, { label: 'Section 3', max: 5 },
    { label: 'Section 4', max: 15 }, { label: 'Section 5', max: 15 }, { label: 'Section 6', max: 5 }, { label: 'Section 7', max: 15 }
  ]
};

export default function LineRacersScoring({ judge, teams, competition, category }: Props) {
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [currentMap, setCurrentMap] = useState(1);
  const [team1Id, setTeam1Id] = useState('');
  const [team2Id, setTeam2Id] = useState('');
  const [t1Sections, setT1Sections] = useState<number[]>(new Array(7).fill(0));
  const [t2Sections, setT2Sections] = useState<number[]>(new Array(7).fill(0));
  const [t1Time, setT1Time] = useState(0);
  const [t2Time, setT2Time] = useState(0);
  const [history, setHistory] = useState<MatchRecord[]>([]);

  useEffect(() => {
    loadHistory();
  }, [teams]);

  useEffect(() => {
    if (team1Id) loadTrackData(team1Id, 't1');
    else resetTrack('t1');
  }, [team1Id, currentMap]);

  useEffect(() => {
    if (team2Id) loadTrackData(team2Id, 't2');
    else resetTrack('t2');
  }, [team2Id, currentMap]);

  const sections = MAP_SECTIONS[currentMap];

  const calculateTrackScore = (secs: number[], time: number) => {
    let gameScore = 0;
    secs.forEach((val, i) => {
      gameScore += Math.min(Math.max(val, 0), sections[i].max);
    });
    const clampedTime = Math.min(Math.max(time, 0), 180);
    const bonus = (gameScore > 0 && clampedTime > 0) ? Math.round((clampedTime / 180) * gameScore) : 0;
    return { gameScore, bonus, totalScore: gameScore + bonus };
  };

  const t1Score = calculateTrackScore(t1Sections, t1Time);
  const t2Score = calculateTrackScore(t2Sections, t2Time);

  const loadTrackData = async (tId: string, track: string) => {
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);
      const docSnap = await getDoc(
        doc(db, 'scores', compId, 'categories', catId, 'teams', tId, 'missions', `lr_map${currentMap}`)
      );
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (track === 't1') {
          setT1Sections(data.sections || new Array(7).fill(0));
          setT1Time(data.timeRemaining || 0);
        } else {
          setT2Sections(data.sections || new Array(7).fill(0));
          setT2Time(data.timeRemaining || 0);
        }
      } else {
        resetTrack(track);
      }
    } catch (err) {
      console.error('Load LR track error:', err);
    }
  };

  const resetTrack = (track: string) => {
    if (track === 't1') { setT1Sections(new Array(7).fill(0)); setT1Time(0); }
    else { setT2Sections(new Array(7).fill(0)); setT2Time(0); }
  };

  const loadHistory = async () => {
    const matchMap: Record<string, MatchRecord> = {};
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);
      for (const team of teams) {
        const mSnap = await getDocs(collection(db, 'scores', compId, 'categories', catId, 'teams', team.id, 'missions'));
        mSnap.forEach(d => {
          if (d.id.startsWith('lr_match_')) matchMap[d.id] = d.data() as MatchRecord;
        });
      }
    } catch (err) {
      console.error('History error:', err);
    }
    setHistory(Object.values(matchMap).sort((a, b) => (b.localTime || 0) - (a.localTime || 0)));
  };

  const recalculateLRTotal = async (tId: string, compId: string, catId: string) => {
    const mSnap = await getDocs(collection(db, 'scores', compId, 'categories', catId, 'teams', tId, 'missions'));
    let map1Best = 0, map2Best = 0;

    mSnap.forEach(d => {
      if (d.id.startsWith('lr_match_')) {
        const data = d.data();
        const score = data.team1Id === tId ? data.team1Score : (data.team2Id === tId ? data.team2Score : 0);
        if (data.map === 1 && score > map1Best) map1Best = score;
        if (data.map === 2 && score > map2Best) map2Best = score;
      }
    });

    const bestScore = Math.max(map1Best, map2Best);
    await updateDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', tId), {
      score: bestScore, map1Score: map1Best, map2Score: map2Best,
      lastUpdated: serverTimestamp(), updatedBy: judge.name
    });
  };

  const handleSubmit = async () => {
    if (!team1Id && !team2Id) return showToast('Please select at least one team.', 'error');
    if (team1Id && team2Id && team1Id === team2Id) return showToast('Select two different teams.', 'error');

    const t1 = teams.find(t => t.id === team1Id);
    const t2 = teams.find(t => t.id === team2Id);

    showSpinner();
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);
      const matchId = 'lr_match_' + Date.now();

      const matchData = {
        matchId, map: currentMap,
        team1Id: team1Id || null, team1Name: t1?.teamName || null, team1Score: t1 ? t1Score.totalScore : null,
        team2Id: team2Id || null, team2Name: t2?.teamName || null, team2Score: t2 ? t2Score.totalScore : null,
        judgeId: judge.uid, judgeName: judge.name,
        timestamp: serverTimestamp(), localTime: Date.now()
      };

      if (team1Id) {
        await setDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', team1Id, 'missions', matchId), matchData);
        await setDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', team1Id, 'missions', `lr_map${currentMap}`), {
          map: currentMap, sections: t1Sections, timeRemaining: t1Time,
          finalScore: t1Score.totalScore, updatedBy: judge.name, lastUpdated: serverTimestamp()
        });
        await recalculateLRTotal(team1Id, compId, catId);
      }

      if (team2Id) {
        await setDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', team2Id, 'missions', matchId), matchData);
        await setDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', team2Id, 'missions', `lr_map${currentMap}`), {
          map: currentMap, sections: t2Sections, timeRemaining: t2Time,
          finalScore: t2Score.totalScore, updatedBy: judge.name, lastUpdated: serverTimestamp()
        });
        await recalculateLRTotal(team2Id, compId, catId);
      }

      await addDoc(collection(db, 'auditLog'), {
        judgeName: judge.name, judgeId: judge.uid, competition, category,
        teamName: `Map ${currentMap} Run: ${t1?.teamName || 'None'} vs ${t2?.teamName || 'None'}`,
        action: 'lineracers_match', timestamp: serverTimestamp()
      });

      hideSpinner();
      showToast('Runs saved!', 'success');

      resetTrack('t1'); resetTrack('t2');
      setTeam1Id(''); setTeam2Id('');
      loadHistory();
    } catch (err) {
      hideSpinner();
      console.error(err);
      showToast('Failed to save runs.', 'error');
    }
  };

  const deleteRun = async (matchId: string, t1Id: string, t2Id: string) => {
    if (!window.confirm('Delete this run?')) return;
    showSpinner();
    try {
      const compId = sanitizeId(competition);
      const catId = sanitizeId(category);
      if (t1Id) await deleteDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', t1Id, 'missions', matchId));
      if (t2Id) await deleteDoc(doc(db, 'scores', compId, 'categories', catId, 'teams', t2Id, 'missions', matchId));
      if (t1Id) await recalculateLRTotal(t1Id, compId, catId);
      if (t2Id) await recalculateLRTotal(t2Id, compId, catId);
      hideSpinner();
      showToast('Run deleted.', 'success');
      loadHistory();
    } catch (err) {
      hideSpinner();
      showToast('Error deleting run.', 'error');
    }
  };

  const renderTrackPanel = (
    color: string, label: string, trackSections: number[],
    setTrackSections: (s: number[]) => void,
    trackTime: number, setTrackTime: (t: number) => void,
    trackTeamId: string, setTrackTeamId: (v: string) => void,
    otherTeamId: string, scoreData: { gameScore: number; bonus: number; totalScore: number }
  ) => (
    <div style={{ flex: 1, minWidth: '300px', background: 'var(--bg-body)', padding: '15px', borderRadius: '8px', border: '1px solid var(--border)' }}>
      <h3 style={{ color: `var(--${color})`, borderBottom: `2px solid var(--${color})`, paddingBottom: '10px', marginBottom: '15px' }}>
        {color === 'accent' ? '🔵' : '🔴'} {label}
      </h3>
      <div className="form-group">
        <label>Select Team for {label}</label>
        <select value={trackTeamId} onChange={e => setTrackTeamId(e.target.value)}>
          <option value="">— Select Team (Optional) —</option>
          {teams.map(t => (
            <option key={t.id} value={t.id} disabled={t.id === otherTeamId}>
              {t.teamNumber ? `#${t.teamNumber} — ` : ''}{t.teamName}
            </option>
          ))}
        </select>
      </div>

      {sections.map((sec, i) => (
        <div key={i} className="criterion-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <span style={{ fontSize: '13px', fontWeight: 600 }}>{sec.label}</span>
          <div dir="ltr" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="number" min="0" max={sec.max}
              value={trackSections[i]}
              onChange={e => {
                const newSecs = [...trackSections];
                newSecs[i] = Math.min(Number(e.target.value) || 0, sec.max);
                setTrackSections(newSecs);
              }}
              style={{ width: '60px', textAlign: 'center', padding: '6px', background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 'var(--radius-xs)', color: 'var(--text-primary)' }}
            />
            <span style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--text-secondary)' }}>/ {sec.max}</span>
          </div>
        </div>
      ))}

      <div className="form-group" style={{ marginTop: '15px' }}>
        <label>Time Remaining (Sec - Max 180)</label>
        <input type="number" min="0" max="180" value={trackTime}
          onChange={e => setTrackTime(Math.min(Number(e.target.value) || 0, 180))}
          style={{ textAlign: 'center' }} />
      </div>

      <div style={{ background: 'var(--bg-card)', padding: '15px', borderRadius: '8px', marginTop: '15px', textAlign: 'center', border: `1px solid var(--${color})` }}>
        <h4 style={{ margin: 0 }}>Score: <span style={{ color: `var(--${color})`, fontSize: '24px' }}>{scoreData.totalScore}</span></h4>
      </div>
    </div>
  );

  return (
    <>
      <div className="card">
        <h2 className="card-title">🏎️ Line Racers Dual Run (Simultaneous)</h2>

        {/* Map Selector */}
        <div className="form-group" style={{ marginBottom: '20px' }}>
          <label>Select Map</label>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button className={`btn ${currentMap === 1 ? 'btn-primary' : 'btn-secondary'}`}
              style={{ flex: 1 }} onClick={() => setCurrentMap(1)}>Map 1</button>
            <button className={`btn ${currentMap === 2 ? 'btn-primary' : 'btn-secondary'}`}
              style={{ flex: 1 }} onClick={() => setCurrentMap(2)}>Map 2</button>
          </div>
        </div>

        <h3 style={{ textAlign: 'center', color: 'var(--text-primary)', marginBottom: '15px' }}>
          📋 Map {currentMap} — Sections
        </h3>

        <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
          {renderTrackPanel('accent', 'Track A', t1Sections, setT1Sections, t1Time, setT1Time, team1Id, setTeam1Id, team2Id, t1Score)}
          {renderTrackPanel('danger', 'Track B', t2Sections, setT2Sections, t2Time, setT2Time, team2Id, setTeam2Id, team1Id, t2Score)}
        </div>

        <div style={{ marginTop: '20px', textAlign: 'center' }}>
          <button className="btn btn-primary" onClick={handleSubmit}
            style={{ width: '100%', maxWidth: '400px', fontSize: '18px' }}>
            💾 Save Runs
          </button>
        </div>
      </div>

      {/* Run History */}
      <div className="card" style={{ marginTop: '20px' }}>
        <h2 className="card-title">📜 Run History</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Map</th><th>🔵 Track A</th><th>🔴 Track B</th><th>Action</th></tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr><td colSpan={4} className="cell-empty">No runs recorded yet.</td></tr>
              ) : (
                history.map(match => {
                  const time = new Date(match.localTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  return (
                    <tr key={match.matchId}>
                      <td>
                        <span style={{ background: 'var(--accent)', color: '#fff', padding: '4px 8px', borderRadius: '4px', fontSize: '12px' }}>
                          Map {match.map}
                        </span>
                        <br />
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 'bold' }}>{time}</span>
                      </td>
                      <td>{match.team1Id ? `🔵 ${match.team1Name}` : '—'} {match.team1Score !== null && <><br /><b>({match.team1Score} pts)</b></>}</td>
                      <td>{match.team2Id ? `🔴 ${match.team2Name}` : '—'} {match.team2Score !== null && <><br /><b>({match.team2Score} pts)</b></>}</td>
                      <td>
                        <button className="btn btn-xs btn-outline-danger"
                          onClick={() => deleteRun(match.matchId, match.team1Id || '', match.team2Id || '')}>🗑️</button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}