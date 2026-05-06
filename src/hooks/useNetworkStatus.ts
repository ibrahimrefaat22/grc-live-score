import { useMemo } from 'react';
import { doc, collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { sanitizeId } from '../constants/competitions';

interface AuditData {
  judgeName: string;
  judgeId: string;
  competition: string;
  category: string;
  teamName: string;
  oldScore?: number | null;
  newScore?: number | null;
  action: string;
  mission?: number | string;
  tab?: string;
  winnerName?: string;
}

export function useScoreData(competition: string, category: string) {
  const compId = useMemo(() => sanitizeId(competition), [competition]);
  const catId = useMemo(() => sanitizeId(category), [category]);

  const getTeamRef = (teamId: string) =>
    doc(db, 'scores', compId, 'categories', catId, 'teams', teamId);

  const getMissionRef = (teamId: string, missionId: string) =>
    doc(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions', missionId);

  const getMissionsCollection = (teamId: string) =>
    collection(db, 'scores', compId, 'categories', catId, 'teams', teamId, 'missions');

  const getTeamsCollection = () =>
    collection(db, 'scores', compId, 'categories', catId, 'teams');

  const logAudit = (data: AuditData) =>
    addDoc(collection(db, 'auditLog'), {
      ...data,
      timestamp: serverTimestamp(),
    });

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