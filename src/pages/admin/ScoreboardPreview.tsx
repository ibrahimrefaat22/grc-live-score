import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  memo,
} from 'react';
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  getDocs,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  COMPETITIONS_DATA,
  getCriteriaForJudge,
  sanitizeId,
} from '../../constants/competitions';
import type { TeamData } from '../../types/competition';

// ═══════════════════════════════════════
// Types
// ═══════════════════════════════════════
interface PreviewTeam extends TeamData {
  missionsData: Record<string, Record<string, unknown>>;
}

type MedalClass = 'gold' | 'silver' | 'bronze' | '';

// ═══════════════════════════════════════
// Pure helpers
// ═══════════════════════════════════════
function getMedalClass(
  rank: number,
  hasScore: boolean
): MedalClass {
  if (!hasScore) return '';
  if (rank === 1) return 'gold';
  if (rank === 2) return 'silver';
  if (rank === 3) return 'bronze';
  return '';
}

function sortTeams(teams: PreviewTeam[]): PreviewTeam[] {
  const withScore = teams
    .filter((t) => t.score != null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const withoutScore = teams.filter((t) => t.score == null);
  return [...withScore, ...withoutScore];
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function ScoreboardPreview() {
  const mainTabs = useMemo(
    () => Object.keys(COMPETITIONS_DATA),
    []
  );

  const [activeMainTab, setActiveMainTab] = useState(
    mainTabs[0] || ''
  );
  const [activeComp, setActiveComp] = useState('');
  const [activeCat, setActiveCat]   = useState('');
  const [teams, setTeams]           = useState<PreviewTeam[]>([]);
  const [loading, setLoading]       = useState(false);

  const missionsCache = useRef<
    Record<string, Record<string, Record<string, unknown>>>
  >({});

  // ═══════════════════════════════════════
  // Auto-select first comp/cat
  // ═══════════════════════════════════════
  useEffect(() => {
    if (activeMainTab && COMPETITIONS_DATA[activeMainTab]) {
      const comps = Object.keys(COMPETITIONS_DATA[activeMainTab]);
      setActiveComp(comps[0] || '');
    }
  }, [activeMainTab]);

  useEffect(() => {
    if (
      activeMainTab &&
      activeComp &&
      COMPETITIONS_DATA[activeMainTab]?.[activeComp]
    ) {
      const cats = COMPETITIONS_DATA[activeMainTab][activeComp];
      setActiveCat(cats[0] || '');
    }
  }, [activeMainTab, activeComp]);

  // ═══════════════════════════════════════
  // Real-time listener with mission caching
  // ═══════════════════════════════════════
  useEffect(() => {
    if (!activeComp || !activeCat) return;

    missionsCache.current = {};
    setLoading(true);

    const cId  = sanitizeId(activeComp);
    const catId = sanitizeId(activeCat);

    const q = query(
      collection(
        db,
        'scores',
        cId,
        'categories',
        catId,
        'teams'
      ),
      orderBy('score', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      async (snapshot) => {
        try {
          // Only fetch missions for changed teams
          const changedIds = new Set<string>();

          snapshot.docChanges().forEach((change) => {
            if (
              change.type === 'added' ||
              change.type === 'modified'
            ) {
              changedIds.add(change.doc.id);
            }
            if (change.type === 'removed') {
              delete missionsCache.current[change.doc.id];
            }
          });

          await Promise.all(
            Array.from(changedIds).map(async (teamId) => {
              const mSnap = await getDocs(
                collection(
                  db,
                  'scores',
                  cId,
                  'categories',
                  catId,
                  'teams',
                  teamId,
                  'missions'
                )
              );
              const data: Record<
                string,
                Record<string, unknown>
              > = {};
              mSnap.forEach((mDoc) => {
                data[mDoc.id] =
                  mDoc.data() as Record<string, unknown>;
              });
              missionsCache.current[teamId] = data;
            })
          );

          const allTeams: PreviewTeam[] = snapshot.docs.map(
            (docSnap) => ({
              id: docSnap.id,
              ...docSnap.data(),
              missionsData:
                missionsCache.current[docSnap.id] || {},
            } as PreviewTeam)
          );

          setTeams(sortTeams(allTeams));
          setLoading(false);
        } catch (err) {
          console.error('[ScoreboardPreview] Load error:', err);
          setLoading(false);
        }
      },
      (error) => {
        console.error(
          '[ScoreboardPreview] Snapshot error:',
          error
        );
        setLoading(false);
      }
    );

    return () => {
      unsubscribe();
      missionsCache.current = {};
    };
  }, [activeComp, activeCat]);

  // ═══════════════════════════════════════
  // Criteria — memoized
  // ═══════════════════════════════════════
  const criteria = useMemo(
    () => getCriteriaForJudge(activeComp, activeCat),
    [activeComp, activeCat]
  );

  // ═══════════════════════════════════════
  // Table headers — memoized
  // ═══════════════════════════════════════
  const tableHeaders = useMemo(() => {
    if (!criteria) {
      return [
        <th key="m1">M1</th>,
        <th key="m2">M2</th>,
        <th key="m3">M3</th>,
      ];
    }

    switch (criteria.kind) {
      case 'standard': {
        const heads = Array.from(
          { length: criteria.missions },
          (_, i) => <th key={`m${i + 1}`}>M{i + 1}</th>
        );
        if (criteria.hasTiebreaker) {
          heads.push(<th key="tb">TB</th>);
        }
        return heads;
      }
      case 'tabs':
        return criteria.tabs.map((t) => (
          <th key={t.tabId}>{t.title}</th>
        ));
      case 'billiards':
        return [
          <th key="balls">Balls</th>,
          <th key="8ball">8-Ball</th>,
          <th key="bonus">Bonus</th>,
          <th key="pens">Pens</th>,
        ];
      case 'ramp_rush':
        return [
          <th key="game">Game</th>,
          <th key="bonus">Bonus</th>,
        ];
      case 'line_racers':
        return [
          <th key="map1">Map 1</th>,
          <th key="map2">Map 2</th>,
        ];
      case 'tug_of_war':
        return [
          <th key="matches">Matches</th>,
          <th key="wins">Wins</th>,
        ];
      default:
        return [];
    }
  }, [criteria]);

  // ═══════════════════════════════════════
  // Render team detail cells — useCallback
  // ═══════════════════════════════════════
  const renderTeamDetails = useCallback(
    (team: PreviewTeam) => {
      const ms = team.missionsData || {};

      if (!criteria) {
        return [
          <td key="m1">{(ms['mission_1'] as { total?: number })?.total ?? '—'}</td>,
          <td key="m2">{(ms['mission_2'] as { total?: number })?.total ?? '—'}</td>,
          <td key="m3">{(ms['mission_3'] as { total?: number })?.total ?? '—'}</td>,
        ];
      }

      switch (criteria.kind) {
        case 'standard': {
          const cells = Array.from(
            { length: criteria.missions },
            (_, i) => {
              const mData = ms[`mission_${i + 1}`] as
                | { total?: number }
                | undefined;
              return (
                <td key={`m${i + 1}`}>
                  {mData?.total ?? '—'}
                </td>
              );
            }
          );
          if (criteria.hasTiebreaker) {
            const tbData = ms['tiebreaker'] as
              | { practicalScore?: number }
              | undefined;
            cells.push(
              <td key="tb">
                {tbData?.practicalScore ?? '—'}
              </td>
            );
          }
          return cells;
        }

        case 'tabs':
          return criteria.tabs.map((t) => {
            const tabData = ms[t.tabId] as
              | { total?: number }
              | undefined;
            return (
              <td key={t.tabId}>{tabData?.total ?? '—'}</td>
            );
          });

        case 'billiards': {
          const b = ms['billiards'] as
            | Record<string, unknown>
            | undefined;
          if (!b) {
            return [
              <td key="balls">—</td>,
              <td key="8ball">—</td>,
              <td key="bonus">—</td>,
              <td key="pens">—</td>,
            ];
          }
          const pens =
            Object.values(
              (b.penalties as Record<string, number>) || {}
            ).reduce((sum, v) => sum + (v || 0), 0);
          const ballScore =
            5 * ((b.ballsPocketed as number) || 0);
          const eightScore = b.eightBall ? 10 : 0;
          return [
            <td key="balls">{ballScore}</td>,
            <td key="8ball">{eightScore}</td>,
            <td key="bonus">
              {((b.finalScore as number) || 0) -
                ballScore -
                eightScore}
            </td>,
            <td key="pens" style={{ color: 'var(--danger)' }}>
              {pens > 0 ? `-${pens}` : '—'}
            </td>,
          ];
        }

        case 'ramp_rush': {
          const rr = ms['ramp_rush'] as
            | Record<string, number>
            | undefined;
          if (!rr) {
            return [
              <td key="game">—</td>,
              <td key="bonus">—</td>,
            ];
          }
          const base =
            2 * (rr.metalCans || 0) +
            3 * (rr.paperCups || 0) +
            5 * (rr.plasticBottles || 0);
          return [
            <td key="game">{base}</td>,
            <td key="bonus">{(rr.finalScore || 0) - base}</td>,
          ];
        }

        case 'line_racers': {
          const map1 = ms['lr_map1'] as
            | { finalScore?: number }
            | undefined;
          const map2 = ms['lr_map2'] as
            | { finalScore?: number }
            | undefined;
          return [
            <td key="map1">{map1?.finalScore ?? '—'}</td>,
            <td key="map2">{map2?.finalScore ?? '—'}</td>,
          ];
        }

        case 'tug_of_war': {
          const matches = Object.values(ms).filter((m) =>
            String(
              (m as Record<string, unknown>).matchId || ''
            ).startsWith('tow_')
          );
          const wins = matches.filter(
            (m) =>
              (m as Record<string, unknown>).winnerId ===
              team.id
          ).length;
          return [
            <td key="matches">{matches.length}</td>,
            <td key="wins">{wins}</td>,
          ];
        }

        default:
          return [];
      }
    },
    [criteria]
  );

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <section className="admin-section section-active">
      <h1 className="page-title">🏆 Scoreboard Preview</h1>
      <p className="page-subtitle">
        This mirrors what viewers see on the public scoreboard.
      </p>

      {/* Main Tabs */}
      <div className="preview-tabs">
        {mainTabs.map((tab) => (
          <button
            key={tab}
            className={`tab-btn ${
              activeMainTab === tab ? 'active' : ''
            }`}
            onClick={() => setActiveMainTab(tab)}
            aria-pressed={activeMainTab === tab}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Competition Buttons */}
      <div className="preview-comps buttons-row visible">
        {activeMainTab &&
          COMPETITIONS_DATA[activeMainTab] &&
          Object.keys(COMPETITIONS_DATA[activeMainTab]).map(
            (comp) => (
              <button
                key={comp}
                className={`comp-btn ${
                  activeComp === comp ? 'active' : ''
                }`}
                onClick={() => setActiveComp(comp)}
                aria-pressed={activeComp === comp}
              >
                {comp}
              </button>
            )
          )}
      </div>

      {/* Category Buttons */}
      <div className="preview-cats buttons-row categories-row visible">
        {activeMainTab &&
          activeComp &&
          COMPETITIONS_DATA[activeMainTab]?.[activeComp]?.map(
            (cat) => (
              <button
                key={cat}
                className={`cat-btn ${
                  activeCat === cat ? 'active' : ''
                }`}
                onClick={() => setActiveCat(cat)}
                aria-pressed={activeCat === cat}
              >
                {cat}
              </button>
            )
          )}
      </div>

      {/* Board */}
      <div className="preview-board-wrapper">
        <div className="scoreboard-live visible">
          {loading ? (
            <div className="board-loading" role="status">
              <div className="spinner-ring small" />
              <p>Loading detailed scores...</p>
            </div>
          ) : teams.length === 0 ? (
            <div className="board-placeholder">
              <div className="placeholder-icon" aria-hidden="true">
                🏆
              </div>
              <p>
                No teams found for {activeComp} - {activeCat}
              </p>
            </div>
          ) : (
            <>
              <div className="board-header">
                <h3>{activeComp}</h3>
                <span className="board-category-badge">
                  {activeCat}
                </span>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 60 }}>Rank</th>
                      <th>Team Name</th>
                      <th style={{ width: 80 }}>Team #</th>
                      {tableHeaders}
                      <th style={{ width: 100 }}>Total</th>
                      <th style={{ width: 150 }}>Judge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teams.map((team, index) => (
                      <PreviewTeamRow
                        key={team.id}
                        team={team}
                        rank={index + 1}
                        detailCells={renderTeamDetails(team)}
                      />
                    ))}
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

// ═══════════════════════════════════════
// PreviewTeamRow — memoized
// ═══════════════════════════════════════
const PreviewTeamRow = memo(function PreviewTeamRow({
  team,
  rank,
  detailCells,
}: {
  team: PreviewTeam;
  rank: number;
  detailCells: React.ReactNode[];
}) {
  const hasScore = team.score != null;
  const medal    = getMedalClass(rank, hasScore);

  return (
    <tr>
      <td>
        <span className={`rank-circle ${medal}`}>{rank}</span>
      </td>
      <td>
        <div style={{ fontWeight: 700 }}>{team.teamName}</div>
      </td>
      <td>
        <span className="text-muted">
          {team.teamNumber || '—'}
        </span>
      </td>
      {detailCells}
      <td>
        <span className={`score-display ${medal}`}>
          {hasScore ? team.score : '—'}
        </span>
      </td>
      <td className="cell-email">{team.updatedBy || '—'}</td>
    </tr>
  );
});