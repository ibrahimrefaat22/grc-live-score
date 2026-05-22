import { useState, useCallback, useRef, useEffect } from 'react';
import { getDocs } from 'firebase/firestore';
import { useScoreData } from './useScoreData';
import type { TeamData } from '../types/competition';

export function useMatchHistory<T extends { localTime?: number }>(
  competition: string,
  category: string,
  prefix: string
) {
  const [history, setHistory] = useState<T[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const { getMissionsCollection } = useScoreData(competition, category);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  const loadHistory = useCallback(async (teams: TeamData[]) => {
    const currentRequest = ++requestIdRef.current;
    if (mountedRef.current) setIsLoading(true);

    const matchMap = new Map<string, T>();

    const results = await Promise.allSettled(
      teams.map(async (team) => {
        const snapshot = await getDocs(getMissionsCollection(team.id));
        snapshot.forEach((docSnap) => {
          if (docSnap.id.startsWith(prefix)) {
            matchMap.set(docSnap.id, docSnap.data() as T);
          }
        });
      })
    );

    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        console.error(`[useMatchHistory:${prefix}] Team ${i} failed:`, result.reason);
      }
    });

    if (!mountedRef.current || currentRequest !== requestIdRef.current) return;

    setHistory(
      Array.from(matchMap.values()).sort((a, b) => (b.localTime || 0) - (a.localTime || 0))
    );
    setIsLoading(false);
  }, [getMissionsCollection, prefix]);

  const clearHistory = useCallback(() => setHistory([]), []);

  return { history, isLoading, loadHistory, clearHistory };
}