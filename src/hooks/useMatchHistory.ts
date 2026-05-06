import { useState, useCallback } from 'react';
import { getDocs } from 'firebase/firestore';
import { useScoreData } from './useScoreData';
import type { TeamData } from '../types/competition';

export function useMatchHistory(
  competition: string,
  category: string,
  prefix: string
) {
  const [history, setHistory] = useState<any[]>([]);
  const { getMissionsCollection } = useScoreData(competition, category);

  const loadHistory = useCallback(async (teams: TeamData[]) => {
    const matchMap: Record<string, any> = {};
    try {
      await Promise.all(
        teams.map(async (team) => {
          const mSnap = await getDocs(getMissionsCollection(team.id));
          mSnap.forEach(d => {
            if (d.id.startsWith(prefix)) {
              matchMap[d.id] = d.data();
            }
          });
        })
      );
    } catch (err) {
      console.error('History error:', err);
    }
    setHistory(
      Object.values(matchMap).sort((a, b) => (b.localTime || 0) - (a.localTime || 0))
    );
  }, [competition, category, prefix]);

  return { history, loadHistory };
}