import { useMemo, useCallback } from 'react';
import {
  doc,
  collection,
  addDoc,
  serverTimestamp,
  type CollectionReference,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { sanitizeId } from '../constants/competitions';
import type { AuditData } from '../types/competition';

// ═══════════════════════════════════════
// Return type
// ═══════════════════════════════════════
export interface UseScoreDataReturn {
  compId: string;
  catId: string;
  getTeamRef: (teamId: string) => DocumentReference;
  getMissionRef: (teamId: string, missionId: string) => DocumentReference;
  getMissionsCollection: (teamId: string) => CollectionReference;
  getTeamsCollection: () => CollectionReference;
  logAudit: (data: AuditData) => Promise<void>;
}

// ═══════════════════════════════════════
// Hook
// Single source of truth for Firestore paths
// ═══════════════════════════════════════
export function useScoreData(
  competition: string,
  category: string
): UseScoreDataReturn {
  const compId = useMemo(() => sanitizeId(competition), [competition]);
  const catId = useMemo(() => sanitizeId(category), [category]);

  const getTeamRef = useCallback(
    (teamId: string): DocumentReference =>
      doc(db, 'scores', compId, 'categories', catId, 'teams', teamId),
    [compId, catId]
  );

  const getMissionRef = useCallback(
    (teamId: string, missionId: string): DocumentReference =>
      doc(
        db,
        'scores',
        compId,
        'categories',
        catId,
        'teams',
        teamId,
        'missions',
        missionId
      ),
    [compId, catId]
  );

  const getMissionsCollection = useCallback(
    (teamId: string): CollectionReference =>
      collection(
        db,
        'scores',
        compId,
        'categories',
        catId,
        'teams',
        teamId,
        'missions'
      ),
    [compId, catId]
  );

  const getTeamsCollection = useCallback(
    (): CollectionReference =>
      collection(db, 'scores', compId, 'categories', catId, 'teams'),
    [compId, catId]
  );

  const logAudit = useCallback(async (data: AuditData): Promise<void> => {
    await addDoc(collection(db, 'auditLog'), {
      ...data,
      timestamp: serverTimestamp(),
    });
  }, []);

  return {
    compId,
    catId,
    getTeamRef,
    getMissionRef,
    getMissionsCollection,
    getTeamsCollection,
    logAudit,
  };
}