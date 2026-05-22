import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  memo,
} from 'react';
import {
  collection,
  doc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  getDocs,
  query,
  getDoc,
} from 'firebase/firestore';
import {
  initializeApp,
  deleteApp,
  getApps,
} from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signOut,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { createPortal } from 'react-dom';
import { db, app } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useScrollLock } from '../../hooks/useScrollLock';
import { handleFirestoreError } from '../../lib/errorHandler';
import type { UserProfile } from '../../types/competition';
import {
  COMPETITIONS_DATA,
  getCategoriesForCompetition,
} from '../../constants/competitions';
import { ConfirmModal } from '../../components/ConfirmModal';

// ═══════════════════════════════════════
// Types
// ═══════════════════════════════════════
interface CreateJudgeForm {
  name: string;
  email: string;
  password: string;
  competition: string;
  category: string;
  round: number;
}

const DEFAULT_CREATE_FORM: CreateJudgeForm = {
  name: '',
  email: '',
  password: '',
  competition: '',
  category: '',
  round: 0,
};

// ═══════════════════════════════════════
// Pure helpers — outside component
// ═══════════════════════════════════════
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
// Temp Firebase app for creating users
// ─ prevents signing out the current admin
// ═══════════════════════════════════════
const TEMP_APP_NAME_PREFIX = 'JudgeCreationApp';

async function createJudgeWithTempAuth(
  email: string,
  password: string
): Promise<string> {
  const tempAppName = `${TEMP_APP_NAME_PREFIX}_${Date.now()}`;

  // Reuse if somehow still alive
  const existing = getApps().find((a) => a.name === tempAppName);
  const tempApp  = existing ?? initializeApp(app.options, tempAppName);
  const tempAuth = getAuth(tempApp);

  try {
    try {
      const cred = await createUserWithEmailAndPassword(
        tempAuth,
        email,
        password
      );
      return cred.user.uid;
    } catch (createErr: unknown) {
      const code = (createErr as { code?: string })?.code;

      if (code === 'auth/email-already-in-use') {
        const existingCred = await signInWithEmailAndPassword(
          tempAuth,
          email,
          password
        );
        return existingCred.user.uid;
      }

      throw createErr;
    }
  } finally {
    await signOut(tempAuth).catch(console.error);
    await deleteApp(tempApp).catch(console.error);
  }
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function ManageJudges() {
  const { user }   = useAuth();
  const { showToast, showSpinner, hideSpinner } = useUI();

  const [judges, setJudges] = useState<UserProfile[]>([]);
  const [form, setForm]     = useState<CreateJudgeForm>({
    ...DEFAULT_CREATE_FORM,
  });

  const [editingJudge, setEditingJudge]       = useState<UserProfile | null>(null);
  const [confirmDelete, setConfirmDelete]     = useState<{ uid: string; name: string } | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  useScrollLock(editingJudge !== null);

  // ═══════════════════════════════════════
  // Real-time judges listener
  // ═══════════════════════════════════════
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const list: UserProfile[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.role === 'judge') {
            list.push({ uid: docSnap.id, ...data } as UserProfile);
          }
        });
        // Sort by name
        list.sort((a, b) => a.name.localeCompare(b.name));
        setJudges(list);
      },
      (error) => {
        console.error('[ManageJudges] Listener error:', error);
        showToast('Error loading judges list.', 'error');
      }
    );

    return () => unsubscribe();
  }, [showToast]);

  // ═══════════════════════════════════════
  // Form helpers
  // ═══════════════════════════════════════
  const updateForm = useCallback(
    <K extends keyof CreateJudgeForm>(
      key: K,
      value: CreateJudgeForm[K]
    ) => {
      setForm((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const resetForm = useCallback(() => {
    setForm({ ...DEFAULT_CREATE_FORM });
  }, []);

  // ═══════════════════════════════════════
  // Create judge
  // ═══════════════════════════════════════
  const handleCreateJudge = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();

      if (form.password.length < 6) {
        showToast('Password must be at least 6 characters.', 'error');
        return;
      }

      showSpinner();

      try {
        let uid: string;

        try {
          uid = await createJudgeWithTempAuth(
            form.email,
            form.password
          );
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code;

          if (code === 'auth/email-already-in-use') {
            // Check if already a judge in Firestore
            const existingDoc = await getDoc(
              doc(db, 'users', form.email)
            );
            if (
              existingDoc.exists() &&
              existingDoc.data().role === 'judge'
            ) {
              showToast(
                'This judge account already exists. Edit it instead.',
                'error'
              );
              return;
            }
          }

          if (code === 'auth/wrong-password') {
            showToast(
              'This email exists with a different password.',
              'error'
            );
            return;
          }

          throw err;
        }

        await setDoc(doc(db, 'users', uid), {
          name: form.name,
          email: form.email,
          role: 'judge',
          assignedCompetition: form.competition,
          assignedCategory: form.category,
          assignedRound:
            form.competition === 'GRC EXPO' ? form.round : 0,
          disabled: false,
          createdAt: serverTimestamp(),
          createdBy: user?.uid ?? '',
        });

        showToast(
          `Judge "${form.name}" created successfully!`,
          'success'
        );
        resetForm();
      } catch (err) {
        handleFirestoreError(err, 'ManageJudges:create', showToast);
      } finally {
        hideSpinner();
      }
    },
    [form, user, showToast, showSpinner, hideSpinner, resetForm]
  );

  // ═══════════════════════════════════════
  // Toggle status
  // ═══════════════════════════════════════
  const toggleJudgeStatus = useCallback(
    async (uid: string, currentDisabled: boolean) => {
      try {
        await updateDoc(doc(db, 'users', uid), {
          disabled: !currentDisabled,
        });
        showToast(
          !currentDisabled
            ? 'Judge disabled successfully.'
            : 'Judge enabled successfully.',
          'success'
        );
      } catch (err) {
        handleFirestoreError(
          err,
          'ManageJudges:toggle',
          showToast
        );
      }
    },
    [showToast]
  );

  // ═══════════════════════════════════════
  // Delete single judge
  // ═══════════════════════════════════════
  const handleDeleteJudge = useCallback(
    async (uid: string, name: string) => {
      showSpinner();
      try {
        await deleteDoc(doc(db, 'users', uid));
        showToast(
          `Judge "${name}" deleted. Email can be reused.`,
          'success'
        );
      } catch (err) {
        handleFirestoreError(
          err,
          'ManageJudges:delete',
          showToast
        );
      } finally {
        hideSpinner();
        setConfirmDelete(null);
      }
    },
    [showToast, showSpinner, hideSpinner]
  );

  // ═══════════════════════════════════════
  // Delete all judges
  // ═══════════════════════════════════════
  const handleDeleteAllJudges = useCallback(async () => {
    showSpinner();
    try {
      const snapshot = await getDocs(query(collection(db, 'users')));
      await Promise.all(
        snapshot.docs
          .filter((d) => d.data().role === 'judge')
          .map((d) => deleteDoc(d.ref))
      );
      showToast('All judges deleted.', 'success');
    } catch (err) {
      handleFirestoreError(
        err,
        'ManageJudges:deleteAll',
        showToast
      );
    } finally {
      hideSpinner();
      setConfirmDeleteAll(false);
    }
  }, [showToast, showSpinner, hideSpinner]);

  // ═══════════════════════════════════════
  // Update judge
  // ═══════════════════════════════════════
  const handleUpdateJudge = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!editingJudge) return;

      showSpinner();
      try {
        await updateDoc(doc(db, 'users', editingJudge.uid), {
          name: editingJudge.name,
          assignedCompetition: editingJudge.assignedCompetition,
          assignedCategory: editingJudge.assignedCategory,
          assignedRound:
            editingJudge.assignedCompetition === 'GRC EXPO'
              ? editingJudge.assignedRound ?? 0
              : 0,
        });
        showToast('Judge updated!', 'success');
        setEditingJudge(null);
      } catch (err) {
        handleFirestoreError(
          err,
          'ManageJudges:update',
          showToast
        );
      } finally {
        hideSpinner();
      }
    },
    [editingJudge, showToast, showSpinner, hideSpinner]
  );

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  const categories = useMemo(
    () => getCategoriesForCompetition(form.competition),
    [form.competition]
  );

  return (
    <section className="admin-section section-active">
      <h1 className="page-title">👥 Manage Judges</h1>

      {/* Confirm Modals */}
      {confirmDelete && (
        <ConfirmModal
          title={`Delete Judge "${confirmDelete.name}"?`}
          message="Firestore data will be removed. The email can be reused later."
          confirmText="Yes, Delete"
          danger
          onConfirm={() =>
            handleDeleteJudge(confirmDelete.uid, confirmDelete.name)
          }
          onCancel={() => setConfirmDelete(null)}
        />
      )}

      {confirmDeleteAll && (
        <ConfirmModal
          title="Delete ALL Judges?"
          message="All judge Firestore data will be removed permanently."
          confirmText="Yes, Delete All"
          danger
          onConfirm={handleDeleteAllJudges}
          onCancel={() => setConfirmDeleteAll(false)}
        />
      )}

      {/* Create Judge Form */}
      <div className="card">
        <h2 className="card-title">➕ Create New Judge</h2>
        <form onSubmit={handleCreateJudge} autoComplete="off">
          <div className="form-row">
            <div className="form-group flex-1">
              <label htmlFor="new-judge-name">Full Name</label>
              <input
                type="text"
                id="new-judge-name"
                placeholder="Judge full name"
                required
                value={form.name}
                onChange={(e) => updateForm('name', e.target.value)}
              />
            </div>
            <div className="form-group flex-1">
              <label htmlFor="new-judge-email">Email</label>
              <input
                type="email"
                id="new-judge-email"
                placeholder="judge@example.com"
                required
                value={form.email}
                onChange={(e) =>
                  updateForm('email', e.target.value)
                }
              />
            </div>
            <div className="form-group flex-1">
              <label htmlFor="new-judge-password">Password</label>
              <input
                type="password"
                id="new-judge-password"
                placeholder="Min 6 characters"
                required
                minLength={6}
                value={form.password}
                onChange={(e) =>
                  updateForm('password', e.target.value)
                }
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group flex-1">
              <label htmlFor="new-judge-competition">
                Competition
              </label>
              <select
                id="new-judge-competition"
                required
                value={form.competition}
                onChange={(e) => {
                  updateForm('competition', e.target.value);
                  updateForm('category', '');
                }}
              >
                <option value="">— Select Competition —</option>
                <CompetitionOptions />
              </select>
            </div>

            <div className="form-group flex-1">
              <label htmlFor="new-judge-category">Category</label>
              <select
                id="new-judge-category"
                required
                value={form.category}
                onChange={(e) =>
                  updateForm('category', e.target.value)
                }
                disabled={!form.competition}
              >
                <option value="">— Select Category —</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {form.competition === 'GRC EXPO' && (
              <div className="form-group flex-1">
                <label htmlFor="new-judge-round">EXPO Round</label>
                <select
                  id="new-judge-round"
                  value={form.round}
                  onChange={(e) =>
                    updateForm('round', Number(e.target.value))
                  }
                >
                  <option value={0}>All Rounds / N/A</option>
                  <option value={1}>Round 1</option>
                  <option value={2}>Round 2</option>
                  <option value={3}>Round 3</option>
                </select>
              </div>
            )}
          </div>

          <button type="submit" className="btn btn-primary">
            ✅ Create Judge Account
          </button>
        </form>
      </div>

      {/* Judges Table */}
      <div className="card">
        <div
          className="card-header-flex"
          style={{ marginBottom: 20 }}
        >
          <h2 className="card-title" style={{ marginBottom: 0 }}>
            📋 All Judges ({judges.length})
          </h2>
          <button
            className="btn btn-sm btn-outline-danger"
            onClick={() => setConfirmDeleteAll(true)}
          >
            🗑️ Delete All
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Competition</th>
                <th>Category</th>
                <th>Status</th>
                <th style={{ width: 140 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {judges.length === 0 ? (
                <tr>
                  <td colSpan={6} className="cell-empty">
                    No judges created yet.
                  </td>
                </tr>
              ) : (
                judges.map((judge) => (
                  <JudgeRow
                    key={judge.uid}
                    judge={judge}
                    onEdit={setEditingJudge}
                    onToggle={toggleJudgeStatus}
                    onDelete={setConfirmDelete}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Modal */}
      {editingJudge &&
        createPortal(
          <EditJudgeModal
            judge={editingJudge}
            onChange={setEditingJudge}
            onSubmit={handleUpdateJudge}
            onClose={() => setEditingJudge(null)}
          />,
          document.body
        )}
    </section>
  );
}

// ═══════════════════════════════════════
// JudgeRow — memoized
// ═══════════════════════════════════════
interface JudgeRowProps {
  judge: UserProfile;
  onEdit: (j: UserProfile) => void;
  onToggle: (uid: string, disabled: boolean) => void;
  onDelete: (target: { uid: string; name: string }) => void;
}

const JudgeRow = memo(function JudgeRow({
  judge,
  onEdit,
  onToggle,
  onDelete,
}: JudgeRowProps) {
  return (
    <tr className={judge.disabled ? 'row-disabled' : ''}>
      <td>{judge.name}</td>
      <td className="cell-email">{judge.email}</td>
      <td>
        {judge.assignedCompetition || '—'}
        {judge.assignedCompetition === 'GRC EXPO' &&
        judge.assignedRound
          ? ` (R${judge.assignedRound})`
          : ''}
      </td>
      <td>{judge.assignedCategory || '—'}</td>
      <td>
        <span
          className={`status-badge ${
            judge.disabled ? 'status-disabled' : 'status-active'
          }`}
        >
          {judge.disabled ? '🔒 Disabled' : '✅ Active'}
        </span>
      </td>
      <td className="cell-actions">
        <button
          className="btn btn-xs btn-outline-primary"
          onClick={() => onEdit({ ...judge })}
          aria-label={`Edit judge ${judge.name}`}
        >
          ✏️
        </button>
        <button
          className={`btn btn-xs ${
            judge.disabled
              ? 'btn-outline-success'
              : 'btn-outline-warning'
          }`}
          onClick={() =>
            onToggle(judge.uid, !!judge.disabled)
          }
          aria-label={
            judge.disabled
              ? `Enable ${judge.name}`
              : `Disable ${judge.name}`
          }
        >
          {judge.disabled ? '🔓' : '🔒'}
        </button>
        <button
          className="btn btn-xs btn-outline-danger"
          onClick={() =>
            onDelete({ uid: judge.uid, name: judge.name })
          }
          aria-label={`Delete judge ${judge.name}`}
        >
          🗑️
        </button>
      </td>
    </tr>
  );
});

// ═══════════════════════════════════════
// EditJudgeModal — memoized
// ═══════════════════════════════════════
interface EditJudgeModalProps {
  judge: UserProfile;
  onChange: (j: UserProfile) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

const EditJudgeModal = memo(function EditJudgeModal({
  judge,
  onChange,
  onSubmit,
  onClose,
}: EditJudgeModalProps) {
  const editCategories = useMemo(
    () =>
      getCategoriesForCompetition(
        judge.assignedCompetition ?? ''
      ),
    [judge.assignedCompetition]
  );

  return (
    <div
      className="modal-overlay modal-open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-judge-title"
    >
      <div
        className="modal-card modal-large"
        onClick={stopPropagation}
      >
        <div className="modal-header">
          <h3 id="edit-judge-title">
            ✏️ Edit Judge: {judge.name}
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
          <form onSubmit={onSubmit}>
            <div className="form-group">
              <label htmlFor="edit-judge-name">Name</label>
              <input
                id="edit-judge-name"
                type="text"
                required
                value={judge.name}
                onChange={(e) =>
                  onChange({ ...judge, name: e.target.value })
                }
              />
            </div>

            <div className="form-row">
              <div className="form-group flex-1">
                <label htmlFor="edit-judge-comp">Competition</label>
                <select
                  id="edit-judge-comp"
                  required
                  value={judge.assignedCompetition ?? ''}
                  onChange={(e) =>
                    onChange({
                      ...judge,
                      assignedCompetition: e.target.value,
                      assignedCategory: '',
                    })
                  }
                >
                  <option value="">— Select Competition —</option>
                  <CompetitionOptions />
                </select>
              </div>

              <div className="form-group flex-1">
                <label htmlFor="edit-judge-cat">Category</label>
                <select
                  id="edit-judge-cat"
                  required
                  value={judge.assignedCategory ?? ''}
                  onChange={(e) =>
                    onChange({
                      ...judge,
                      assignedCategory: e.target.value,
                    })
                  }
                  disabled={!judge.assignedCompetition}
                >
                  <option value="">— Select Category —</option>
                  {editCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {judge.assignedCompetition === 'GRC EXPO' && (
              <div className="form-group">
                <label htmlFor="edit-judge-round">EXPO Round</label>
                <select
                  id="edit-judge-round"
                  value={judge.assignedRound ?? 0}
                  onChange={(e) =>
                    onChange({
                      ...judge,
                      assignedRound: Number(e.target.value),
                    })
                  }
                >
                  <option value={0}>All / N/A</option>
                  <option value={1}>Round 1</option>
                  <option value={2}>Round 2</option>
                  <option value={3}>Round 3</option>
                </select>
              </div>
            )}

            <div style={{ marginTop: 15 }}>
              <button
                type="submit"
                className="btn btn-primary btn-block"
              >
                💾 Save Changes
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
});

function stopPropagation(e: React.MouseEvent) {
  e.stopPropagation();
}