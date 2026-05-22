import { FirebaseError } from 'firebase/app';

// ═══════════════════════════════════════
// Types
// ═══════════════════════════════════════
export type ToastFn = (
  message: string,
  type: 'error' | 'success' | 'info'
) => void;

// ═══════════════════════════════════════
// Firebase Error Code Mapping
// ═══════════════════════════════════════
const FIREBASE_ERROR_MESSAGES: Record<string, string> = {
  'permission-denied': 'You do not have permission to perform this action.',
  unavailable: 'Service temporarily unavailable. Please try again.',
  'deadline-exceeded': 'Request timed out. Check your connection.',
  'not-found': 'The requested data was not found.',
  'already-exists': 'This record already exists.',
  'resource-exhausted': 'Too many requests. Please slow down.',
  'failed-precondition':
    'Operation failed due to the current system state.',
  unauthenticated: 'You are not authenticated. Please log in again.',
  internal: 'An internal server error occurred.',
  cancelled: 'The operation was cancelled.',
  'data-loss': 'Unexpected data issue occurred. Please contact support.',
  'out-of-range': 'Value is out of the allowed range.',
  unimplemented: 'This feature is not implemented yet.',
  unknown: 'An unknown error occurred.',
  'network-request-failed': 'Network error. Please check your connection.',
};

// ═══════════════════════════════════════
// Helpers
// ═══════════════════════════════════════
function normalizeFirebaseCode(code: string): string {
  return code.includes('/') ? code.split('/')[1] : code;
}

export function getFirebaseMessage(code: string): string {
  const shortCode = normalizeFirebaseCode(code);
  return FIREBASE_ERROR_MESSAGES[shortCode] ?? `Firebase error: ${code}`;
}

export function getUnknownErrorMessage(
  err: unknown,
  fallbackMessage: string
): string {
  if (err instanceof FirebaseError) {
    return getFirebaseMessage(err.code);
  }

  if (err instanceof Error) {
    return import.meta.env.DEV ? `Error: ${err.message}` : fallbackMessage;
  }

  return fallbackMessage;
}

// ═══════════════════════════════════════
// Main error handler
// ═══════════════════════════════════════
export function handleFirestoreError(
  err: unknown,
  context: string,
  showToast: ToastFn,
  fallbackMessage = 'An unexpected error occurred. Please try again.'
): void {
  console.error(`[${context}]`, err);
  showToast(getUnknownErrorMessage(err, fallbackMessage), 'error');
}

// ═══════════════════════════════════════
// Cancellation / Abort checks
// ═══════════════════════════════════════
export function isCancelledError(err: unknown): boolean {
  if (err instanceof FirebaseError) {
    const code = normalizeFirebaseCode(err.code);
    return code === 'cancelled';
  }

  if (err instanceof DOMException) {
    return err.name === 'AbortError';
  }

  return false;
}

// ═══════════════════════════════════════
// Safe async wrapper
// ═══════════════════════════════════════
export async function safeAsync<T>(
  promise: Promise<T>
): Promise<[T, null] | [null, Error]> {
  try {
    const data = await promise;
    return [data, null];
  } catch (err) {
    return [null, err instanceof Error ? err : new Error(String(err))];
  }
}