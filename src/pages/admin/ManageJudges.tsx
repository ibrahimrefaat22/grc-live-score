import { useState, useEffect, useCallback } from 'react';
import {
  collection, doc, deleteDoc, updateDoc, onSnapshot,
  serverTimestamp, setDoc, getDocs, query, getDoc
} from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signOut, signInWithEmailAndPassword } from 'firebase/auth';
import { db, app } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useScrollLock } from '../../hooks/useScrollLock';
import type { UserProfile } from '../../types/competition';
import { COMPETITIONS_DATA, getCategoriesForCompetition } from '../../constants/competitions';
import { createPortal } from 'react-dom';
import { ConfirmModal } from '../../components/ConfirmModal';

export default function ManageJudges() {
  const { user } = useAuth();
  const { showToast, showSpinner, hideSpinner } = useUI();
  const [judges, setJudges] = useState<UserProfile[]>([]);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newComp, setNewComp] = useState('');
  const [newCat, setNewCat] = useState('');
  const [newRound, setNewRound] = useState(0);

  const [editingJudge, setEditingJudge] = useState<UserProfile | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ uid: string; name: string } | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  // Lock scroll when edit modal is open
  useScrollLock(editingJudge !== null);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const judgesList: UserProfile[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.role === 'judge') {
            judgesList.push({ uid: docSnap.id, ...data } as UserProfile);
          }
        });
        setJudges(judgesList);
      },
      (error) => {
        console.error('Judges listener error:', error);
        showToast('Error loading judges list.', 'error');
      }
    );
    return () => unsubscribe();
  }, []);

  const handleCreateJudge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast('Password must be at least 6 characters.', 'error');
      return;
    }

    showSpinner();
    const tempAppName = `SecondaryApp_${Date.now()}`;
    const tempApp = initializeApp(app.options, tempAppName);
    const tempAuth = getAuth(tempApp);

    try {
      let uid: string;

      try {
        const userCredential = await createUserWithEmailAndPassword(tempAuth, newEmail, newPassword);
        uid = userCredential.user.uid;
      } catch (createError: unknown) {
        const code = (createError as { code?: string })?.code;
        if (code === 'auth/email-already-in-use') {
          try {
            const existingCred = await signInWithEmailAndPassword(tempAuth, newEmail, newPassword);
            uid = existingCred.user.uid;
            const existingDoc = await getDoc(doc(db, 'users', uid));
            if (existingDoc.exists() && existingDoc.data().role === 'judge') {
              showToast('This judge account already exists. Edit it instead.', 'error');
              return;
            }
          } catch {
            showToast('This email exists with a different password. Use the same old password or contact support.', 'error');
            return;
          }
        } else {
          throw createError;
        }
      }

      await setDoc(doc(db, 'users', uid), {
        name: newName,
        email: newEmail,
        role: 'judge',
        assignedCompetition: newComp,
        assignedCategory: newCat,
        assignedRound: newComp === 'GRC EXPO' ? newRound : 0,
        disabled: false,
        createdAt: serverTimestamp(),
        createdBy: user?.uid ?? '',
      });

      showToast(`Judge "${newName}" created successfully!`, 'success');
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewComp('');
      setNewCat('');
      setNewRound(0);
    } catch (err: unknown) {
      console.error('Create judge error:', err);
      showToast(`Failed to create judge: ${(err as Error).message}`, 'error');
    } finally {
      await signOut(tempAuth).catch(console.error);
      await deleteApp(tempApp).catch(console.error);
      hideSpinner();
    }
  };

  const toggleJudgeStatus = async (uid: string, currentDisabled: boolean) => {
    try {
      await updateDoc(doc(db, 'users', uid), { disabled: !currentDisabled });
      showToast(
        !currentDisabled ? 'Judge disabled successfully.' : 'Judge enabled successfully.',
        'success'
      );
    } catch {
      showToast('Failed to update judge status.', 'error');
    }
  };

  const handleDeleteJudge = async (uid: string, name: string) => {
    showSpinner();
    try {
      await updateDoc(doc(db, 'users', uid), { disabled: true });
      await deleteDoc(doc(db, 'users', uid));
      showToast(`Judge "${name}" deleted. Email can be reused.`, 'success');
    } catch {
      showToast('Failed to delete judge.', 'error');
    } finally {
      hideSpinner();
      setConfirmDelete(null);
    }
  };

  const handleDeleteAllJudges = async () => {
    showSpinner();
    try {
      const snapshot = await getDocs(query(collection(db, 'users')));
      const deletes: Promise<void>[] = [];
      snapshot.forEach(docSnap => {
        if (docSnap.data().role === 'judge') {
          deletes.push(deleteDoc(docSnap.ref));
        }
      });
      await Promise.all(deletes);
      showToast('All judges deleted.', 'success');
    } catch {
      showToast('Failed to delete judges.', 'error');
    } finally {
      hideSpinner();
      setConfirmDeleteAll(false);
    }
  };

  const handleUpdateJudge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingJudge) return;

    showSpinner();
    try {
      await updateDoc(doc(db, 'users', editingJudge.uid), {
        name: editingJudge.name,
        assignedCompetition: editingJudge.assignedCompetition,
        assignedCategory: editingJudge.assignedCategory,
        assignedRound: editingJudge.assignedCompetition === 'GRC EXPO'
          ? (editingJudge.assignedRound ?? 0)
          : 0,
      });
      showToast('Judge updated!', 'success');
      setEditingJudge(null);
    } catch {
      showToast('Failed to update.', 'error');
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
      <h1 className="page-title">👥 Manage Judges</h1>

      {confirmDelete && (
        <ConfirmModal
          title={`Delete Judge "${confirmDelete.name}"?`}
          message="The login account will remain in Auth but Firestore data will be removed. The email can be reused later."
          confirmText="Yes, Delete"
          danger
          onConfirm={() => handleDeleteJudge(confirmDelete.uid, confirmDelete.name)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}

      {confirmDeleteAll && (
        <ConfirmModal
          title="Delete ALL Judges?"
          message="Are you sure you want to delete all judges? Login accounts will remain in Auth but all Firestore judge data will be removed."
          confirmText="Yes, Delete All"
          danger
          onConfirm={handleDeleteAllJudges}
          onCancel={() => setConfirmDeleteAll(false)}
        />
      )}

      {/* CREATE JUDGE FORM */}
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
                value={newName}
                onChange={e => setNewName(e.target.value)}
              />
            </div>
            <div className="form-group flex-1">
              <label htmlFor="new-judge-email">Email</label>
              <input
                type="email"
                id="new-judge-email"
                placeholder="judge@example.com"
                required
                value={newEmail}
                onChange={e => setNewEmail(e.target.value)}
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
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
              />
            </div>
          </div>
          <div className="form-row">
            <div className="form-group flex-1">
              <label htmlFor="new-judge-competition">Competition</label>
              <select
                id="new-judge-competition"
                required
                value={newComp}
                onChange={e => { setNewComp(e.target.value); setNewCat(''); }}
              >
                <option value="">— Select Competition —</option>
                {renderCompetitionOptions()}
              </select>
            </div>
            <div className="form-group flex-1">
              <label htmlFor="new-judge-category">Category</label>
              <select
                id="new-judge-category"
                required
                value={newCat}
                onChange={e => setNewCat(e.target.value)}
                disabled={!newComp}
              >
                <option value="">— Select Category —</option>
                {newComp && getCategoriesForCompetition(newComp).map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            {newComp === 'GRC EXPO' && (
              <div className="form-group flex-1">
                <label>EXPO Round</label>
                <select value={newRound} onChange={e => setNewRound(Number(e.target.value))}>
                  <option value={0}>All Rounds / N/A</option>
                  <option value={1}>Round 1</option>
                  <option value={2}>Round 2</option>
                  <option value={3}>Round 3</option>
                </select>
              </div>
            )}
          </div>
          <button type="submit" className="btn btn-primary">✅ Create Judge Account</button>
        </form>
      </div>

      {/* JUDGES TABLE */}
      <div className="card">
        <div className="card-header-flex" style={{ marginBottom: '20px' }}>
          <h2 className="card-title" style={{ marginBottom: 0 }}>📋 All Judges</h2>
          <button
            className="btn btn-sm btn-outline-danger"
            onClick={() => setConfirmDeleteAll(true)}
          >
            🗑️ Delete All Judges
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
                <th style={{ width: '140px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {judges.length === 0 ? (
                <tr><td colSpan={6} className="cell-empty">No judges created yet.</td></tr>
              ) : (
                judges.map(judge => (
                  <tr key={judge.uid} className={judge.disabled ? 'row-disabled' : ''}>
                    <td>{judge.name}</td>
                    <td className="cell-email">{judge.email}</td>
                    <td>
                      {judge.assignedCompetition || '—'}
                      {judge.assignedCompetition === 'GRC EXPO' && judge.assignedRound
                        ? ` (R${judge.assignedRound})`
                        : ''}
                    </td>
                    <td>{judge.assignedCategory || '—'}</td>
                    <td>
                      <span className={`status-badge ${judge.disabled ? 'status-disabled' : 'status-active'}`}>
                        {judge.disabled ? '🔒 Disabled' : '✅ Active'}
                      </span>
                    </td>
                    <td className="cell-actions">
                      <button
                        className="btn btn-xs btn-outline-primary"
                        title="Edit Judge"
                        onClick={() => setEditingJudge({ ...judge })}
                      >✏️</button>
                      <button
                        className={`btn btn-xs ${judge.disabled ? 'btn-outline-success' : 'btn-outline-warning'}`}
                        onClick={() => toggleJudgeStatus(judge.uid, !!judge.disabled)}
                      >
                        {judge.disabled ? '🔓' : '🔒'}
                      </button>
                      <button
                        className="btn btn-xs btn-outline-danger"
                        title="Delete"
                        onClick={() => setConfirmDelete({ uid: judge.uid, name: judge.name })}
                      >🗑️</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* EDIT MODAL */}
      {editingJudge && createPortal(
        <div
          className="modal-overlay modal-open"
          onClick={(e) => { if (e.target === e.currentTarget) setEditingJudge(null); }}
        >
          <div className="modal-card modal-large" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>✏️ Edit Judge: {editingJudge.name}</h3>
              <button className="modal-close-btn" onClick={() => setEditingJudge(null)}>×</button>
            </div>
            <div className="modal-body">
              <form onSubmit={handleUpdateJudge}>
                <div className="form-group">
                  <label>Name</label>
                  <input
                    type="text"
                    required
                    value={editingJudge.name}
                    onChange={e => setEditingJudge({ ...editingJudge, name: e.target.value })}
                  />
                </div>
                <div className="form-row">
                  <div className="form-group flex-1">
                    <label>Competition</label>
                    <select
                      required
                      value={editingJudge.assignedCompetition ?? ''}
                      onChange={e => setEditingJudge({
                        ...editingJudge,
                        assignedCompetition: e.target.value,
                        assignedCategory: ''
                      })}
                    >
                      <option value="">— Select Competition —</option>
                      {renderCompetitionOptions()}
                    </select>
                  </div>
                  <div className="form-group flex-1">
                    <label>Category</label>
                    <select
                      required
                      value={editingJudge.assignedCategory ?? ''}
                      onChange={e => setEditingJudge({ ...editingJudge, assignedCategory: e.target.value })}
                      disabled={!editingJudge.assignedCompetition}
                    >
                      <option value="">— Select Category —</option>
                      {editingJudge.assignedCompetition &&
                        getCategoriesForCompetition(editingJudge.assignedCompetition).map(cat => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                    </select>
                  </div>
                </div>
                {editingJudge.assignedCompetition === 'GRC EXPO' && (
                  <div className="form-group">
                    <label>EXPO Round</label>
                    <select
                      value={editingJudge.assignedRound ?? 0}
                      onChange={e => setEditingJudge({ ...editingJudge, assignedRound: Number(e.target.value) })}
                    >
                      <option value={0}>All / N/A</option>
                      <option value={1}>Round 1</option>
                      <option value={2}>Round 2</option>
                      <option value={3}>Round 3</option>
                    </select>
                  </div>
                )}
                <div style={{ marginTop: '15px' }}>
                  <button type="submit" className="btn btn-primary btn-block">💾 Save Changes</button>
                </div>
              </form>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}