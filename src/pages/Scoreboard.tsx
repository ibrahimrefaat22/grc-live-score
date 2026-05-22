import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useTransition,
} from 'react';
import { Link } from 'react-router-dom';
import {
  collection,
  query,
  orderBy,
  onSnapshot,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { COMPETITIONS_DATA, sanitizeId } from '../constants/competitions';

// ═══════════════════════════════════════
// Types
// ═══════════════════════════════════════
interface ScoreTeam {
  id: string;
  teamName: string;
  teamNumber?: string;
  score?: number | null;
}

// ═══════════════════════════════════════
// Constants — static, allocated once
// ═══════════════════════════════════════
const MAIN_TABS = Object.keys(COMPETITIONS_DATA);

const TAB_ICONS: Record<string, string> = {
  'Smart Programming': '💻',
  'Robotics': '🤖',
};

type MedalClass = 'gold' | 'silver' | 'bronze' | '';
type MedalIcon = '🥇' | '🥈' | '🥉' | string;

interface MedalInfo {
  medalClass: MedalClass;
  medalIcon: MedalIcon;
}

const MEDAL_MAP: MedalInfo[] = [
  { medalClass: 'gold',   medalIcon: '🥇' },
  { medalClass: 'silver', medalIcon: '🥈' },
  { medalClass: 'bronze', medalIcon: '🥉' },
];

function getMedalInfo(rank: number, hasScore: boolean): MedalInfo {
  if (!hasScore || rank > 3) {
    return { medalClass: '', medalIcon: `#${rank}` };
  }
  return MEDAL_MAP[rank - 1];
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function Scoreboard() {
  const [activeTab, setActiveTab]   = useState(MAIN_TABS[0] || '');
  const [activeComp, setActiveComp] = useState<string | null>(null);
  const [activeCat, setActiveCat]   = useState<string | null>(null);
  const [teams, setTeams]           = useState<ScoreTeam[]>([]);
  const [loading, setLoading]       = useState(false);
  const [heroVisible, setHeroVisible] = useState(false);

  // Non-urgent state transitions
  const [, startTransition] = useTransition();

  // ═══════════════════════════════════════
  // Body class + hero animation
  // ═══════════════════════════════════════
  useEffect(() => {
    document.body.classList.add('page-scoreboard');
    // Delay one frame for CSS transition
    const rafId = requestAnimationFrame(() => setHeroVisible(true));
    return () => {
      cancelAnimationFrame(rafId);
      document.body.classList.remove('page-scoreboard');
    };
  }, []);

  // ═══════════════════════════════════════
  // Reset on tab change
  // ═══════════════════════════════════════
  useEffect(() => {
    startTransition(() => {
      setActiveComp(null);
      setActiveCat(null);
      setTeams([]);
    });
  }, [activeTab]);

  useEffect(() => {
    startTransition(() => {
      setActiveCat(null);
      setTeams([]);
    });
  }, [activeComp]);

  // ═══════════════════════════════════════
  // Real-time Firestore listener
  // ═══════════════════════════════════════
  useEffect(() => {
    if (!activeComp || !activeCat) return;

    setLoading(true);

    const compId = sanitizeId(activeComp);
    const catId  = sanitizeId(activeCat);

    const q = query(
      collection(db, 'scores', compId, 'categories', catId, 'teams'),
      orderBy('score', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: ScoreTeam[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            teamName:   String(data.teamName ?? ''),
            teamNumber: data.teamNumber ? String(data.teamNumber) : undefined,
            score:      data.score as number | null | undefined,
          };
        });

        setTeams(list);
        setLoading(false);
      },
      (error) => {
        console.error('[Scoreboard] Snapshot error:', error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [activeComp, activeCat]);

  // ═══════════════════════════════════════
  // Derived data
  // ═══════════════════════════════════════
  const competitions = useMemo(
    () => COMPETITIONS_DATA[activeTab] ?? {},
    [activeTab]
  );

  const categories = useMemo(
    () => (activeComp ? competitions[activeComp] ?? [] : []),
    [activeComp, competitions]
  );

  const maxScore = useMemo(() => {
    if (teams.length === 0) return 1;
    return Math.max(
      ...teams.map((t) => t.score ?? 0),
      1
    );
  }, [teams]);

  // ═══════════════════════════════════════
  // Handlers — stable references
  // ═══════════════════════════════════════
  const handleTabChange = useCallback((tab: string) => {
    startTransition(() => setActiveTab(tab));
  }, []);

  const handleCompChange = useCallback((comp: string) => {
    startTransition(() => setActiveComp(comp));
  }, []);

  const handleCatChange = useCallback((cat: string) => {
    startTransition(() => setActiveCat(cat));
  }, []);

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <div className="scoreboard-page">

      {/* ── Hero ──────────────────────────── */}
      <div
        className={`scoreboard-hero ${heroVisible ? 'hero-visible' : ''}`}
      >
        <div className="hero-content">
          <h1 className="hero-title">🏆 Live Scoreboard</h1>
          <p className="hero-subtitle">
            Programming &amp; Robotics Competition
          </p>
          <div className="live-badge" aria-label="Live updates">
            <span className="live-dot" aria-hidden="true" />
            <span>LIVE</span>
          </div>
        </div>
      </div>

      <div className="scoreboard-container">

        {/* ── Main Tabs ─────────────────────── */}
        <nav
          className="scoreboard-tabs"
          aria-label="Competition categories"
        >
          {MAIN_TABS.map((tab) => (
            <button
              key={tab}
              className={`tab-btn ${activeTab === tab ? 'active' : ''}`}
              onClick={() => handleTabChange(tab)}
              aria-pressed={activeTab === tab}
            >
              <span aria-hidden="true">{TAB_ICONS[tab] ?? ''}</span>{' '}
              {tab}
            </button>
          ))}
        </nav>

        {/* ── Competition Selector ──────────── */}
        <p className="section-label" aria-hidden="true">
          Select Competition
        </p>
        <div
          className="buttons-row"
          role="group"
          aria-label="Select competition"
          style={{ justifyContent: 'center' }}
        >
          {Object.keys(competitions).map((comp) => (
            <button
              key={comp}
              className={`comp-btn ${activeComp === comp ? 'active' : ''}`}
              onClick={() => handleCompChange(comp)}
              aria-pressed={activeComp === comp}
            >
              {comp}
            </button>
          ))}
        </div>

        {/* ── Category Selector ─────────────── */}
        {categories.length > 0 && (
          <div
            className="buttons-row categories-row visible"
            role="group"
            aria-label="Select category"
            style={{ justifyContent: 'center' }}
          >
            {categories.map((cat) => (
              <button
                key={cat}
                className={`cat-btn ${activeCat === cat ? 'active' : ''}`}
                onClick={() => handleCatChange(cat)}
                aria-pressed={activeCat === cat}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* ── Board Content ─────────────────── */}
        <div className="scoreboard-content visible">
          {!activeComp || !activeCat ? (
            <EmptyPlaceholder
              icon="🏆"
              message="Select a competition and category to view live scores"
            />
          ) : loading ? (
            <div className="board-loading" role="status">
              <div className="spinner-ring" />
              <p>Loading scores...</p>
            </div>
          ) : teams.length === 0 ? (
            <EmptyPlaceholder
              icon="📋"
              title="No scores yet"
              subtitle={`${activeComp} — ${activeCat}`}
              message="Scores will appear here in real-time once judges submit them."
            />
          ) : (
            <BoardResults
              teams={teams}
              activeComp={activeComp}
              activeCat={activeCat}
              maxScore={maxScore}
            />
          )}
        </div>

      </div>

      {/* ── Footer ────────────────────────── */}
      <footer className="scoreboard-footer">
        <p>Scores update in real-time • No refresh needed</p>
        <Link to="/login" className="footer-link">
          🔐 Judge / Admin Login
        </Link>
      </footer>

    </div>
  );
}

// ═══════════════════════════════════════
// Sub-components — extracted for clarity
// ═══════════════════════════════════════
interface EmptyPlaceholderProps {
  icon: string;
  title?: string;
  subtitle?: string;
  message?: string;
}

function EmptyPlaceholder({
  icon,
  title,
  subtitle,
  message,
}: EmptyPlaceholderProps) {
  return (
    <div className="board-placeholder">
      <div className="placeholder-icon" aria-hidden="true">
        {icon}
      </div>
      {title && <h3>{title}</h3>}
      {subtitle && <p>{subtitle}</p>}
      {message && <p className="text-muted">{message}</p>}
    </div>
  );
}

interface BoardResultsProps {
  teams: ScoreTeam[];
  activeComp: string;
  activeCat: string;
  maxScore: number;
}

function BoardResults({
  teams,
  activeComp,
  activeCat,
  maxScore,
}: BoardResultsProps) {
  return (
    <>
      <div className="board-header">
        <h2>{activeComp}</h2>
        <span className="board-category-badge">{activeCat}</span>
      </div>

      <ol className="board-rows" aria-label="Scoreboard rankings">
        {teams.map((team, index) => {
          const rank      = index + 1;
          const hasScore  = team.score != null;
          const { medalClass, medalIcon } = getMedalInfo(rank, hasScore);
          const barPercent = hasScore
            ? Math.round(((team.score ?? 0) / maxScore) * 100)
            : 0;

          return (
            <li
              key={team.id}
              className={`board-row ${medalClass}`}
              style={{ animationDelay: `${index * 0.08}s` }}
            >
              <div className="board-rank" aria-label={`Rank ${rank}`}>
                <span
                  className={`rank-icon ${medalClass}`}
                  aria-hidden="true"
                >
                  {medalIcon}
                </span>
              </div>

              <div className="board-info">
                <div className="board-team-name">
                  {team.teamName}
                  {team.teamNumber && (
                    <span
                      style={{
                        fontSize: 13,
                        color: 'rgba(255,255,255,0.6)',
                        marginLeft: 6,
                      }}
                    >
                      #{team.teamNumber}
                    </span>
                  )}
                </div>
                <div
                  className="bar-track"
                  role="progressbar"
                  aria-valuenow={barPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Score ${team.score ?? 0}`}
                >
                  <div
                    className={`bar-fill ${medalClass}`}
                    style={{ width: `${barPercent}%` }}
                  />
                </div>
              </div>

              <div className={`board-score ${medalClass}`}>
                {hasScore ? team.score : '—'}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}