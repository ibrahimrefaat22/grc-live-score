import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  memo,
  useTransition,
} from 'react';
import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  getDocs,
  deleteDoc,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useUI } from '../../context/UIContext';
import { handleFirestoreError } from '../../lib/errorHandler';
import { ConfirmModal } from '../../components/ConfirmModal';

// ═══════════════════════════════════════
// Types
// ═══════════════════════════════════════
interface AuditEntry {
  id: string;
  judgeName?: string;
  competition?: string;
  category?: string;
  teamName?: string;
  action?: string;
  oldScore?: number | null;
  newScore?: number | null;
  timestamp?: { toDate: () => Date };
}

// ═══════════════════════════════════════
// Constants
// ═══════════════════════════════════════
const MAX_LOGS = 300;

const ACTION_LABELS: Readonly<Record<string, string>> = {
  create:            '🆕 Create',
  edit:              '✏️ Edit',
  delete:            '🗑️ Delete',
  tiebreaker:        '⏱️ Tiebreaker',
  billiards_match:   '🎱 Billiards',
  tug_of_war_match:  '🛡️ Tug of War',
  lineracers_match:  '🏎️ Line Racers',
};

// ═══════════════════════════════════════
// Pure helpers — outside component
// ═══════════════════════════════════════
function formatAction(action?: string): string {
  if (!action) return '—';
  return ACTION_LABELS[action.toLowerCase()] ?? action;
}

function formatTimestamp(
  ts?: { toDate: () => Date }
): string {
  if (!ts) return '—';
  try {
    return ts.toDate().toLocaleString();
  } catch {
    return '—';
  }
}

// ═══════════════════════════════════════
// Component
// ═══════════════════════════════════════
export default function AuditLog() {
  const { showToast, showSpinner, hideSpinner } = useUI();
  const [logs, setLogs]         = useState<AuditEntry[]>([]);
  const [loading, setLoading]   = useState(true);
  const [filterJudge, setFilterJudge] = useState('');
  const [filterComp, setFilterComp]   = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  const [, startTransition] = useTransition();

  // ═══════════════════════════════════════
  // Real-time listener
  // ═══════════════════════════════════════
  useEffect(() => {
    const q = query(
      collection(db, 'auditLog'),
      orderBy('timestamp', 'desc'),
      limit(MAX_LOGS)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const data: AuditEntry[] = snapshot.docs.map(
          (docSnap) => ({
            id: docSnap.id,
            ...docSnap.data(),
          } as AuditEntry)
        );
        setLogs(data);
        setLoading(false);
      },
      (error) => {
        console.error('[AuditLog] Snapshot error:', error);
        showToast('Error loading audit logs.', 'error');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [showToast]);

  // ═══════════════════════════════════════
  // Filtered logs — memoized
  // ═══════════════════════════════════════
  const filteredLogs = useMemo(() => {
    const judgeQ = filterJudge.toLowerCase().trim();
    const compQ  = filterComp.toLowerCase().trim();

    if (!judgeQ && !compQ) return logs;

    return logs.filter((log) => {
      const matchJudge = judgeQ
        ? (log.judgeName ?? '').toLowerCase().includes(judgeQ)
        : true;
      const matchComp = compQ
        ? (log.competition ?? '').toLowerCase().includes(compQ)
        : true;
      return matchJudge && matchComp;
    });
  }, [logs, filterJudge, filterComp]);

  // ═══════════════════════════════════════
  // Clear all logs
  // ═══════════════════════════════════════
  const handleClearAuditLog = useCallback(async () => {
    showSpinner();
    try {
      const snapshot = await getDocs(collection(db, 'auditLog'));
      await Promise.all(
        snapshot.docs.map((docSnap) => deleteDoc(docSnap.ref))
      );
      showToast('Audit log cleared successfully.', 'success');
    } catch (err) {
      handleFirestoreError(err, 'AuditLog:clear', showToast);
    } finally {
      hideSpinner();
      setShowConfirm(false);
    }
  }, [showToast, showSpinner, hideSpinner]);

  // ═══════════════════════════════════════
  // Filter handlers — useTransition for non-urgent
  // ═══════════════════════════════════════
  const handleFilterJudgeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value;
      startTransition(() => setFilterJudge(val));
    },
    []
  );

  const handleFilterCompChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value;
      startTransition(() => setFilterComp(val));
    },
    []
  );

  // ═══════════════════════════════════════
  // Render
  // ═══════════════════════════════════════
  return (
    <section className="admin-section section-active">
      <div
        className="card-header-flex"
        style={{ marginBottom: 24 }}
      >
        <h1 className="page-title" style={{ marginBottom: 0 }}>
          📝 Audit Log
        </h1>
        <button
          className="btn btn-sm btn-outline-danger"
          onClick={() => setShowConfirm(true)}
        >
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

      {/* Filters */}
      <div className="card">
        <div className="filter-group">
          <div className="form-group">
            <label htmlFor="filter-judge">Filter by Judge</label>
            <input
              id="filter-judge"
              type="text"
              placeholder="Type judge name..."
              value={filterJudge}
              onChange={handleFilterJudgeChange}
            />
          </div>
          <div className="form-group">
            <label htmlFor="filter-comp">
              Filter by Competition
            </label>
            <input
              id="filter-comp"
              type="text"
              placeholder="Type competition name..."
              value={filterComp}
              onChange={handleFilterCompChange}
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card">
        <p className="text-muted" style={{ marginBottom: 12 }}>
          Showing{' '}
          <strong>{filteredLogs.length}</strong> /{' '}
          <strong>{logs.length}</strong> entries
        </p>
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
                    <div className="spinner-ring small" />
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="cell-empty">
                    No matching entries found.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <AuditRow key={log.id} log={log} />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════
// AuditRow — memoized
// ═══════════════════════════════════════
const AuditRow = memo(function AuditRow({
  log,
}: {
  log: AuditEntry;
}) {
  return (
    <tr>
      <td>{log.judgeName ?? '—'}</td>
      <td>{log.competition ?? '—'}</td>
      <td>{log.category ?? '—'}</td>
      <td>{log.teamName ?? '—'}</td>
      <td>{formatAction(log.action)}</td>
      <td>{log.oldScore != null ? log.oldScore : '—'}</td>
      <td>{log.newScore != null ? log.newScore : '—'}</td>
      <td className="cell-timestamp">
        {formatTimestamp(log.timestamp)}
      </td>
    </tr>
  );
});