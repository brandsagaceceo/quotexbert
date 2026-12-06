"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useAuth } from "@/lib/hooks/useAuth";

interface Notification {
  id: string;
  type: string;
  payload: any;
  relatedId?: string | null;
  relatedType?: string | null;
  read: boolean;
  createdAt: string;
}

type NotificationFilter = "all" | "unread" | "messages" | "jobs";

export default function NotificationBell() {
  const { authUser } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>("all");
  const audioContextRef = useRef<AudioContext | null>(null);
  const prevUnreadCountRef = useRef<number | null>(null); // null = first fetch
  const bellRef = useRef<HTMLButtonElement>(null);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});

  // Initialize AudioContext and resume it on first user interaction (browser autoplay policy)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const resumeAudio = () => {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      if (audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume();
      }
    };
    document.addEventListener('click', resumeAudio, { once: true });
    document.addEventListener('keydown', resumeAudio, { once: true });
    return () => {
      document.removeEventListener('click', resumeAudio);
      document.removeEventListener('keydown', resumeAudio);
    };
  }, []);

  const playNotificationSound = () => {
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      const ctx = audioContextRef.current;
      if (ctx.state === 'suspended') ctx.resume();

      // Two-tone chime: high then slightly lower
      const playTone = (freq: number, startTime: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0, startTime);
        gain.gain.linearRampToValueAtTime(0.25, startTime + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
        osc.start(startTime);
        osc.stop(startTime + duration);
      };

      const now = ctx.currentTime;
      playTone(880, now, 0.25);
      playTone(660, now + 0.2, 0.3);
    } catch {
      // Ignore sound errors - non-critical
    }
  };

  useEffect(() => {
    if (!authUser?.id) return;

    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000);

    // Sync badge when mark-all-read fires from notifications page
    const handleAllRead = () => {
      setUnreadCount(0);
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    };
    window.addEventListener('notifications:allRead', handleAllRead);

    return () => {
      clearInterval(interval);
      window.removeEventListener('notifications:allRead', handleAllRead);
    };
  }, [authUser?.id]);

  const fetchNotifications = async () => {
    if (!authUser?.id) return;

    try {
      const response = await fetch(`/api/notifications?userId=${authUser.id}`);
      if (response.ok) {
        const data = await response.json();
        const newUnreadCount: number = data.unreadCount || 0;

        // Play sound when new notifications arrive (not on the very first fetch)
        if (prevUnreadCountRef.current !== null && newUnreadCount > prevUnreadCountRef.current) {
          playNotificationSound();
        }
        prevUnreadCountRef.current = newUnreadCount;

        setNotifications(data.notifications || []);
        setUnreadCount(newUnreadCount);
      }
    } catch (error) {
      console.error("Error fetching notifications:", error);
    }
  };

  const markAsRead = async (notificationId: string) => {
    if (!authUser?.id) return;

    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId, userId: authUser.id }),
      });

      if (response.ok) {
        setNotifications((prev) =>
          prev.map((notification) =>
            notification.id === notificationId ? { ...notification, read: true } : notification
          )
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    } catch (error) {
      console.error("Error marking notification as read:", error);
    }
  };

  const markAllAsRead = async () => {
    if (!authUser?.id) return;

    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAllAsRead: true, userId: authUser.id }),
      });

      if (response.ok) {
        setNotifications((prev) => prev.map((notification) => ({ ...notification, read: true })));
        setUnreadCount(0);
        window.dispatchEvent(new CustomEvent('notifications:allRead'));
      }
    } catch (error) {
      console.error("Error marking all notifications as read:", error);
    }
  };

  const getNotificationIcon = (type: string, payload?: any) => {
    switch (type) {
      case "JOB_CLAIMED":
        return "🎉";
      case "NEW_MESSAGE":
        return "💬";
      case "SUBSCRIPTION_PAYMENT_RECEIPT":
        return "💰";
      case "PAYMENT_FAILED":
        return "❌";
      case "LEAD_MATCHED": {
        // Show urgency emoji based on when the job was created
        const createdAt = payload?.createdAt;
        if (createdAt) {
          const minsAgo = (Date.now() - new Date(createdAt).getTime()) / 60000;
          if (minsAgo < 30) return "🔥"; // hot
          if (minsAgo < 360) return "🟡"; // active
        }
        return "🔧";
      }
      case "WELCOME":
        return "👋";
      case "quote_revision_requested":
        return "🔄";
      case "quote_received":
        return "📋";
      case "quote_accepted":
        return "✅";
      case "quote_rejected":
        return "❌";
      default:
        return "📢";
    }
  };

  const getNotificationTitle = (notification: Notification) => {
    const { type, payload } = notification;
    switch (type) {
      case "JOB_CLAIMED":
        return `Job Claimed: ${payload?.title || "Your Project"}`;
      case "NEW_MESSAGE":
        return `New Message from ${payload?.senderName || "User"}`;
      case "SUBSCRIPTION_PAYMENT_RECEIPT":
        return "Subscription payment confirmed";
      case "PAYMENT_FAILED":
        return "Payment Failed";
      case "LEAD_MATCHED":
        return `New Lead: ${payload?.title || "Home Project"}`;
      case "WELCOME":
        return "Welcome to QuoteXbert!";
      case "quote_revision_requested":
        return `Changes Requested: ${payload?.quoteTitle || "Your Quote"}`;
      case "quote_received":
        return `New Quote: ${payload?.quoteTitle || "Review Your Quote"}`;
      case "quote_accepted":
        return `Quote Accepted: ${payload?.quoteTitle || "Your Quote"}`;
      case "quote_rejected":
        return `Quote Rejected: ${payload?.quoteTitle || "Your Quote"}`;
      default:
        return "Notification";
    }
  };

  const getNotificationMessage = (notification: Notification) => {
    const { type, payload } = notification;
    switch (type) {
      case "JOB_CLAIMED":
        return `${payload?.contractorName || "A contractor"} has claimed your job.`;
      case "NEW_MESSAGE":
        return payload?.message || "You have a new message.";
      case "SUBSCRIPTION_PAYMENT_RECEIPT":
        return "Your QuoteXbert contractor subscription billing was confirmed.";
      case "PAYMENT_FAILED":
        return "There was an issue processing your payment.";
      case "LEAD_MATCHED": {
        const parts: string[] = [];
        if (payload?.city && payload.city !== 'Not specified') parts.push(payload.city);
        if (payload?.budget) parts.push(payload.budget);
        if (payload?.createdAt) {
          const minsAgo = Math.round((Date.now() - new Date(payload.createdAt).getTime()) / 60000);
          if (minsAgo < 60) parts.push(`${minsAgo}m ago`);
        }
        return parts.length > 0 ? parts.join(' · ') : `New lead in ${payload?.city || 'your area'}.`;
      }
      case "WELCOME":
        return "Thanks for joining! Complete your profile to get started.";
      case "quote_revision_requested":
        return payload?.note
          ? `"${String(payload.note).substring(0, 100)}"`
          : "The homeowner requested changes on your quote.";
      case "quote_received":
        return "A new quote has been sent to you — tap to review and accept.";
      case "quote_accepted":
        return "Your quote was accepted by the homeowner.";
      case "quote_rejected":
        return "Your quote was not selected by the homeowner.";
      default:
        return "You have a new notification.";
    }
  };

  const getNotificationActionUrl = (notification: Notification) => {
    const payload = notification.payload || {};
    const normalizedType = notification.type.toLowerCase();

    // LEAD_MATCHED always routes to the job board with a highlight, regardless of other payload keys
    if (notification.type === 'LEAD_MATCHED') {
      const highlightId = payload.leadId || payload.jobId;
      return highlightId
        ? `/contractor/jobs?highlight=${highlightId}`
        : '/contractor/jobs';
    }

    if (normalizedType === 'quote_received' && notification.relatedId) {
      return `/homeowner/quotes?quoteId=${encodeURIComponent(notification.relatedId)}`;
    }
    if (
      ['quote_accepted', 'quote_rejected', 'quote_revision_requested'].includes(normalizedType) &&
      notification.relatedId
    ) {
      return `/contractor/quotes?quoteId=${encodeURIComponent(notification.relatedId)}`;
    }

    // A lead can have multiple contractors sharing one Thread — leadId/threadId
    // alone doesn't say WHICH contractor this notification is about. Prefer an
    // explicit payload.contractorId (quote/job-accepted alerts), falling back to
    // payload.fromUserId (NEW_MESSAGE alerts already carry the sender's id).
    const contractorSuffix = (payload.contractorId || payload.fromUserId)
      ? `&contractorId=${payload.contractorId || payload.fromUserId}`
      : '';

    if (payload.threadId) return `/messages?threadId=${payload.threadId}${contractorSuffix}`;
    if (payload.conversationId) return `/messages?conversationId=${payload.conversationId}${contractorSuffix}`;
    if (payload.leadId) return `/messages?leadId=${payload.leadId}${contractorSuffix}`;

    if (payload.jobId) {
      return `/messages`;
    }

    if (notification.relatedType === "conversation" && notification.relatedId) {
      return `/messages?conversationId=${notification.relatedId}`;
    }

    if (notification.relatedType === "job" && notification.relatedId) {
      if (notification.type === 'LEAD_MATCHED') return `/contractor/jobs?highlight=${notification.relatedId}`;
      return `/messages`;
    }

    return "/notifications";
  };

  const getCategory = (notification: Notification): "messages" | "jobs" | "other" => {
    const type = notification.type.toUpperCase();
    if (type.includes("MESSAGE")) return "messages";
    if (type.includes("JOB") || type.includes("LEAD") || type.includes("QUOTE")) return "jobs";
    return "other";
  };

  const filteredNotifications = useMemo(() => {
    if (activeFilter === "all") return notifications;
    if (activeFilter === "unread") return notifications.filter((notification) => !notification.read);
    return notifications.filter((notification) => getCategory(notification) === activeFilter);
  }, [notifications, activeFilter]);

  const groupedNotifications = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setDate(todayStart.getDate() - 1);

    const groups: Record<"Today" | "Yesterday" | "Earlier", Notification[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };

    filteredNotifications.forEach((notification) => {
      const notificationDate = new Date(notification.createdAt);

      if (notificationDate >= todayStart) groups.Today.push(notification);
      else if (notificationDate >= yesterdayStart) groups.Yesterday.push(notification);
      else groups.Earlier.push(notification);
    });

    return groups;
  }, [filteredNotifications]);

  const handleNotificationClick = async (notification: Notification) => {
    if (!notification.read) {
      await markAsRead(notification.id);
    }

    const targetUrl = getNotificationActionUrl(notification);
    setIsOpen(false);
    window.location.href = targetUrl;
  };

  if (!authUser) return null;

  return (
    <div className="relative">
      <button
        ref={bellRef}
        onClick={() => {
          if (!isOpen && bellRef.current) {
            const rect = bellRef.current.getBoundingClientRect();
            const dropdownWidth = 384; // w-96
            // Align right edge of dropdown to right edge of button, but clamp to viewport
            let right = window.innerWidth - rect.right;
            if (right < 8) right = 8;
            // On very small screens, use left-aligned instead
            const left = rect.left + window.scrollX;
            const useLeft = rect.right - dropdownWidth < 8;
            const topPos = rect.bottom + 8;
            // Reserve space for bottom nav (64px) + safe area (~20px) so popup never runs off screen
            const maxH = Math.max(200, window.innerHeight - topPos - 84);
            setDropdownStyle({
              position: 'fixed',
              top: topPos,
              ...(useLeft ? { left: Math.max(8, left) } : { right }),
              width: Math.min(dropdownWidth, window.innerWidth - 16),
              maxHeight: maxH,
            });
          }
          setIsOpen(!isOpen);
        }}
        aria-label={isOpen ? "Close notifications" : "Open notifications"}
        aria-expanded={isOpen}
        className="relative p-2.5 text-gray-700 hover:text-brand hover:bg-rose-50 rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-brand"
      >
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>

        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 bg-brand text-white text-xs rounded-full min-w-[20px] h-5 flex items-center justify-center font-bold px-1.5 shadow-md">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          style={dropdownStyle}
          className="bg-white rounded-2xl shadow-2xl border border-gray-100 z-[9999] overflow-hidden flex flex-col"
        >
          <div className="px-5 py-4 bg-rose-50 flex justify-between items-center gap-2">
            <h3 className="text-lg font-bold text-gray-900">Notifications</h3>
            <div className="flex items-center gap-1 flex-shrink-0">
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  className="text-sm text-brand hover:text-brand-dark font-semibold hover:bg-white px-3 py-1 rounded-lg transition-colors"
                >
                  Mark all read
                </button>
              )}
              <button
                onClick={() => setIsOpen(false)}
                className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-white rounded-lg transition-all text-xl font-bold"
                aria-label="Close notifications"
              >
                ×
              </button>
            </div>
          </div>

          <div className="px-3 py-3 bg-white flex flex-wrap gap-2">
            {([
              { key: "all", label: "All" },
              { key: "unread", label: "Unread" },
              { key: "messages", label: "Messages" },
              { key: "jobs", label: "Jobs" },
            ] as { key: NotificationFilter; label: string }[]).map((filter) => (
              <button
                key={filter.key}
                onClick={() => setActiveFilter(filter.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  activeFilter === filter.key
                    ? "bg-brand text-white shadow-md"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto min-h-0">
            {filteredNotifications.length === 0 ? (
              <div className="p-8 text-center text-gray-500">
                <svg className="w-12 h-12 mx-auto mb-3 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {activeFilter === 'all' ? (
                  <>
                    <p className="font-medium text-gray-700">All caught up!</p>
                    <p className="text-xs text-gray-400 mt-1">No notifications right now</p>
                  </>
                ) : (
                  <>
                    <p className="font-medium text-gray-700">No {activeFilter} notifications</p>
                    <button onClick={() => setActiveFilter('all')} className="text-xs text-brand hover:underline mt-2 font-medium">View all</button>
                  </>
                )}
              </div>
            ) : (
              (["Today", "Yesterday", "Earlier"] as const).map((groupName) => {
                const groupItems = groupedNotifications[groupName];
                if (groupItems.length === 0) return null;

                return (
                  <div key={groupName}>
                    <div className="px-4 py-2 bg-gray-50 text-[11px] font-extrabold uppercase tracking-wider text-gray-700">
                      {groupName}
                    </div>
                    {groupItems.map((notification) => (
                      <div
                        key={notification.id}
                        className={`p-4 hover:bg-rose-50 cursor-pointer transition-colors border-b border-gray-50 last:border-0 ${
                          !notification.read ? "bg-rose-50/50" : "bg-white"
                        }`}
                        onClick={() => handleNotificationClick(notification)}
                      >
                        <div className="flex items-start space-x-3">
                          <div className="text-2xl flex-shrink-0">{getNotificationIcon(notification.type, notification.payload)}</div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <p className={`text-sm font-medium ${!notification.read ? "text-gray-900" : "text-gray-600"}`}>
                                {getNotificationTitle(notification)}
                              </p>
                              {!notification.read && <div className="w-2 h-2 bg-red-500 rounded-full flex-shrink-0 ml-2"></div>}
                            </div>
                            <p className="text-sm text-gray-500 mt-1">{getNotificationMessage(notification)}</p>
                            <p className="text-xs text-gray-400 mt-1">
                              {new Date(notification.createdAt).toLocaleDateString("en-US", {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })
            )}
          </div>

          {notifications.length > 0 && (
            <div className="px-4 py-3 bg-gray-50">
              <button
                onClick={() => {
                  setIsOpen(false);
                  window.location.href = "/notifications";
                }}
                className="w-full text-center text-sm text-brand hover:text-white hover:bg-brand font-bold py-2 rounded-lg transition-colors"
              >
                View all notifications →
              </button>
            </div>
          )}
        </div>
      )}

      {isOpen && <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />}
    </div>
  );
}
