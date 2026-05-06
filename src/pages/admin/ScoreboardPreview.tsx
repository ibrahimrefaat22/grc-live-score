import { useState, useEffect, useRef } from 'react';
import { collection, query, orderBy, onSnapshot, getDocs } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { COMPETITIONS_DATA, getCriteriaForJudge, sanitizeId } from '../../constants/competitions';
import type { TeamData } from '../../types/competition';

interface PreviewTeam extends TeamData {
  missionsData: Record<string, any>;
}

export default function ScoreboardPreview() {
  const mainTabs = Object.keys(COMPETITIONS_DATA);

  const [activeMainTab, setActiveMainTab] = useState<string>(mainTabs[0] || '');
  const [activeComp, setActiveComp] = useState<string>('');
  const [activeCat, setActiveCat] = useState<string>('');
  const [teams, setTeams] = useState<PreviewTeam[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  // Cache for missions data to avoid re-fetching unchanged missions
  const missionsCache = useRef<Record<string, Record<string, any>>>({});

  useEffect(() => {
    if (activeMainTab && COMPETITIONS_DATA[activeMainTab]) {
      const comps = Object.keys(COMPETITIONS_DATA[activeMainTab]);
      setActiveComp(comps[0] || '');
    }
  }, [activeMainTab]);

  useEffect(() => {
    if (activeMainTab && activeComp && COMPETITIONS_DATA[activeMainTab]?.[activeComp]) {
      const cats = COMPETITIONS_DATA[activeMainTab][activeComp];
      setActiveCat(cats[0] || '');
    }
  }, [activeMainTab, activeComp]);

  useEffect(() => {
    if (!activeComp || !activeCat) return;

    // Clear cache when switching competition/category
    missionsCache.current = {};
    setLoading(true);

    const cId = sanitizeId(activeComp);
    const catId = sanitizeId(activeCat);
    const q = query(
      collection(db, "scores", cId, "categories", catId, "teams"),
      orderBy("score", "desc")
    );

    const unsubscribe = onSnapshot(q, async (snapshot) => {
      try {
        // Only fetch missions for changed docs
        const changedTeamIds = new Set<string>();
        snapshot.docChanges().forEach(change => {
          if (change.type === 'added' || change.type === 'modified') {
            changedTeamIds.add(change.doc.id);
          }
          if (change.type === 'removed') {
            delete missionsCache.current[change.doc.id];
          }
        });

        // Fetch missions only for changed teams
        await Promise.all(
          Array.from(changedTeamIds).map(async (teamId) => {
            const mSnap = await getDocs(
              collection(db, "scores", cId, "categories", catId, "teams", teamId, "missions")
            );
            const missionsData: Record<string, any> = {};
            mSnap.forEach(mDoc => {
              missionsData[mDoc.id] = mDoc.data();
            });
            missionsCache.current[teamId] = missionsData;
          })
        );

        // Build teams list using cached missions
        const allTeamsData: PreviewTeam[] = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data(),
          missionsData: missionsCache.current[docSnap.id] || {}
        } as PreviewTeam));

        const withScore = allTeamsData.filter(t => t.score !== null && t.score !== undefined);
        const withoutScore = allTeamsData.filter(t => t.score === null || t.score === undefined);
        withScore.sort((a, b) => (b.score || 0) - (a.score || 0));

        setTeams([...withScore, ...withoutScore]);
        setLoading(false);
      } catch (err) {
        console.error("Preview load error", err);
        setLoading(false);
      }
    }, (error) => {
      console.error("Preview snapshot error:", error);
      setLoading(false);
    });

    return () => {
      unsubscribe();
      missionsCache.current = {};
    };
  }, [activeComp, activeCat]);

  const criteria = getCriteriaForJudge(activeComp, activeCat);

  const renderTableHeaders = () => {
    const headers = [];
    if (!criteria || criteria.missions) {
      const mCount = criteria ? criteria.missions : 3;
      for (let i = 1; i <= mCount; i++) headers.push(<th key={`m${i}`}>M{i}</th>);
      if (criteria?.hasTiebreaker) headers.push(<th key="tb">TB</th>);
    } else if (criteria.type === "tabs") {
      criteria.tabs.forEach((t: any) => headers.push(<th key={t.tabId}>{t.title}</th>));
    } else if (criteria.type === "billiards") {
      headers.push(<th key="balls">Balls</th>, <th key="8ball">8-Ball</th>, <th key="bonus">Bonus</th>, <th key="pens">Pens</th>);
    } else if (criteria.type === "ramp_rush") {
      headers.push(<th key="game">Game</th>, <th key="bonus">Bonus</th>);
    } else if (criteria.type === "line_racers") {
      headers.push(<th key="map1">Map 1</th>, <th key="map2">Map 2</th>);
    } else if (criteria.type === "tug_of_war") {
      headers.push(<th key="matches">Matches</th>, <th key="wins">Wins</th>);
    }
    return headers;
  };

  const renderTeamDetails = (team: PreviewTeam) => {
    const cells = [];
    const ms = team.missionsData || {};

    if (!criteria || criteria.missions) {
      const mCount = criteria ? criteria.missions : 3;
      for (let i = 1; i <= mCount; i++) {
        cells.push(<td key={`m${i}`}>{ms[`mission_${i}`]?.total ?? "—"}</td>);
      }
      if (criteria?.hasTiebreaker) {
        cells.push(<td key="tb">{ms.tiebreaker?.practicalScore ?? "—"}</td>);
      }
    } else if (criteria.type === "tabs") {
      criteria.tabs.forEach((t: any) => cells.push(<td key={t.tabId}>{ms[t.tabId]?.total ?? "—"}</td>));
    } else if (criteria.type === "billiards") {
      const b = ms.billiards;
      if (b) {
        const pens = (b.penalties?.earlyEightBall || 0) + (b.penalties?.excessiveContact || 0) +
          (b.penalties?.manualInterference || 0) + (b.penalties?.blockOpponent || 0);
        cells.push(
          <td key="balls">{5 * (b.ballsPocketed || 0)}</td>,
          <td key="8ball">{b.eightBall ? 10 : 0}</td>,
          <td key="bonus">{(b.finalScore || 0) - (5 * (b.ballsPocketed || 0) + (b.eightBall ? 10 : 0))}</td>,
          <td key="pens" style={{ color: 'var(--danger)' }}>{pens > 0 ? `-${pens}` : "—"}</td>
        );
      } else {
        cells.push(<td key="balls">—</td>, <td key="8ball">—</td>, <td key="bonus">—</td>, <td key="pens">—</td>);
      }
    } else if (criteria.type === "ramp_rush") {
      const rr = ms.ramp_rush;
      if (rr) {
        const base = 2 * (rr.metalCans || 0) + 3 * (rr.paperCups || 0) + 5 * (rr.plasticBottles || 0);
        cells.push(<td key="game">{base}</td>, <td key="bonus">{(rr.finalScore || 0) - base}</td>);
      } else {
        cells.push(<td key="game">—</td>, <td key="bonus">—</td>);
      }
    } else if (criteria.type === "line_racers") {
      cells.push(
        <td key="map1">{ms.lr_map1?.finalScore ?? "—"}</td>,
        <td key="map2">{ms.lr_map2?.finalScore ?? "—"}</td>
      );
    } else if (criteria.type === "tug_of_war") {
      const matches = Object.values(ms).filter((m: any) => m.matchId?.startsWith("tow_"));
      const wins = matches.filter((m: any) => m.winnerId === team.id).length;
      cells.push(<td key="matches">{matches.length}</td>, <td key="wins">{wins}</td>);
    }
    return cells;
  };

  return (
    <section className="admin-section section-active">
      <h1 className="page-title">🏆 Scoreboard Preview</h1>
      <p className="page-subtitle">This mirrors what viewers see on the public scoreboard.</p>

      <div className="preview-tabs">
        {mainTabs.map(tab => (
          <button
            key={tab}
            className={`tab-btn ${activeMainTab === tab ? 'active' : ''}`}
            onClick={() => setActiveMainTab(tab)}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="preview-comps buttons-row visible">
        {activeMainTab && COMPETITIONS_DATA[activeMainTab] &&
          Object.keys(COMPETITIONS_DATA[activeMainTab]).map(comp => (
            <button
              key={comp}
              className={`comp-btn ${activeComp === comp ? 'active' : ''}`}
              onClick={() => setActiveComp(comp)}
            >
              {comp}
            </button>
          ))}
      </div>

      <div className="preview-cats buttons-row categories-row visible">
        {activeMainTab && activeComp && COMPETITIONS_DATA[activeMainTab]?.[activeComp]?.map(cat => (
          <button
            key={cat}
            className={`cat-btn ${activeCat === cat ? 'active' : ''}`}
            onClick={() => setActiveCat(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="preview-board-wrapper">
        <div className="scoreboard-live visible">
          {loading ? (
            <div className="board-loading">
              <div className="spinner-ring small"></div>
              <p>Loading detailed scores...</p>
            </div>
          ) : teams.length === 0 ? (
            <div className="board-placeholder">
              <div className="placeholder-icon">🏆</div>
              <p>No teams found for {activeComp} - {activeCat}</p>
            </div>
          ) : (
            <>
              <div className="board-header">
                <h3>{activeComp}</h3>
                <span className="board-category-badge">{activeCat}</span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: '60px' }}>Rank</th>
                      <th>Team Name</th>
                      <th style={{ width: '80px' }}>Team ID</th>
                      {renderTableHeaders()}
                      <th style={{ width: '100px' }}>Total Score</th>
                      <th style={{ width: '150px' }}>Judge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teams.map((team, index) => {
                      const hasScore = team.score !== null && team.score !== undefined;
                      const rankCounter = index + 1;
                      const medal = hasScore
                        ? rankCounter === 1 ? "gold" : rankCounter === 2 ? "silver" : rankCounter === 3 ? "bronze" : ""
                        : "";
                      return (
                        <tr key={team.id}>
                          <td><span className={`rank-circle ${medal}`}>{rankCounter}</span></td>
                          <td><div style={{ fontWeight: 700 }}>{team.teamName}</div></td>
                          <td><span className="text-muted">{team.teamNumber || "—"}</span></td>
                          {renderTeamDetails(team)}
                          <td><span className={`score-display ${medal}`}>{hasScore ? team.score : "—"}</span></td>
                          <td className="cell-email">{team.updatedBy || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}