import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { COMPETITIONS_DATA, sanitizeId } from '../constants/competitions';

export default function Scoreboard() {
  const mainTabs = Object.keys(COMPETITIONS_DATA);
  const tabIcons: Record<string, string> = {
    'Smart Programming': '💻',
    'Robotics': '🤖'
  };

  const [activeTab, setActiveTab] = useState(mainTabs[0] || '');
  const [activeComp, setActiveComp] = useState<string | null>(null);
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [teams, setTeams] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [heroVisible, setHeroVisible] = useState(false);

  useEffect(() => {
    document.body.classList.add('page-scoreboard');
    requestAnimationFrame(() => setHeroVisible(true));
    return () => document.body.classList.remove('page-scoreboard');
  }, []);

  useEffect(() => {
    setActiveComp(null);
    setActiveCat(null);
    setTeams([]);
  }, [activeTab]);

  useEffect(() => {
    setActiveCat(null);
    setTeams([]);
  }, [activeComp]);

  useEffect(() => {
    if (!activeComp || !activeCat) return;

    setLoading(true);
    const compId = sanitizeId(activeComp);
    const catId = sanitizeId(activeCat);
    const q = query(
      collection(db, 'scores', compId, 'categories', catId, 'teams'),
      orderBy('score', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const teamsList: any[] = [];
      snapshot.forEach((doc) => {
        teamsList.push({ id: doc.id, ...doc.data() });
      });
      setTeams(teamsList);
      setLoading(false);
    }, () => {
      setLoading(false);
    });

    return () => unsubscribe();
  }, [activeComp, activeCat]);

  const competitions = activeTab ? COMPETITIONS_DATA[activeTab] || {} : {};
  const categories = activeComp ? (competitions[activeComp] || []) : [];
  const maxScore = Math.max(...teams.map(t => t.score || 0), 1);

  return (
    <div className="scoreboard-page">
      {/* Hero */}
      <div className={`scoreboard-hero ${heroVisible ? 'hero-visible' : ''}`}>
        <div className="hero-content">
          <h1 className="hero-title">🏆 Live Scoreboard</h1>
          <p className="hero-subtitle">Programming & Robotics Competition</p>
          <div className="live-badge">
            <span className="live-dot"></span>
            <span>LIVE</span>
          </div>
        </div>
      </div>

      <div className="scoreboard-container">
        {/* Main Tabs */}
        <div className="scoreboard-tabs">
          {mainTabs.map(tab => (
            <button
              key={tab}
              className={`tab-btn ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tabIcons[tab] || ''} {tab}
            </button>
          ))}
        </div>

        {/* Section Label */}
        <div className="section-label">Select Competition</div>

        {/* Competition Buttons */}
        <div className={`buttons-row ${Object.keys(competitions).length > 0 ? 'visible' : ''}`} style={{ justifyContent: 'center' }}>
          {Object.keys(competitions).map(comp => (
            <button
              key={comp}
              className={`comp-btn ${activeComp === comp ? 'active' : ''}`}
              onClick={() => setActiveComp(comp)}
            >
              {comp}
            </button>
          ))}
        </div>

        {/* Category Buttons */}
        {categories.length > 0 && (
          <div className="buttons-row categories-row visible" style={{ justifyContent: 'center' }}>
            {categories.map(cat => (
              <button
                key={cat}
                className={`cat-btn ${activeCat === cat ? 'active' : ''}`}
                onClick={() => setActiveCat(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* Scoreboard Content */}
        <div className="scoreboard-content visible">
          {!activeComp || !activeCat ? (
            <div className="board-placeholder">
              <div className="placeholder-icon">🏆</div>
              <p>Select a competition and category to view live scores</p>
            </div>
          ) : loading ? (
            <div className="board-loading">
              <div className="spinner-ring"></div>
              <p>Loading scores...</p>
            </div>
          ) : teams.length === 0 ? (
            <div className="board-placeholder">
              <div className="placeholder-icon">📋</div>
              <h3>No scores yet</h3>
              <p>{activeComp} — {activeCat}</p>
              <p className="text-muted">Scores will appear here in real-time once judges submit them.</p>
            </div>
          ) : (
            <>
              <div className="board-header">
                <h2>{activeComp}</h2>
                <span className="board-category-badge">{activeCat}</span>
              </div>
              <div className="board-rows">
                {teams.map((team, index) => {
                  const rank = index + 1;
                  const hasScore = team.score !== null && team.score !== undefined;
                  const medalClass = hasScore
                    ? rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : ''
                    : '';
                  const medalIcon = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;
                  const barPercent = hasScore ? Math.round(((team.score || 0) / maxScore) * 100) : 0;

                  return (
                    <div
                      key={team.id}
                      className={`board-row ${medalClass}`}
                      style={{ animationDelay: `${index * 0.08}s` }}
                    >
                      <div className="board-rank">
                        <span className={`rank-icon ${medalClass}`}>{medalIcon}</span>
                      </div>
                      <div className="board-info">
                        <div className="board-team-name">
                          {team.teamName}
                          {team.teamNumber && (
                            <span style={{ fontSize: '13px', color: 'rgba(255,255,255,0.6)', marginLeft: '6px' }}>
                              #{team.teamNumber}
                            </span>
                          )}
                        </div>
                        <div className="bar-track">
                          <div className={`bar-fill ${medalClass}`} style={{ width: `${barPercent}%` }}></div>
                        </div>
                      </div>
                      <div className={`board-score ${medalClass}`}>
                        {hasScore ? team.score : '—'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Footer */}
      <footer className="scoreboard-footer">
        <p>Scores update in real-time • No refresh needed</p>
        <Link to="/login" className="footer-link">🔐 Judge / Admin Login</Link>
      </footer>
    </div>
  );
}