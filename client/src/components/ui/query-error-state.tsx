import { AlertTriangle, Lock, RefreshCw } from 'lucide-react';
import { Button } from './button';
import { ApiClientError } from '@/lib/api';

interface QueryErrorStateProps {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}

/**
 * Distinguishes 403 unauthorized responses from recoverable API failures
 * without exposing raw stack traces or sensitive server internals.
 */
export function QueryErrorState({ error, onRetry, title }: QueryErrorStateProps) {
  const isForbidden = error instanceof ApiClientError && error.status === 403;
  const message =
    error instanceof ApiClientError
      ? error.message
      : 'Unable to load this section right now. Please try again.';

  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <div
        className={`flex h-10 w-10 items-center justify-center rounded-full ${
          isForbidden
            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
        }`}
      >
        {isForbidden ? <Lock className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
      </div>
      <div className="space-y-1 max-w-md">
        <div className="text-sm font-semibold text-text-primary">
          {title ?? (isForbidden ? 'Access Restricted' : 'Failed to load data')}
        </div>
        <p className="text-xs text-text-secondary">{message}</p>
      </div>
      {!isForbidden && onRetry && (
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </div>
  );
}
