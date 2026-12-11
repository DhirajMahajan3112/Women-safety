import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Runs an async function and exposes { data, loading, error, reload }.
 * Stale responses are discarded so fast refreshes cannot race.
 */
export default function useApi(fn, deps = [], { immediate = true, onSuccess } = {}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(immediate);
  const [error, setError] = useState(null);
  const mounted = useRef(true);
  const fnRef = useRef(fn);

  // Synced in an effect instead of during render (React 19 rule).
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (...args) => {
      setLoading(true);
      setError(null);
      try {
        const result = await fnRef.current(...args);
        if (mounted.current) {
          setData(result);
          if (onSuccess) onSuccess(result);
        }
        return result;
      } catch (e) {
        if (mounted.current) setError(e);
        return null;
      } finally {
        if (mounted.current) setLoading(false);
      }
    },
    [onSuccess]
  );

  useEffect(() => {
    if (immediate) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, loading, error, reload: run, setData };
}
