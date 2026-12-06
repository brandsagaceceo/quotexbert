export interface InboxThreadUnreadCount {
  unreadCount?: number | null;
}

export function countUnreadMessages(
  threads: readonly InboxThreadUnreadCount[],
): number {
  return threads.reduce((total, thread) => {
    const unreadCount = thread.unreadCount;
    return (
      total +
      (typeof unreadCount === "number" &&
      Number.isFinite(unreadCount) &&
      unreadCount > 0
        ? unreadCount
        : 0)
    );
  }, 0);
}
