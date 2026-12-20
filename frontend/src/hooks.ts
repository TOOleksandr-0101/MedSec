import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "./api";
export function useResource<T>(path: string, interval?: number) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setLoading(true);
    setData(null);
    setError(null);
    async function load() {
      try {
        const result = await request<T>(path, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setData(result);
          setError(null);
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setData(null);
          setError(failure);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          if (interval) timer = setTimeout(load, interval);
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, revision, interval]);
  return {
    data,
    loading,
    error,
    refresh: useCallback(() => setRevision((value) => value + 1), []),
  };
}
/** Each screen owns a cancellation boundary. No result may outlive its session or role. */
export function useOperation() {
  const controller = useRef(new AbortController());
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    controller.current = new AbortController();
    return () => controller.current.abort();
  }, []);
  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await action(controller.current.signal);
    } catch (failure) {
      if (
        !controller.current.signal.aborted &&
        !(failure instanceof Error && failure.name === "AbortError")
      )
        setError(failure);
    } finally {
      busyRef.current = false;
      if (!controller.current.signal.aborted) setBusy(false);
    }
  }
  return { busy, error, run, signal: controller.current.signal };
}
