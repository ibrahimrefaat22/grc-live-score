import { useEffect, useRef } from 'react';
import { useUI } from '../context/UIContext';

/**
 * Locks body scroll when `isLocked` is true.
 * Uses refs to avoid unnecessary effect re-runs.
 */
export function useScrollLock(isLocked: boolean): void {
  const { lockScroll, unlockScroll } = useUI();

  const lockRef = useRef(lockScroll);
  const unlockRef = useRef(unlockScroll);

  useEffect(() => {
    lockRef.current = lockScroll;
    unlockRef.current = unlockScroll;
  }, [lockScroll, unlockScroll]);

  useEffect(() => {
    if (!isLocked) return;

    lockRef.current();

    return () => {
      unlockRef.current();
    };
  }, [isLocked]);
}