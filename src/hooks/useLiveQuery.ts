import { liveQuery } from "dexie";
import { useEffect, useState, type DependencyList } from "react";

/**
 * Minimal live-query hook backed by Dexie's `liveQuery` observable.
 * Re-runs the querier automatically whenever the tables it touches change.
 */
export function useLiveQuery<T>(
  querier: () => T | Promise<T>,
  defaultValue: T,
  deps: DependencyList = [],
): T {
  const [state, setState] = useState<T>(defaultValue);

  useEffect(() => {
    let mounted = true;
    const subscription = liveQuery(querier).subscribe({
      next: (value) => {
        if (mounted) setState(value as T);
      },
      error: (err) => {
        console.error("[useLiveQuery]", err);
      },
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return state;
}
