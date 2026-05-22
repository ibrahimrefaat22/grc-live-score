import { useCallback } from 'react';
import {
  setDoc,
  deleteDoc,
  getDocs,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { useScoreData } from './useScoreData';
import { handleFirestoreError } from '../lib/errorHandler';
import { useUI } from '../context/UIContext';
import type { UserProfile } from '../types/competition';

interface MissionRecord {
  id: string;
  data: Record<string, unknown>;
}

interface SaveMatchParams {
  matchId: string;
  matchData: Record<string, unknown>;
  team1Id: string;
  team2Id: string;
  team1Name: string;
  team2Name: string;
  calculator: (missions: MissionRecord[]) => number;
  auditAction: string;
  onSuccess?: () => void;
}

interface DeleteMatchParams {
  matchId: string;
  team1Id: string;
  team2Id: string;
  calculator: (missions: MissionRecord[]) => number;
  onSuccess?: () => void;
}

/**
 * Centralized hook for match-based competitions
 * (Billiards, Tug of War, Line Racers)
 */
export function useMatchScoring(
  competition: string,
  category: string,
  judge: UserProfile
) {
  const {
    compId,
    catId,
    getMissionRef,
    getMissionsCollection,
    getTeamRef,
    logAudit,
  } = useScoreData(competition, category);

  const { showToast, showSpinner, hideSpinner } = useUI();

  const saveMatchToBothTeams = useCallback(
    async (
      matchId: string,
      team1Id: string,
      team2Id: string,
      matchData: Record<string, unknown>
    ): Promise<void> => {
      await Promise.all([
        setDoc(getMissionRef(team1Id, matchId), matchData),
        setDoc(getMissionRef(team2Id, matchId), matchData),
      ]);
    },
    [getMissionRef]
  );

  const deleteMatchFromBothTeams = useCallback(
    async (
      matchId: string,
      team1Id: string,
      team2Id: string
    ): Promise<void> => {
      await Promise.all([
        deleteDoc(getMissionRef(team1Id, matchId)),
        deleteDoc(getMissionRef(team2Id, matchId)),
      ]);
    },
    [getMissionRef]
  );

  const recalculateTeamTotal = useCallback(
    async (
      teamId: string,
      calculator: (missions: MissionRecord[]) => number
    ): Promise<void> => {
      const snapshot = await getDocs(getMissionsCollection(teamId));

      const missions: MissionRecord[] = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));

      const total = calculator(missions);

      await updateDoc(getTeamRef(teamId), {
        score: total,
        lastUpdated: serverTimestamp(),
        updatedBy: judge.name,
      });
    },
    [getMissionsCollection, getTeamRef, judge.name]
  );

  const saveMatch = useCallback(
    async (params: SaveMatchParams): Promise<boolean> => {
      showSpinner();

      try {
        const fullData = {
          ...params.matchData,
          judgeId: judge.uid,
          judgeName: judge.name,
          timestamp: serverTimestamp(),
          localTime: Date.now(),
        };

        await saveMatchToBothTeams(
          params.matchId,
          params.team1Id,
          params.team2Id,
          fullData
        );

        await Promise.all([
          recalculateTeamTotal(params.team1Id, params.calculator),
          recalculateTeamTotal(params.team2Id, params.calculator),
        ]);

        await logAudit({
          judgeName: judge.name,
          judgeId: judge.uid,
          competition,
          category,
          teamName: `${params.team1Name} vs ${params.team2Name}`,
          action: params.auditAction,
        });

        showToast('Match saved successfully.', 'success');
        params.onSuccess?.();
        return true;
      } catch (err) {
        handleFirestoreError(err, 'useMatchScoring:saveMatch', showToast);
        return false;
      } finally {
        hideSpinner();
      }
    },
    [
      category,
      competition,
      judge.name,
      judge.uid,
      logAudit,
      recalculateTeamTotal,
      saveMatchToBothTeams,
      showSpinner,
      hideSpinner,
      showToast,
    ]
  );

  const deleteMatch = useCallback(
    async (params: DeleteMatchParams): Promise<boolean> => {
      showSpinner();

      try {
        await deleteMatchFromBothTeams(
          params.matchId,
          params.team1Id,
          params.team2Id
        );

        await Promise.all([
          recalculateTeamTotal(params.team1Id, params.calculator),
          recalculateTeamTotal(params.team2Id, params.calculator),
        ]);

        showToast('Match deleted successfully.', 'success');
        params.onSuccess?.();
        return true;
      } catch (err) {
        handleFirestoreError(err, 'useMatchScoring:deleteMatch', showToast);
        return false;
      } finally {
        hideSpinner();
      }
    },
    [
      deleteMatchFromBothTeams,
      recalculateTeamTotal,
      showSpinner,
      hideSpinner,
      showToast,
    ]
  );

  return {
    compId,
    catId,
    saveMatch,
    deleteMatch,
    recalculateTeamTotal,
    saveMatchToBothTeams,
    deleteMatchFromBothTeams,
    logAudit,
  };
}