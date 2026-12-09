export function startVisiblePolling(callback: () => void, intervalMs: number) {
  let interval: ReturnType<typeof setInterval> | undefined;

  const start = () => {
    if (interval !== undefined) return;
    interval = setInterval(() => {
      if (document.visibilityState === "visible") callback();
    }, intervalMs);
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      if (interval === undefined) {
        callback();
        start();
      }
    } else if (interval !== undefined) {
      clearInterval(interval);
      interval = undefined;
    }
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  if (document.visibilityState === "visible") start();

  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (interval !== undefined) clearInterval(interval);
  };
}
