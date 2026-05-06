import { useEffect } from 'react';
import { useUI } from '../context/UIContext';

/**
 * Locks body scroll when `isLocked` is true.
 * Automatically unlocks on unmount or when `isLocked` becomes false.
 */
export function useScrollLock(isLocked: boolean) {
  const { lockScroll, unlockScroll } = useUI();

  useEffect(() => {
    if (isLocked) {
      lockScroll();
      return () => unlockScroll();
    }
  }, [isLocked, lockScroll, unlockScroll]);
}