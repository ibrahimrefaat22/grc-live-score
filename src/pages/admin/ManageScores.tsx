import { useState, useRef, useCallback } from 'react';
import {
  collection, doc, addDoc, getDocs, updateDoc, deleteDoc,
  query, orderBy, serverTimestamp, getDoc
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useScrollLock } from '../../hooks/useScrollLock';
import {
  COMPETITIONS_DATA, getCategoriesForCompetition,
  sanitizeId, getCriteriaForJudge
} from '../../constants/competitions';
import type { TeamData } from '../../types/competition';
import { ConfirmModal } from '../../components/ConfirmModal';
import { EditScoreModal } from '../../components/EditScoreModal';

export default function ManageScores() {
  const { user } = useAuth();
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [filterComp, setFilterComp] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [activeComp, setActiveComp] = useState('');
  const [activeCat, setActiveCat] = useState('');
  const [teams, setTeams] = useState<TeamData[]>([]);
  const [newTeamNum, setNewTeamNum] = useState('');
  const [newTeamName, setNewTeamName] = useState('');

  const fileUploadRef = useRef<HTMLInputElement>(null);
  const excelFixRef = useRef<HTMLInputElement>(null);

  const [unlockModalTeam, setUnlockModalTeam] = useState<{ id: string; name: string } | null>(null);
  const [teamMissionsStatus, setTeamMissionsStatus] = useState<{
    id: string; title: string; exists: boolean; locked: boolean;
  }[]>([]);

  const [editingTeam, setEditingTeam] = useState<TeamData | null>(null);
  const [confirmDeleteTeam, setConfirmDeleteTeam] = useState<TeamData | null>(null);
  const [confirmDeleteCategory, setConfirmDeleteCategory] = useState(false);
  const [confirmDeleteSystem, setConfirmDeleteSystem] = useState(false);

  // Lock scroll when unlock modal is open
  useScrollLock(unlockModalTeam !== null);

  const handleLoadScores = useCallback(async () => {
    if (!filterComp || !filterCat) {
      showToast('Select both competition and category.', 'error');
      return;
    }

    showSpinner();
    try {
      setActiveComp(filterComp);
      setActiveCat(filterCat);

      const cId = sanitizeId(filterComp);
      const catId = sanitizeId(filterCat);
      const q = query(
        collection(db, 'scores', cId, 'categories', catId, 'teams'),
        orderBy('score', 'desc')
      );

      const snapshot = await getDocs(q);
      const teamsList: TeamData[] = snapshot.docs.map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data()
      } as TeamData));

      const withScore = teamsList.filter(t => t.score != null);
      const withoutScore = teamsList.filter(t => t.score == null);
      withScore.sort((a, b) => (b.score || 0) - (a.score || 0));

      setTeams([...withScore, ...withoutScore]);
    } catch {
      showToast('Error loading scores.', 'error');
    } finally {
      hideSpinner();
    }
  }, [filterComp, filterCat]);

  const handleAddTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeComp || !activeCat || !newTeamName) return;

    showSpinner();
    try {
      const cId = sanitizeId(activeComp);
      const catId = sanitizeId(activeCat);

      await addDoc(collection(db, 'scores', cId, 'categories', catId, 'teams'), {
        teamName: newTeamName,
        teamNumber: newTeamNum || '',
        score: null,
        lastUpdated: serverTimestamp(),
        updatedBy: '',
      });

      await addDoc(collection(db, 'auditLog'), {
        judgeName: `${user?.name} (Admin)`,
        judgeId: user?.uid,
        competition: activeComp,
        category: activeCat,
        teamName: newTeamName,
        oldScore: null,
        newScore: null,
        action: 'create',
        timestamp: serverTimestamp(),
      });

      setNewTeamName('');
      setNewTeamNum('');
      await handleLoadScores();
      showToast('Team added!', 'success');
    } catch {
      showToast('Failed to add team.', 'error');
    } finally {
      hideSpinner();
    }
  };

  const handleExcelUpload = () => {
    const file = fileUploadRef.current?.files?.[0];
    if (!file) {
      showToast('Please select an Excel file first.', 'error');
      return;
    }

    showSpinner();
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const XLSX = await import('xlsx');
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });

        let added = 0;
        let skipped = 0;

        for (const row of rows) {
          const teamName = String(row['Team Name'] || row['team_name'] || row['TeamName'] || '').trim();
          const teamNumber = String(row['Team Number'] || row['team_number'] || row['TeamNumber'] || '').trim();
          const rawComp = row['Competition'] || row['competition'] || '';
          const rawCat = row['Category'] || row['category'] || '';

          const competition = normalizeExcelCompetition(rawComp);
          const category = normalizeExcelCategory(rawCat);

          if (!teamName || !competition || !category) {
            skipped++;
            continue;
          }

          const cId = sanitizeId(competition);
          const catId = sanitizeId(category);

          try {
            await addDoc(collection(db, 'scores', cId, 'categories', catId, 'teams'), {
              teamName,
              teamNumber,
              score: null,
              lastUpdated: serverTimestamp(),
              updatedBy: '',
            });
            added++;
          } catch {
            skipped++;
          }
        }

        showToast(`Import complete: ${added} added, ${skipped} skipped.`, 'success');
        if (activeComp && activeCat) await handleLoadScores();
      } catch (err) {
        console.error('Excel upload error:', err);
        showToast('Failed to process Excel file.', 'error');
      } finally {
        hideSpinner();
        if (fileUploadRef.current) fileUploadRef.current.value = '';
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleFixTeamNumbers = () => {
    const file = excelFixRef.current?.files?.[0];
    if (!file) {
      showToast('Please select an Excel file first.', 'error');
      return;
    }

    showSpinner();
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const XLSX = await import('xlsx');
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });

        let updated = 0;
        let notFound = 0;

        for (const row of rows) {
          const teamName = String(row['Team Name'] || row['team_name'] || row['TeamName'] || '').trim();
          const teamNumber = String(row['Team Number'] || row['team_number'] || row['TeamNumber'] || '').trim();
          const rawComp = row['Competition'] || row['competition'] || '';
          const rawCat = row['Category'] || row['category'] || '';

          const competition = normalizeExcelCompetition(rawComp);
          const category = normalizeExcelCategory(rawCat);

          if (!teamName || !competition || !category) continue;

          const cId = sanitizeId(competition);
          const catId = sanitizeId(category);

          const qry = query(collection(db, 'scores', cId, 'categories', catId, 'teams'));
          const snap = await getDocs(qry);
          const match = snap.docs.find(d => d.data().teamName === teamName);

          if (match) {
            await updateDoc(match.ref, { teamNumber });
            updated++;
          } else {
            notFound++;
          }
        }

        showToast(`Fix complete: ${updated} updated, ${notFound} not found.`, 'success');
        if (activeComp && activeCat) await handleLoadScores();
      } catch (err) {
        console.error('Fix numbers error:', err);
        showToast('Failed to fix team numbers.', 'error');
      } finally {
        hideSpinner();
        if (excelFixRef.current) excelFixRef.current.value = '';
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const normalizeExcelCategory = (name: unknown) =>
    name ? String(name).split('(')[0].trim() : null;

  const normalizeExcelCompetition = (name: unknown): string | null => {
    if (!name) return null;
    const n = String(name).toUpperCase();
    if (n.includes('WEB')) return 'Web';
    if (n.includes('LINE RACER')) return 'Line Racers';
    if (n.includes('F1')) return 'F1 Racing';
    if (n.includes('SCRATCH')) return 'Scratch';
    if (n.includes('GO DIVE')) return 'GO DIVE (ROV)';
    if (n.includes('MOBILE')) return 'Mobile App';
    if (n.includes('PYTHON')) return 'Python';
    if (n.includes('CYBER')) return 'Cyber Shield';
    if (n.includes('EXPO')) return 'GRC EXPO';
    if (n.includes('BILLIARD')) return 'Billiards Game';
    if (n.includes('RAMP')) return 'Ramp Rush';
    if (n.includes('TUG')) return 'Tug of War';
    if (n.includes('SUMO')) return 'Sumo Arena';
    return String(name).trim();
  };

  const handleSaveScore = async (teamId: string, newScore: number) => {
    const team = teams.find(t => t.id === teamId);
    if (!team) return;

    showSpinner();
    try {
      const cId = sanitizeId(activeComp);
      const catId = sanitizeId(activeCat);
      await updateDoc(doc(db, 'scores', cId, 'categories', catId, 'teams', teamId), {
        score: newScore,
        lastUpdated: serverTimestamp(),
        updatedBy: `${user?.name} (Admin)`,
      });
      await addDoc(collection(db, 'auditLog'), {
        judgeName: `${user?.name} (Admin)`,
        judgeId: user?.uid,
        competition: activeComp,
        category: activeCat,
        teamName: team.teamName,
        oldScore: team.score,
        newScore,
        action: 'edit',
        timestamp: serverTimestamp(),
      });
      await handleLoadScores();
      showToast('Score updated!', 'success');
    } catch {
      showToast('Failed to update.', 'error');
    } finally {
      hideSpinner();
    }
  };

  const handleDeleteTeam = async (team: TeamData) => {
    showSpinner();
    try {
      const cId = sanitizeId(activeComp);
      const catId = sanitizeId(activeCat);
      const mSnap = await getDocs(
        collection(db, 'scores', cId, 'categories', catId, 'teams', team.id, 'missions')
      );
      await Promise.all(mSnap.docs.map(d => deleteDoc(d.ref)));
      await deleteDoc(doc(db, 'scores', cId, 'categories', catId, 'teams', team.id));
      await handleLoadScores();
      showToast('Team deleted.', 'success');
    } catch {
      showToast('Failed to delete.', 'error');
    } finally {
      hideSpinner();
      setConfirmDeleteTeam(null);
    }
  };

  const handleDeleteCategoryTeams = async () => {
    showSpinner();
    try {
      const cId = sanitizeId(activeComp);
      const catId = sanitizeId(activeCat);
      const snapshot = await getDocs(
        collection(db, 'scores', cId, 'categories', catId, 'teams')
      );
      const deletes: Promise<void>[] = [];
      for (const docSnap of snapshot.docs) {
        const mSnap = await getDocs(
          collection(db, 'scores', cId, 'categories', catId, 'teams', docSnap.id, 'missions')
        );
        mSnap.forEach(mDoc => deletes.push(deleteDoc(mDoc.ref)));
        deletes.push(deleteDoc(docSnap.ref));
      }
      await Promise.all(deletes);
      await handleLoadScores();
      showToast('All teams deleted.', 'success');
    } catch {
      showToast('Failed to delete teams.', 'error');
    } finally {
      hideSpinner();
      setConfirmDeleteCategory(false);
    }
  };

  const handleDeleteSystemTeams = async () => {
    showSpinner();
    try {
      const deletes: Promise<void>[] = [];
      for (const compGroup in COMPETITIONS_DATA) {
        for (const compName in COMPETITIONS_DATA[compGroup]) {
          const compId = sanitizeId(compName);
          const cats = getCategoriesForCompetition(compName);
          for (const catName of cats) {
            const catId = sanitizeId(catName);
            const teamsSnap = await getDocs(
              collection(db, 'scores', compId, 'categories', catId, 'teams')
            );
            for (const teamDoc of teamsSnap.docs) {
              const missionsSnap = await getDocs(
                collection(db, 'scores', compId, 'categories', catId, 'teams', teamDoc.id, 'missions')
              );
              missionsSnap.forEach(mDoc => deletes.push(deleteDoc(mDoc.ref)));
              deletes.push(deleteDoc(teamDoc.ref));
            }
          }
        }
      }
      await Promise.all(deletes);
      showToast('System wipe complete.', 'success');
      if (activeComp && activeCat) await handleLoadScores();
    } catch {
      showToast('Failed to delete.', 'error');
    } finally {
      hideSpinner();
      setConfirmDeleteSystem(false);
    }
  };

  const openUnlockModal = async (team: TeamData) => {
    setUnlockModalTeam({ id: team.id, name: team.teamName });
    showSpinner();
    try {
      const cId = sanitizeId(activeComp);
      const catId = sanitizeId(activeCat);
      const criteria = getCriteriaForJudge(activeComp, activeCat);
      const missionStatuses: typeof teamMissionsStatus = [];

      if (!criteria) {
        setTeamMissionsStatus([]);
        return;
      }

      if ('missions' in criteria && criteria.missions) {
        for (let i = 1; i <= criteria.missions; i++) {
          const docSnap = await getDoc(
            doc(db, 'scores', cId, 'categories', catId, 'teams', team.id, 'missions', `mission_${i}`)
          );
          missionStatuses.push({
            id: `mission_${i}`,
            title: `Mission ${i}`,
            exists: docSnap.exists(),
            locked: docSnap.exists() && docSnap.data()?.locked === true,
          });
        }
      } else if (criteria.type === 'tabs') {
        for (const tab of criteria.tabs) {
          const docSnap = await getDoc(
            doc(db, 'scores', cId, 'categories', catId, 'teams', team.id, 'missions', tab.tabId)
          );
          missionStatuses.push({
            id: tab.tabId,
            title: tab.title,
            exists: docSnap.exists(),
            locked: docSnap.exists() && docSnap.data()?.locked === true,
          });
        }
      }

      setTeamMissionsStatus(missionStatuses);
    } catch {
      showToast('Failed to load mission status.', 'error');
    } finally {
      hideSpinner();
    }
  };

  const toggleMissionLock = async (missionId: string, lockState: boolean) => {
    if (!unlockModalTeam) return;
    showSpinner();
    try {
      const cId = sanitizeId(activeComp);
      const catId = sanitizeId(activeCat);
      await updateDoc(
        doc(db, 'scores', cId, 'categories', catId, 'teams', unlockModalTeam.id, 'missions', missionId),
        { locked: lockState }
      );
      await openUnlockModal({ id: unlockModalTeam.id, teamName: unlockModalTeam.name } as TeamData);
      showToast(`Mission ${lockState ? 'locked' : 'unlocked'}.`, 'success');
    } catch {
      showToast('Failed to update lock status.', 'error');
    } finally {
      hideSpinner();
    }
  };

  const renderCompetitionOptions = useCallback(() => {
    return Object.entries(COMPETITIONS_DATA).map(([groupName, competitions]) => (
      <optgroup key={groupName} label={groupName}>
        {Object.keys(competitions).map(compKey => (
          <option key={compKey} value={compKey}>{compKey}</option>
        ))}
      </optgroup>
    ));
  }, []);

  return (
    <section className="admin-section section-active">
      <h1 className="page-title">📊 Manage Teams & Scores</h1>

      {/* Confirm Modals */}
      {confirmDeleteTeam && (
        <ConfirmModal
          title={`Delete team "${confirmDeleteTeam.teamName}"?`}
          message="This will permanently delete the team and all their mission scores."
          confirmText="Yes, Delete"
          danger
          onConfirm={() => handleDeleteTeam(confirmDeleteTeam)}
          onCancel={() => setConfirmDeleteTeam(null)}
        />
      )}
      {confirmDeleteCategory && (
        <ConfirmModal
          title={`Delete ALL teams in ${activeComp} (${activeCat})?`}
          message="This will permanently delete all teams and their scores in this category."
          confirmText="Yes, Delete All"
          danger
          onConfirm={handleDeleteCategoryTeams}
          onCancel={() => setConfirmDeleteCategory(false)}
        />
      )}
      {confirmDeleteSystem && (
        <ConfirmModal
          title="🚨 Global System Wipe"
          message="Are you absolutely sure you want to delete EVERY SINGLE TEAM in the entire system? This cannot be undone."
          confirmText="Yes, Wipe Everything"
          danger
          onConfirm={handleDeleteSystemTeams}
          onCancel={() => setConfirmDeleteSystem(false)}
        />
      )}

      {/* Edit Score Modal */}
      {editingTeam && (
        <EditScoreModal
          team={editingTeam}
          onSave={handleSaveScore}
          onClose={() => setEditingTeam(null)}
        />
      )}

      {/* Bulk Import */}
      <div className="card card-highlight">
        <div className="card-header-flex">
          <h2 className="card-title text-accent" style={{ marginBottom: 0 }}>🚀 Bulk Import Teams</h2>
        </div>
        <div className="bulk-import-section">
          <div className="bulk-row">
            <span className="bulk-label">📥 Import Teams from Excel:</span>
            <input type="file" ref={fileUploadRef} accept=".xlsx,.xls,.csv" className="bulk-input" />
            <button className="btn btn-sm btn-primary" onClick={handleExcelUpload}>
              Upload ALL Teams
            </button>
          </div>
          <p className="text-muted" style={{ margin: '8px 0' }}>
            Excel columns: Team Name, Team Number, Competition, Category
          </p>
          <div className="bulk-row bulk-fix-row">
            <span className="bulk-fix-label">🔧 Fix Team Numbers Only:</span>
            <input type="file" ref={excelFixRef} accept=".xlsx,.xls,.csv" className="bulk-input" />
            <button className="btn btn-sm btn-outline-warning" onClick={handleFixTeamNumbers}>
              🔧 Fix Numbers Only
            </button>
          </div>
        </div>
      </div>

      {/* Filter */}
      <div className="card">
        <h2 className="card-title">🔍 Select Competition & Category</h2>
        <div className="filter-section">
          <div className="filter-selects">
            <div className="form-group">
              <label>Competition</label>
              <select
                value={filterComp}
                onChange={e => { setFilterComp(e.target.value); setFilterCat(''); }}
              >
                <option value="">— Select Competition —</option>
                {renderCompetitionOptions()}
              </select>
            </div>
            <div className="form-group">
              <label>Category</label>
              <select
                value={filterCat}
                onChange={e => setFilterCat(e.target.value)}
                disabled={!filterComp}
              >
                <option value="">— Select Category —</option>
                {filterComp && getCategoriesForCompetition(filterComp).map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          </div>
          <button className="btn btn-primary filter-load-btn" onClick={handleLoadScores}>
            🔍 Load Scores
          </button>
        </div>
      </div>

      {activeComp && activeCat && (
        <>
          <div className="current-selection">{activeComp} — {activeCat}</div>

          <div className="card">
            <h2 className="card-title">➕ Add Single Team</h2>
            <form onSubmit={handleAddTeam}>
              <div className="add-team-row">
                <div className="form-group">
                  <label htmlFor="admin-team-number">Team Number</label>
                  <input
                    type="text"
                    id="admin-team-number"
                    placeholder="e.g. 001"
                    value={newTeamNum}
                    onChange={e => setNewTeamNum(e.target.value)}
                  />
                </div>
                <div className="form-group add-team-name">
                  <label htmlFor="admin-team-name">Team Name</label>
                  <input
                    type="text"
                    id="admin-team-name"
                    placeholder="Enter team name"
                    required
                    value={newTeamName}
                    onChange={e => setNewTeamName(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary add-team-btn">➕ Add Team</button>
              </div>
            </form>
          </div>

          <div className="card">
            <div className="card-header-flex" style={{ marginBottom: '16px' }}>
              <h2 className="card-title" style={{ marginBottom: 0 }}>👥 Teams & Scores</h2>
              <div className="card-actions-group">
                <button
                  className="btn btn-sm btn-outline-danger"
                  onClick={() => setConfirmDeleteCategory(true)}
                >
                  🗑️ Delete Category
                </button>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => setConfirmDeleteSystem(true)}
                >
                  🚨 Wipe All
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '50px' }}>#</th>
                    <th>Team Name</th>
                    <th style={{ width: '70px' }}>Team #</th>
                    <th style={{ width: '90px' }}>Score</th>
                    <th className="hide-mobile" style={{ width: '130px' }}>Updated By</th>
                    <th style={{ width: '110px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {teams.length === 0 ? (
                    <tr><td colSpan={6} className="cell-empty">No teams found.</td></tr>
                  ) : (
                    teams.map((team, index) => {
                      const hasScore = team.score != null;
                      const rank = index + 1;
                      const medal = hasScore
                        ? rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : ''
                        : '';
                      return (
                        <tr key={team.id}>
                          <td><span className={`rank-circle ${medal}`}>{rank}</span></td>
                          <td><div style={{ fontWeight: 700 }}>{team.teamName}</div></td>
                          <td><span className="text-muted">{team.teamNumber || '—'}</span></td>
                          <td>
                            <span className={`score-display ${medal}`}>
                              {hasScore ? team.score : <span className="text-muted">—</span>}
                            </span>
                          </td>
                          <td className="cell-email hide-mobile">{team.updatedBy || '—'}</td>
                          <td className="cell-actions">
                            <button
                              className="btn btn-xs btn-outline-primary"
                              title="Edit Score"
                              onClick={() => setEditingTeam(team)}
                            >✏️</button>
                            <button
                              className="btn btn-xs btn-outline-warning"
                              title="Unlock"
                              onClick={() => openUnlockModal(team)}
                            >🔓</button>
                            <button
                              className="btn btn-xs btn-outline-danger"
                              title="Delete"
                              onClick={() => setConfirmDeleteTeam(team)}
                            >🗑️</button>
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
      )}

      {/* Unlock Modal */}
      {unlockModalTeam && (
        <div className="modal-overlay modal-open" onClick={(e) => {
          if (e.target === e.currentTarget) setUnlockModalTeam(null);
        }}>
          <div className="modal-card modal-large" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>🔓 Manage Missions — {unlockModalTeam.name}</h3>
              <button className="modal-close-btn" onClick={() => setUnlockModalTeam(null)}>×</button>
            </div>
            <div className="modal-body">
              {teamMissionsStatus.length === 0 ? (
                <p className="text-muted">Unlocking is not applicable for this competition type.</p>
              ) : (
                teamMissionsStatus.map(m => (
                  <div key={m.id} className="mission-lock-row">
                    <span style={{ fontWeight: 700 }}>{m.title}</span>
                    <div className="cell-actions" style={{ alignItems: 'center' }}>
                      <span className="text-muted">
                        {m.exists ? (m.locked ? '🔒 Locked' : '🔓 Unlocked') : '⭕ Not submitted'}
                      </span>
                      {m.exists && m.locked && (
                        <button
                          className="btn btn-xs btn-outline-success"
                          onClick={() => toggleMissionLock(m.id, false)}
                        >🔓 Unlock</button>
                      )}
                      {m.exists && !m.locked && (
                        <button
                          className="btn btn-xs btn-outline-warning"
                          onClick={() => toggleMissionLock(m.id, true)}
                        >🔒 Lock</button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setUnlockModalTeam(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}