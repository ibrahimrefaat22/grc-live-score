import { useState, useEffect, useMemo } from 'react';
import { collection, query, orderBy, limit, onSnapshot, getDocs, deleteDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useUI } from '../../context/UIContext';
import { ConfirmModal } from '../../components/ConfirmModal';

interface AuditEntry {
  id: string;
  judgeName?: string;
  judgeId?: string;
  competition?: string;
  category?: string;
  teamName?: string;
  action?: string;
  oldScore?: number | null;
  newScore?: number | null;
  timestamp?: { toDate: () => Date };
}

const ACTION_LABELS: Record<string, string> = {
  create: '🆕 Create',
  edit: '✏️ Edit',
  delete: '🗑️ Delete',
  tiebreaker: '⏱️ Tiebreaker',
  billiards_match: '🎱 Billiards',
  tug_of_war_match: '🛡️ Tug of War',
  lineracers_match: '🏎️ Line Racers',
};

const formatAction = (action?: string): string => {
  if (!action) return '—';
  return ACTION_LABELS[action.toLowerCase()] ?? action;
};

export default function AuditLog() {
  const { showToast, showSpinner, hideSpinner } = useUI();
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterJudge, setFilterJudge] = useState('');
  const [filterComp, setFilterComp] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    const q = query(
      collection(db, 'auditLog'),
      orderBy('timestamp', 'desc'),
      limit(300)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const logsData: AuditEntry[] = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        } as AuditEntry));
        setLogs(logsData);
        setLoading(false);
      },
      (error) => {
        console.error('Audit Log Error:', error);
        showToast('Error loading audit logs.', 'error');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const filteredLogs = useMemo(() => {
    const judgeFilter = filterJudge.toLowerCase();
    const compFilter = filterComp.toLowerCase();
    return logs.filter(log => {
      const matchJudge = judgeFilter
        ? (log.judgeName ?? '').toLowerCase().includes(judgeFilter)
        : true;
      const matchComp = compFilter
        ? (log.competition ?? '').toLowerCase().includes(compFilter)
        : true;
      return matchJudge && matchComp;
    });
  }, [logs, filterJudge, filterComp]);

  const handleClearAuditLog = async () => {
    showSpinner();
    try {
      const snapshot = await getDocs(collection(db, 'auditLog'));
      await Promise.all(snapshot.docs.map(docSnap => deleteDoc(docSnap.ref)));
      showToast('Audit log cleared successfully.', 'success');
    } catch {
      showToast('Failed to clear audit log.', 'error');
    } finally {
      hideSpinner();
      setShowConfirm(false);
    }
  };

  return (
    <section className="admin-section section-active">
      <div className="card-header-flex" style={{ marginBottom: '24px' }}>
        <h1 className="page-title" style={{ marginBottom: 0 }}>📝 Audit Log</h1>
        <button className="btn btn-sm btn-outline-danger" onClick={() => setShowConfirm(true)}>
          🗑️ Clear All Logs
        </button>
      </div>

      {showConfirm && (
        <ConfirmModal
          title="⚠️ Clear Audit Log"
          message="Are you sure you want to permanently delete ALL records in the Audit Log? This action cannot be undone."
          confirmText="Yes, Clear All"
          danger
          onConfirm={handleClearAuditLog}
          onCancel={() => setShowConfirm(false)}
        />
      )}

      <div className="card">
        <div className="filter-group">
          <div className="form-group">
            <label>Filter by Judge</label>
            <input
              type="text"
              placeholder="Type judge name..."
              value={filterJudge}
              onChange={(e) => setFilterJudge(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Filter by Competition</label>
            <input
              type="text"
              placeholder="Type competition name..."
              value={filterComp}
              onChange={(e) => setFilterComp(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Judge</th>
                <th>Competition</th>
                <th>Category</th>
                <th>Team</th>
                <th>Action</th>
                <th>Old Score</th>
                <th>New Score</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="cell-loading">
                    <div className="spinner-ring small"></div>
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="cell-empty">No matching entries found.</td>
                </tr>
              ) : (
                filteredLogs.map(log => {
                  const timeStr = log.timestamp
                    ? log.timestamp.toDate().toLocaleString()
                    : '—';
                  return (
                    <tr key={log.id}>
                      <td>{log.judgeName ?? '—'}</td>
                      <td>{log.competition ?? '—'}</td>
                      <td>{log.category ?? '—'}</td>
                      <td>{log.teamName ?? '—'}</td>
                      <td>{formatAction(log.action)}</td>
                      <td>{log.oldScore != null ? log.oldScore : '—'}</td>
                      <td>{log.newScore != null ? log.newScore : '—'}</td>
                      <td className="cell-timestamp">{timeStr}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}