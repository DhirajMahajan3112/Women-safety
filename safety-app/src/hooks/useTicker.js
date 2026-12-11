import { useEffect, useState } from "react";

/** Returns the elapsed seconds since `startedAt`, ticking every second. */
export default function useTicker(startedAt, running = true) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!running || !startedAt) {
      setElapsed(0);
      return undefined;
    }
    const start = new Date(startedAt).getTime();
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [startedAt, running]);

  return elapsed;
}
