"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import Link from "next/link";

interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  payload: Record<string, any> | null;
  read: boolean;
  relatedId: string | null;
  relatedType: string | null;
  createdAt: string;
}

type NotificationFilter = "all" | "unread" | "messages" | "jobs";

type NotificationPreferences = {
  notifyJobEmail: boolean;
  notifyJobInApp: boolean;
  notifyMessageEmail: boolean;
  notifyMessageInApp: boolean;
  notifyMarketingEmail: boolean;
};

export default function NotificationsPage() {
  const { authUser, isSignedIn } = useAuth();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>("all");

  // Notification preferences
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);

  const unreadCount = useMemo(
    () => notifications.filter((notification) => !notification.read).length,
    [notifications]
  );

  const getCategory = (notification: AppNotification): "messages" | "jobs" | "other" => {
    const type = notification.type.toUpperCase();

    if (type.includes("MESSAGE")) {
      return "messages";
    }

    if (type.includes("JOB") || type.includes("LEAD") || type.includes("QUOTE")) {
      return "jobs";
    }

    return "other";
  };

  const filteredNotifications = useMemo(() => {
    if (activeFilter === "all") {
      return notifications;
    }

    if (activeFilter === "unread") {
      return notifications.filter((notification) => !notification.read);
    }

    return notifications.filter((notification) => getCategory(notification) === activeFilter);
  }, [notifications, activeFilter]);

  const groupedNotifications = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setDate(todayStart.getDate() - 1);

    const groups: Record<"Today" | "Yesterday" | "Earlier", AppNotification[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };

    filteredNotifications.forEach((notification) => {
      const notificationDate = new Date(notification.createdAt);

      if (notificationDate >= todayStart) {
        groups.Today.push(notification);
      } else if (notificationDate >= yesterdayStart) {
        groups.Yesterday.push(notification);
      } else {
        groups.Earlier.push(notification);
      }
    });

    return groups;
  }, [filteredNotifications]);

  useEffect(() => {
    if (isSignedIn && authUser?.id) {
      fetchNotifications();
      fetchPrefs();

      // Poll every 30s for new notifications
      const interval = setInterval(fetchNotifications, 30000);

      // Refetch when the user returns to this tab
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') fetchNotifications();
      };
      document.addEventListener('visibilitychange', handleVisibility);

      return () => {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', handleVisibility);
      };
    } else {
      setLoading(false);
    }
  }, [isSignedIn, authUser?.id]);

  const fetchPrefs = async () => {
    if (!authUser?.id) return;
    setPrefsError(null);
    try {
      const res = await fetch(`/api/notifications/settings?userId=${encodeURIComponent(authUser.id)}`);
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to load notification preferences.");
      }
      setPrefs(data);
    } catch (error) {
      console.error("Error fetching notification preferences:", error);
      setPrefsError("Could not load notification preferences. Please try again.");
    }
  };

  const updatePref = async (key: keyof NotificationPreferences, value: boolean) => {
    if (!authUser?.id || !prefs || savingPrefs) return;
    const previousPrefs = prefs;
    setSavingPrefs(true);
    setPrefsSaved(false);
    setPrefsError(null);
    setPrefs((prev) => (prev ? { ...prev, [key]: value } : prev));
    try {
      const response = await fetch("/api/notifications/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: authUser.id, [key]: value }),
      });
      const data = await response.json();
      if (!response.ok || data.error) {
        throw new Error(data.error || "Failed to save notification preferences.");
      }
      setPrefs(data);
      setPrefsSaved(true);
      setTimeout(() => setPrefsSaved(false), 2000);
    } catch (error) {
      console.error("Error updating notification preference:", error);
      setPrefs(previousPrefs);
      setPrefsError("Could not save your notification preferences. Please try again.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const fetchNotifications = async () => {
    if (!authUser?.id) return;

    try {
      setLoading(true);
      const response = await fetch(`/api/notifications?userId=${authUser.id}`);
      if (!response.ok) {
        return;
      }

      const data = await response.json();
      setNotifications(data.notifications || []);
    } catch (error) {
      console.error("Error fetching notifications:", error);
    } finally {
      setLoading(false);
    }
  };

  const markOneAsRead = async (notificationId: string) => {
    if (!authUser?.id) return;

    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: authUser.id, notificationId }),
      });

      if (!response.ok) return;

      setNotifications((prev) =>
        prev.map((notification) =>
          notification.id === notificationId
            ? { ...notification, read: true }
            : notification
        )
      );
    } catch (error) {
      console.error("Error marking notification as read:", error);
    }
  };

  const markAllAsRead = async () => {
    if (!authUser?.id) return;

    try {
      setMarkingAll(true);
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: authUser.id, markAllAsRead: true }),
      });

      if (!response.ok) return;

      setNotifications((prev) => prev.map((notification) => ({ ...notification, read: true })));
      // Dispatch event so MobileBottomNav badge clears immediately
      window.dispatchEvent(new CustomEvent('notifications:allRead'));
    } catch (error) {
      console.error("Error marking all notifications as read:", error);
    } finally {
      setMarkingAll(false);
    }
  };

  const getTargetUrl = (notification: AppNotification) => {
    const payload = notification.payload || {};
    // A lead can have multiple contractors sharing one Thread — leadId/threadId
    // alone doesn't say WHICH contractor this notification is about. Prefer an
    // explicit payload.contractorId (quote/job-accepted alerts), falling back to
    // payload.fromUserId (NEW_MESSAGE alerts already carry the sender's id).
    const contractorSuffix = (payload.contractorId || payload.fromUserId)
      ? `&contractorId=${payload.contractorId || payload.fromUserId}`
      : '';

    if (payload.threadId) {
      return `/messages?threadId=${payload.threadId}${contractorSuffix}`;
    }

    if (payload.conversationId) {
      return `/messages?conversationId=${payload.conversationId}${contractorSuffix}`;
    }

    if (payload.leadId) {
      return `/messages?leadId=${payload.leadId}${contractorSuffix}`;
    }

    // Contractors: job match notification goes to contractor jobs board
    // Homeowners: job-related notifications go to messages (where the thread was created)
    if (payload.jobId) {
      const isLead = notification.type === 'LEAD_MATCHED';
      return isLead ? `/contractor/jobs?highlight=${payload.jobId}` : `/messages`;
    }

    if (notification.relatedType === "conversation" && notification.relatedId) {
      return `/messages?conversationId=${notification.relatedId}`;
    }

    // LEAD_MATCHED = contractor job alert → contractor board
    // JOB_ACCEPTED for homeowner → messages (no thread id in older records)
    if (notification.relatedType === "job" && notification.relatedId) {
      if (notification.type === 'LEAD_MATCHED') return `/contractor/jobs?highlight=${notification.relatedId}`;
      return `/messages`;
    }

    return "/notifications";
  };

  if (!isSignedIn) {
    return (
      <div className="min-h-[calc(100vh-140px)] flex items-center justify-center px-4">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900">Sign in required</h1>
          <p className="text-gray-600 mt-2 mb-6">Please sign in to view your notifications.</p>
          <Link
            href="/sign-in"
            className="inline-block bg-brand text-white px-5 py-2.5 rounded-xl font-semibold"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-140px)] bg-slate-50 md:pb-8" style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom, 0px))' }}>
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Alerts</h1>
            <p className="text-gray-600 mt-1">Your notifications and alert preferences.</p>
          </div>
          {unreadCount > 0 && (
            <button
              onClick={markAllAsRead}
              disabled={markingAll}
              className="bg-white border border-gray-300 text-gray-800 px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-60"
            >
              {markingAll ? "Marking..." : "Mark all read"}
            </button>
          )}
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {([
            { key: "all", label: "All" },
            { key: "unread", label: "Unread" },
            { key: "messages", label: "Messages" },
            { key: "jobs", label: "Jobs" },
          ] as { key: NotificationFilter; label: string }[]).map((filter) => (
            <button
              key={filter.key}
              onClick={() => setActiveFilter(filter.key)}
              className={`px-3 py-1.5 rounded-lg text-sm font-semibold border transition-colors ${
                activeFilter === filter.key
                  ? "bg-brand text-white border-brand"
                  : "bg-white text-gray-700 border-gray-300 hover:border-gray-400"
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <div>
          {loading ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Loading notifications...</div>
          ) : filteredNotifications.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
              <div className="text-4xl mb-3">🔔</div>
              <p className="font-semibold text-gray-900 mb-1">
                {activeFilter === 'unread' ? 'All caught up!' : 'No notifications yet'}
              </p>
              <p className="text-sm text-gray-500 max-w-sm mx-auto">
                {activeFilter === 'unread'
                  ? 'No unread alerts at the moment.'
                  : authUser?.role === 'homeowner'
                  ? "When a contractor accepts your job or sends you a message, you'll see it here."
                  : "When new matching homeowner jobs are posted, you'll see them here instantly. Keep your email alerts on for first pick."}
              </p>
              {authUser?.role === 'contractor' && activeFilter === 'all' && (
                <button
                  onClick={() => document.getElementById('alert-settings')?.scrollIntoView({ behavior: 'smooth' })}
                  className="inline-block mt-4 text-sm text-rose-700 font-semibold hover:underline"
                >
                  Manage alert preferences ↓
                </button>
              )}
              {authUser?.role === 'homeowner' && activeFilter === 'all' && (
                <Link
                  href="/create-lead"
                  className="inline-block mt-4 px-4 py-2 bg-brand text-white text-sm font-semibold rounded-lg hover:bg-brand-dark transition-all shadow-sm"
                >
                  Post a Job
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {(["Today", "Yesterday", "Earlier"] as const).map((groupName) => {
                const groupItems = groupedNotifications[groupName];
                if (groupItems.length === 0) {
                  return null;
                }

                return (
                  <div key={groupName}>
                    <div className="px-1 pb-1 text-xs font-bold uppercase tracking-wide text-gray-500">
                      {groupName}
                    </div>
                    <ul className="space-y-2">
                      {groupItems.map((notification) => (
                        <li
                          key={notification.id}
                          className={`rounded-xl border shadow-sm overflow-hidden ${!notification.read ? "border-rose-200 bg-rose-50" : "border-gray-200 bg-white"}`}
                        >
                          <Link
                            href={getTargetUrl(notification)}
                            onClick={() => {
                              if (!notification.read) {
                                markOneAsRead(notification.id);
                              }
                            }}
                            className="block px-5 py-4"
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div>
                                <p className="font-semibold text-gray-900">{notification.title}</p>
                                <p className="text-sm text-gray-700 mt-1">{notification.message}</p>
                                <p className="text-xs text-gray-500 mt-2">
                                  {new Date(notification.createdAt).toLocaleString()}
                                </p>
                              </div>

                              {!notification.read && (
                                <span className="inline-flex mt-1 h-2.5 w-2.5 rounded-full bg-rose-600" />
                              )}
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Alert Preferences — inside the same centered container */}
        <div id="alert-settings" className="mt-8">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-gray-900">Notification Preferences</h2>
            <span className={`text-xs font-medium transition-opacity ${savingPrefs ? 'text-gray-400 opacity-100' : prefsSaved ? 'text-green-600 opacity-100' : 'opacity-0'}`}>
              {savingPrefs ? 'Saving…' : 'Saved ✓'}
            </span>
          </div>
          {prefsError && (
            <p role="alert" className="mb-3 text-sm text-red-700">
              {prefsError}
            </p>
          )}
          {!prefs ? (
            <div className="bg-white rounded-xl border border-gray-200 p-4 text-sm text-gray-500">
              {prefsError ? (
                <button onClick={fetchPrefs} className="font-semibold text-rose-700 hover:underline">
                  Try again
                </button>
              ) : (
                "Loading preferences…"
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {authUser?.role === 'contractor' && (
                <div className="bg-white rounded-xl border border-gray-200 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-3">Job Alerts</p>
                  <div className="space-y-3">
                    <PrefRow label="Email me new matching jobs" checked={prefs.notifyJobEmail} onChange={(v) => updatePref('notifyJobEmail', v)} disabled={savingPrefs} />
                    <PrefRow label="Show in-app job alerts" checked={prefs.notifyJobInApp} onChange={(v) => updatePref('notifyJobInApp', v)} disabled={savingPrefs} />
                  </div>
                </div>
              )}
              <div className="bg-white rounded-xl border border-gray-200 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-3">Message Alerts</p>
                <div className="space-y-3">
                  <PrefRow label="Email me new messages" checked={prefs.notifyMessageEmail} onChange={(v) => updatePref('notifyMessageEmail', v)} disabled={savingPrefs} />
                  <PrefRow label="Show in-app message alerts" checked={prefs.notifyMessageInApp} onChange={(v) => updatePref('notifyMessageInApp', v)} disabled={savingPrefs} />
                </div>
              </div>
              <div className="bg-white rounded-xl border border-gray-200 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-2">Marketing</p>
                <PrefRow label="Platform tips &amp; updates (email)" checked={prefs.notifyMarketingEmail} onChange={(v) => updatePref('notifyMarketingEmail', v)} disabled={savingPrefs} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PrefRow({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-gray-700">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        disabled={disabled}
        className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
          checked ? 'bg-brand' : 'bg-gray-200'
        } disabled:cursor-not-allowed disabled:opacity-60`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}
