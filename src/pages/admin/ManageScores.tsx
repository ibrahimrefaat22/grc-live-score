import {
  useState,
  useRef,
  useCallback,
  useMemo,
  memo,
} from 'react';
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  serverTimestamp,
  getDoc,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useScrollLock } from '../../hooks/useScrollLock';
import { handleFirestoreError } from '../../lib/errorHandler';
import {
  COMPETITIONS_DATA,
  getCategoriesForCompetition,
  sanitizeId,
  getCriteriaForJudge,
} from '../../constants/competitions';
import type { TeamData } from '../../types/competition';
import { ConfirmModal } from '../../components/ConfirmModal';
import { EditScoreModal } from '../../components/EditScoreModal';

// ═══════════════════════════════════════
// Types
// ═══════════════════════════════════════
interface MissionStatus {
  id: string;
  title: string;
  exists: boolean;
  locked: boolean;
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

function sortTeams(teams: TeamData[]): TeamData[] {
  const withScore = teams
    .filter((t) => t.score != null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const withoutScore = teams.filter((t) => t.score == null);
  return [...withScore, ...withoutScore];
}

function CompetitionOptions() {
  return (
    <>
      {Object.entries(COMPETITIONS_DATA).map(
        ([groupName, competitions]) => (
          <optgroup key={groupName} label={groupName}>
            {Object.keys(competitions).map((compKey) => (
              <option key={compKey} value={compKey}>
                {compKey}
              </option>
            ))}
          </optgroup>
        )
      )}
    </>
  );
}

// ═══════════════════════════════════════
// Excel normalization helpers — pure
// ═══════════════════════════════════════
function normalizeExcelCategory(name: unknown): string | null {
  if (!name) return null;
  return String(name).split('(')[0].trim() || null;
}

function normalizeExcelCompetition(name: unknown): string | null {
  if (!name) return null;
  const n = String(name).toUpperCase();
  if (n.includes('WEB'))        return 'Web';
  if (n.includes('LINE RACER')) return 'Line Racers';
  if (n.includes('F1'))         return 'F1 Racing';
  if (n.includes('SCRATCH'))    return 'Scratch';
  if (n.includes('GO DIVE'))    return 'GO DIVE (ROV)';
  if (n.includes('MOBILE'))     return 'Mobile App';
  if (n.includes('PYTHON'))     return 'Python';
  if (n.includes('CYBER'))      return 'Cyber Shield';
  if (n.includes('EXPO'))       return 'GRC EXPO';
  if (n.includes('BILLIARD'))   return 'Billiards Game';
  if (n.includes('RAMP'))       return 'Ramp Rush';
  if (n.includes('TUG'))        return 'Tug of War';
  if (n.includes('SUMO'))       return 'Sumo Arena';
  return String(name).trim();
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function ManageScores() {
  const { user }   = useAuth();
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [filterComp, setFilterComp] = useState('');
  const [filterCat, setFilterCat]   = useState('');
  const [activeComp, setActiveComp] = useState('');
  const [activeCat, setActiveCat]   = useState('');
  const [teams, setTeams]           = useState<TeamData[]>([]);
  const [newTeamNum, setNewTeamNum] = useState('');
  const [newTeamName, setNewTeamName] = useState('');

  const fileUploadRef = useRef<HTMLInputElement>(null);
  const excelFixRef   = useRef<HTMLInputElement>(null);

  const [unlockModalTeam, setUnlockModalTeam]       = useState<{ id: string; name: string } | null>(null);
  const [missionStatuses, setMissionStatuses]       = useState<MissionStatus[]>([]);
  const [editingTeam, setEditingTeam]               = useState<TeamData | null>(null);
  const [confirmDeleteTeam, setConfirmDeleteTeam]   = useState<TeamData | null>(null);
  const [confirmDeleteCat, setConfirmDeleteCat]     = useState(false);
  const [confirmDeleteSystem, setConfirmDeleteSystem] = useState(false);

  useScrollLock(unlockModalTeam !== null);

  // ═══════════════════════════════════════
  // Derived data
  // ═══════════════════════════════════════
  const filterCategories = useMemo(
    () => getCategoriesForCompetition(filterComp),
    [filterComp]
  );

  // ═══════════════════════════════════════
  // Load scores
  // ═══════════════════════════════════════
  const handleLoadScores = useCallback(async () => {
    if (!filterComp || !filterCat) {
      showToast('Select both competition and category.', 'error');
      return;
    }

    showSpinner();
    try {
      const cId  = sanitizeId(filterComp);
      const catId = sanitizeId(filterCat);

      const snapshot = await getDocs(
        query(
          collection(
            db,
            'scores',
            cId,
            'categories',
            catId,
            'teams'
          ),
          orderBy('score', 'desc')
        )
      );

      const list: TeamData[] = snapshot.docs.map(
        (docSnap) =>
          ({ id: docSnap.id, ...docSnap.data() } as TeamData)
      );

      setActiveComp(filterComp);
      setActiveCat(filterCat);
      setTeams(sortTeams(list));
    } catch (err) {
      handleFirestoreError(err, 'ManageScores:load', showToast);
    } finally {
      hideSpinner();
    }
  }, [filterComp, filterCat, showToast, showSpinner, hideSpinner]);

  // ═══════════════════════════════════════
  // Add team
  // ═══════════════════════════════════════
  const handleAddTeam = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!activeComp || !activeCat || !newTeamName.trim()) return;

      showSpinner();
      try {
        const cId  = sanitizeId(activeComp);
        const catId = sanitizeId(activeCat);

        await addDoc(
          collection(
            db,
            'scores',
            cId,
            'categories',
            catId,
            'teams'
          ),
          {
            teamName: newTeamName.trim(),
            teamNumber: newTeamNum.trim() || '',
            score: null,
            lastUpdated: serverTimestamp(),
            updatedBy: '',
          }
        );

        await addDoc(collection(db, 'auditLog'), {
          judgeName: `${user?.name} (Admin)`,
          judgeId: user?.uid,
          competition: activeComp,
          category: activeCat,
          teamName: newTeamName.trim(),
          action: 'create',
          timestamp: serverTimestamp(),
        });

        setNewTeamName('');
        setNewTeamNum('');
        await handleLoadScores();
        showToast('Team added!', 'success');
      } catch (err) {
        handleFirestoreError(err, 'ManageScores:addTeam', showToast);
      } finally {
        hideSpinner();
      }
    },
    [
      activeComp,
      activeCat,
      newTeamName,
      newTeamNum,
      user,
      handleLoadScores,
      showToast,
      showSpinner,
      hideSpinner,
    ]
  );

  // ═══════════════════════════════════════
  // Excel processing — shared reader logic
  // ═══════════════════════════════════════
  const processExcelFile = useCallback(
    async (
      file: File,
      processor: (
        rows: Record<string, unknown>[]
      ) => Promise<void>
    ) => {
      showSpinner();
      const reader = new FileReader();

      reader.onload = async (e) => {
        try {
          const XLSX = await import('xlsx');
          const data = new Uint8Array(
            e.target?.result as ArrayBuffer
          );
          const workbook = XLSX.read(data, { type: 'array' });
          const sheet =
            workbook.Sheets[workbook.SheetNames[0]];
          const rows: Record<string, unknown>[] =
            XLSX.utils.sheet_to_json(sheet, { defval: '' });

          await processor(rows);
        } catch (err) {
          handleFirestoreError(
            err,
            'ManageScores:excel',
            showToast
          );
        } finally {
          hideSpinner();
        }
      };

      reader.readAsArrayBuffer(file);
    },
    [showToast, showSpinner, hideSpinner]
  );

  // ═══════════════════════════════════════
  // Excel upload
  // ═══════════════════════════════════════
  const handleExcelUpload = useCallback(async () => {
    const file = fileUploadRef.current?.files?.[0];
    if (!file) {
      showToast('Please select an Excel file first.', 'error');
      return;
    }

    await processExcelFile(file, async (rows) => {
      let added   = 0;
      let skipped = 0;

      for (const row of rows) {
        const teamName = String(
          row['Team Name'] || row['team_name'] || row['TeamName'] || ''
        ).trim();
        const teamNumber = String(
          row['Team Number'] ||
            row['team_number'] ||
            row['TeamNumber'] ||
            ''
        ).trim();
        const comp = normalizeExcelCompetition(
          row['Competition'] || row['competition']
        );
        const cat  = normalizeExcelCategory(
          row['Category'] || row['category']
        );

        if (!teamName || !comp || !cat) {
          skipped++;
          continue;
        }

        try {
          await addDoc(
            collection(
              db,
              'scores',
              sanitizeId(comp),
              'categories',
              sanitizeId(cat),
              'teams'
            ),
            {
              teamName,
              teamNumber,
              score: null,
              lastUpdated: serverTimestamp(),
              updatedBy: '',
            }
          );
          added++;
        } catch {
          skipped++;
        }
      }

      showToast(
        `Import complete: ${added} added, ${skipped} skipped.`,
        'success'
      );

      if (activeComp && activeCat) await handleLoadScores();
      if (fileUploadRef.current) fileUploadRef.current.value = '';
    });
  }, [
    activeComp,
    activeCat,
    processExcelFile,
    handleLoadScores,
    showToast,
  ]);

  // ═══════════════════════════════════════
  // Fix team numbers
  // ═══════════════════════════════════════
  const handleFixTeamNumbers = useCallback(async () => {
    const file = excelFixRef.current?.files?.[0];
    if (!file) {
      showToast('Please select an Excel file first.', 'error');
      return;
    }

    await processExcelFile(file, async (rows) => {
      let updated  = 0;
      let notFound = 0;

      for (const row of rows) {
        const teamName = String(
          row['Team Name'] || row['team_name'] || row['TeamName'] || ''
        ).trim();
        const teamNumber = String(
          row['Team Number'] ||
            row['team_number'] ||
            row['TeamNumber'] ||
            ''
        ).trim();
        const comp = normalizeExcelCompetition(
          row['Competition'] || row['competition']
        );
        const cat  = normalizeExcelCategory(
          row['Category'] || row['category']
        );

        if (!teamName || !comp || !cat) continue;

        const snapshot = await getDocs(
          query(
            collection(
              db,
              'scores',
              sanitizeId(comp),
              'categories',
              sanitizeId(cat),
              'teams'
            )
          )
        );

        const match = snapshot.docs.find(
          (d) => d.data().teamName === teamName
        );

        if (match) {
          await updateDoc(match.ref, { teamNumber });
          updated++;
        } else {
          notFound++;
        }
      }

      showToast(
        `Fix complete: ${updated} updated, ${notFound} not found.`,
        'success'
      );

      if (activeComp && activeCat) await handleLoadScores();
      if (excelFixRef.current) excelFixRef.current.value = '';
    });
  }, [
    activeComp,
    activeCat,
    processExcelFile,
    handleLoadScores,
    showToast,
  ]);

  // ═══════════════════════════════════════
  // Save score (from EditScoreModal)
  // ═══════════════════════════════════════
  const handleSaveScore = useCallback(
    async (teamId: string, newScore: number) => {
      const team = teams.find((t) => t.id === teamId);
      if (!team) return;

      showSpinner();
      try {
        const cId  = sanitizeId(activeComp);
        const catId = sanitizeId(activeCat);

        await updateDoc(
          doc(db, 'scores', cId, 'categories', catId, 'teams', teamId),
          {
            score: newScore,
            lastUpdated: serverTimestamp(),
            updatedBy: `${user?.name} (Admin)`,
          }
        );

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
      } catch (err) {
        handleFirestoreError(err, 'ManageScores:saveScore', showToast);
      } finally {
        hideSpinner();
      }
    },
    [
      teams,
      activeComp,
      activeCat,
      user,
      handleLoadScores,
      showToast,
      showSpinner,
      hideSpinner,
    ]
  );

  // ═══════════════════════════════════════
  // Delete team
  // ═══════════════════════════════════════
  const handleDeleteTeam = useCallback(
    async (team: TeamData) => {
      showSpinner();
      try {
        const cId  = sanitizeId(activeComp);
        const catId = sanitizeId(activeCat);
        const teamPath = doc(
          db,
          'scores',
          cId,
          'categories',
          catId,
          'teams',
          team.id
        );

        const mSnap = await getDocs(
          collection(
            db,
            'scores',
            cId,
            'categories',
            catId,
            'teams',
            team.id,
            'missions'
          )
        );

        await Promise.all([
          ...mSnap.docs.map((d) => deleteDoc(d.ref)),
          deleteDoc(teamPath),
        ]);

        await handleLoadScores();
        showToast('Team deleted.', 'success');
      } catch (err) {
        handleFirestoreError(
          err,
          'ManageScores:deleteTeam',
          showToast
        );
      } finally {
        hideSpinner();
        setConfirmDeleteTeam(null);
      }
    },
    [
      activeComp,
      activeCat,
      handleLoadScores,
      showToast,
      showSpinner,
      hideSpinner,
    ]
  );

  // ═══════════════════════════════════════
  // Delete category
  // ═══════════════════════════════════════
  const handleDeleteCategory = useCallback(async () => {
    showSpinner();
    try {
      const cId  = sanitizeId(activeComp);
      const catId = sanitizeId(activeCat);

      const snapshot = await getDocs(
        collection(db, 'scores', cId, 'categories', catId, 'teams')
      );

      await Promise.all(
        snapshot.docs.flatMap((docSnap) => [
          getDocs(
            collection(
              db,
              'scores',
              cId,
              'categories',
              catId,
              'teams',
              docSnap.id,
              'missions'
            )
          ).then((mSnap) =>
            Promise.all(mSnap.docs.map((m) => deleteDoc(m.ref)))
          ),
          deleteDoc(docSnap.ref),
        ])
      );

      await handleLoadScores();
      showToast('All teams deleted.', 'success');
    } catch (err) {
      handleFirestoreError(
        err,
        'ManageScores:deleteCat',
        showToast
      );
    } finally {
      hideSpinner();
      setConfirmDeleteCat(false);
    }
  }, [
    activeComp,
    activeCat,
    handleLoadScores,
    showToast,
    showSpinner,
    hideSpinner,
  ]);

  // ═══════════════════════════════════════
  // System wipe
  // ═══════════════════════════════════════
  const handleDeleteSystem = useCallback(async () => {
    showSpinner();
    try {
      const allDeletions: Promise<void>[] = [];

      for (const competitions of Object.values(COMPETITIONS_DATA)) {
        for (const compName of Object.keys(competitions)) {
          const compId = sanitizeId(compName);
          const cats   = getCategoriesForCompetition(compName);

          for (const catName of cats) {
            const catId = sanitizeId(catName);
            const teamsSnap = await getDocs(
              collection(
                db,
                'scores',
                compId,
                'categories',
                catId,
                'teams'
              )
            );

            for (const teamDoc of teamsSnap.docs) {
              const missionsSnap = await getDocs(
                collection(
                  db,
                  'scores',
                  compId,
                  'categories',
                  catId,
                  'teams',
                  teamDoc.id,
                  'missions'
                )
              );
              missionsSnap.forEach((m) =>
                allDeletions.push(deleteDoc(m.ref))
              );
              allDeletions.push(deleteDoc(teamDoc.ref));
            }
          }
        }
      }

      await Promise.all(allDeletions);
      showToast('System wipe complete.', 'success');

      if (activeComp && activeCat) await handleLoadScores();
    } catch (err) {
      handleFirestoreError(
        err,
        'ManageScores:systemWipe',
        showToast
      );
    } finally {
      hideSpinner();
      setConfirmDeleteSystem(false);
    }
  }, [
    activeComp,
    activeCat,
    handleLoadScores,
    showToast,
    showSpinner,
    hideSpinner,
  ]);

  // ═══════════════════════════════════════
  // Unlock modal
  // ═══════════════════════════════════════
  const openUnlockModal = useCallback(
    async (team: TeamData) => {
      setUnlockModalTeam({ id: team.id, name: team.teamName });
      showSpinner();

      try {
        const cId   = sanitizeId(activeComp);
        const catId  = sanitizeId(activeCat);
        const criteria = getCriteriaForJudge(activeComp, activeCat);

        if (!criteria) {
          setMissionStatuses([]);
          return;
        }

        const statuses: MissionStatus[] = [];

        if (criteria.kind === 'standard') {
          for (let i = 1; i <= criteria.missions; i++) {
            const snap = await getDoc(
              doc(
                db,
                'scores',
                cId,
                'categories',
                catId,
                'teams',
                team.id,
                'missions',
                `mission_${i}`
              )
            );
            statuses.push({
              id: `mission_${i}`,
              title: `Mission ${i}`,
              exists: snap.exists(),
              locked:
                snap.exists() &&
                snap.data()?.locked === true,
            });
          }
        } else if (criteria.kind === 'tabs') {
          for (const tab of criteria.tabs) {
            const snap = await getDoc(
              doc(
                db,
                'scores',
                cId,
                'categories',
                catId,
                'teams',
                team.id,
                'missions',
                tab.tabId
              )
            );
            statuses.push({
              id: tab.tabId,
              title: tab.title,
              exists: snap.exists(),
              locked:
                snap.exists() &&
                snap.data()?.locked === true,
            });
          }
        }

        setMissionStatuses(statuses);
      } catch (err) {
        handleFirestoreError(
          err,
          'ManageScores:unlockModal',
          showToast
        );
      } finally {
        hideSpinner();
      }
    },
    [activeComp, activeCat, showToast, showSpinner, hideSpinner]
  );

  const toggleMissionLock = useCallback(
    async (missionId: string, locked: boolean) => {
      if (!unlockModalTeam) return;

      showSpinner();
      try {
        await updateDoc(
          doc(
            db,
            'scores',
            sanitizeId(activeComp),
            'categories',
            sanitizeId(activeCat),
            'teams',
            unlockModalTeam.id,
            'missions',
            missionId
          ),
          { locked }
        );

        // Refresh statuses
        await openUnlockModal({
          id: unlockModalTeam.id,
          teamName: unlockModalTeam.name,
        } as TeamData);

        showToast(
          `Mission ${locked ? 'locked' : 'unlocked'}.`,
          'success'
        );
      } catch (err) {
        handleFirestoreError(
          err,
          'ManageScores:toggleLock',
          showToast
        );
      } finally {
        hideSpinner();
      }
    },
    [
      unlockModalTeam,
      activeComp,
      activeCat,
      openUnlockModal,
      showToast,
      showSpinner,
      hideSpinner,
    ]
  );

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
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
      {confirmDeleteCat && (
        <ConfirmModal
          title={`Delete ALL teams in ${activeComp} (${activeCat})?`}
          message="This will permanently delete all teams and scores in this category."
          confirmText="Yes, Delete All"
          danger
          onConfirm={handleDeleteCategory}
          onCancel={() => setConfirmDeleteCat(false)}
        />
      )}
      {confirmDeleteSystem && (
        <ConfirmModal
          title="🚨 Global System Wipe"
          message="Are you absolutely sure? This deletes EVERY team in the entire system and cannot be undone."
          confirmText="Yes, Wipe Everything"
          danger
          onConfirm={handleDeleteSystem}
          onCancel={() => setConfirmDeleteSystem(false)}
        />
      )}

      {editingTeam && (
        <EditScoreModal
          team={editingTeam}
          onSave={handleSaveScore}
          onClose={() => setEditingTeam(null)}
        />
      )}

      {/* Bulk Import */}
      <div className="card card-highlight">
        <h2 className="card-title text-accent">
          🚀 Bulk Import Teams
        </h2>
        <div className="bulk-import-section">
          <div className="bulk-row">
            <span className="bulk-label">
              📥 Import Teams from Excel:
            </span>
            <input
              type="file"
              ref={fileUploadRef}
              accept=".xlsx,.xls,.csv"
              className="bulk-input"
              aria-label="Select Excel file to import teams"
            />
            <button
              className="btn btn-sm btn-primary"
              onClick={handleExcelUpload}
            >
              Upload ALL Teams
            </button>
          </div>
          <p className="text-muted" style={{ margin: '8px 0' }}>
            Columns: Team Name, Team Number, Competition, Category
          </p>
          <div className="bulk-row bulk-fix-row">
            <span className="bulk-fix-label">
              🔧 Fix Team Numbers Only:
            </span>
            <input
              type="file"
              ref={excelFixRef}
              accept=".xlsx,.xls,.csv"
              className="bulk-input"
              aria-label="Select Excel file to fix team numbers"
            />
            <button
              className="btn btn-sm btn-outline-warning"
              onClick={handleFixTeamNumbers}
            >
              🔧 Fix Numbers Only
            </button>
          </div>
        </div>
      </div>

      {/* Filter */}
      <div className="card">
        <h2 className="card-title">
          🔍 Select Competition & Category
        </h2>
        <div className="filter-section">
          <div className="filter-selects">
            <div className="form-group">
              <label htmlFor="ms-competition">Competition</label>
              <select
                id="ms-competition"
                value={filterComp}
                onChange={(e) => {
                  setFilterComp(e.target.value);
                  setFilterCat('');
                }}
              >
                <option value="">— Select Competition —</option>
                <CompetitionOptions />
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="ms-category">Category</label>
              <select
                id="ms-category"
                value={filterCat}
                onChange={(e) => setFilterCat(e.target.value)}
                disabled={!filterComp}
              >
                <option value="">— Select Category —</option>
                {filterCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            className="btn btn-primary filter-load-btn"
            onClick={handleLoadScores}
          >
            🔍 Load Scores
          </button>
        </div>
      </div>

      {/* Active Section */}
      {activeComp && activeCat && (
        <>
          <div className="current-selection">
            {activeComp} — {activeCat}
          </div>

          {/* Add Team */}
          <div className="card">
            <h2 className="card-title">➕ Add Single Team</h2>
            <form onSubmit={handleAddTeam}>
              <div className="add-team-row">
                <div className="form-group">
                  <label htmlFor="team-number">Team Number</label>
                  <input
                    id="team-number"
                    type="text"
                    placeholder="e.g. 001"
                    value={newTeamNum}
                    onChange={(e) =>
                      setNewTeamNum(e.target.value)
                    }
                  />
                </div>
                <div className="form-group add-team-name">
                  <label htmlFor="team-name">Team Name</label>
                  <input
                    id="team-name"
                    type="text"
                    placeholder="Enter team name"
                    required
                    value={newTeamName}
                    onChange={(e) =>
                      setNewTeamName(e.target.value)
                    }
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary add-team-btn"
                >
                  ➕ Add Team
                </button>
              </div>
            </form>
          </div>

          {/* Teams Table */}
          <div className="card">
            <div
              className="card-header-flex"
              style={{ marginBottom: 16 }}
            >
              <h2 className="card-title" style={{ marginBottom: 0 }}>
                👥 Teams & Scores ({teams.length})
              </h2>
              <div className="card-actions-group">
                <button
                  className="btn btn-sm btn-outline-danger"
                  onClick={() => setConfirmDeleteCat(true)}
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
                    <th style={{ width: 50 }}>#</th>
                    <th>Team Name</th>
                    <th style={{ width: 70 }}>Team #</th>
                    <th style={{ width: 90 }}>Score</th>
                    <th
                      className="hide-mobile"
                      style={{ width: 130 }}
                    >
                      Updated By
                    </th>
                    <th style={{ width: 110 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {teams.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="cell-empty">
                        No teams found.
                      </td>
                    </tr>
                  ) : (
                    teams.map((team, index) => (
                      <TeamRow
                        key={team.id}
                        team={team}
                        rank={index + 1}
                        onEdit={setEditingTeam}
                        onUnlock={openUnlockModal}
                        onDelete={setConfirmDeleteTeam}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Unlock Modal */}
      {unlockModalTeam && (
        <UnlockModal
          team={unlockModalTeam}
          statuses={missionStatuses}
          onToggleLock={toggleMissionLock}
          onClose={() => setUnlockModalTeam(null)}
        />
      )}
    </section>
  );
}

// ═══════════════════════════════════════
// TeamRow — memoized
// ═══════════════════════════════════════
interface TeamRowProps {
  team: TeamData;
  rank: number;
  onEdit: (t: TeamData) => void;
  onUnlock: (t: TeamData) => void;
  onDelete: (t: TeamData) => void;
}

const TeamRow = memo(function TeamRow({
  team,
  rank,
  onEdit,
  onUnlock,
  onDelete,
}: TeamRowProps) {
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
      <td>
        <span className={`score-display ${medal}`}>
          {hasScore ? (
            team.score
          ) : (
            <span className="text-muted">—</span>
          )}
        </span>
      </td>
      <td className="cell-email hide-mobile">
        {team.updatedBy || '—'}
      </td>
      <td className="cell-actions">
        <button
          className="btn btn-xs btn-outline-primary"
          onClick={() => onEdit(team)}
          aria-label={`Edit score for ${team.teamName}`}
        >
          ✏️
        </button>
        <button
          className="btn btn-xs btn-outline-warning"
          onClick={() => onUnlock(team)}
          aria-label={`Manage missions for ${team.teamName}`}
        >
          🔓
        </button>
        <button
          className="btn btn-xs btn-outline-danger"
          onClick={() => onDelete(team)}
          aria-label={`Delete ${team.teamName}`}
        >
          🗑️
        </button>
      </td>
    </tr>
  );
});

// ═══════════════════════════════════════
// UnlockModal — memoized
// ═══════════════════════════════════════
interface UnlockModalProps {
  team: { id: string; name: string };
  statuses: MissionStatus[];
  onToggleLock: (id: string, locked: boolean) => void;
  onClose: () => void;
}

const UnlockModal = memo(function UnlockModal({
  team,
  statuses,
  onToggleLock,
  onClose,
}: UnlockModalProps) {
  return (
    <div
      className="modal-overlay modal-open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="unlock-modal-title"
    >
      <div
        className="modal-card modal-large"
        onClick={stopPropagation}
      >
        <div className="modal-header">
          <h3 id="unlock-modal-title">
            🔓 Manage Missions — {team.name}
          </h3>
          <button
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>

        <div className="modal-body">
          {statuses.length === 0 ? (
            <p className="text-muted">
              Unlocking is not applicable for this competition type.
            </p>
          ) : (
            statuses.map((m) => (
              <div key={m.id} className="mission-lock-row">
                <span style={{ fontWeight: 700 }}>
                  {m.title}
                </span>
                <div
                  className="cell-actions"
                  style={{ alignItems: 'center' }}
                >
                  <span className="text-muted">
                    {!m.exists
                      ? '⭕ Not submitted'
                      : m.locked
                        ? '🔒 Locked'
                        : '🔓 Unlocked'}
                  </span>
                  {m.exists && m.locked && (
                    <button
                      className="btn btn-xs btn-outline-success"
                      onClick={() => onToggleLock(m.id, false)}
                    >
                      🔓 Unlock
                    </button>
                  )}
                  {m.exists && !m.locked && (
                    <button
                      className="btn btn-xs btn-outline-warning"
                      onClick={() => onToggleLock(m.id, true)}
                    >
                      🔒 Lock
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
});

function stopPropagation(e: React.MouseEvent) {
  e.stopPropagation();
}