import { useEffect, useState, useCallback } from "react";

export default function NotificationsSection({ apiBase = "", token = "", onOpenWaitlist }) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);

  const headers = useCallback(() => {
    const h = {};
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }, [token]);
  const loadNotifications = useCallback(async ({ signal, background = false } = {}) => {
    if (!background) setLoading(true);
    setError("");
    try {
      const res = await fetch(`${apiBase}/api/notifications`, {
        credentials: "include",
        headers: headers(),
        signal,
      });
      if (!res.ok) {
        throw new Error("Could not load notifications.");
      }
      const data = await res.json();
      if (signal?.aborted) return;
      setNotifications(data.notifications ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err.message || "Failed to load notifications.");
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [apiBase, headers]);

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function refresh(background) {
      await loadNotifications({ signal: controller.signal, background });
      if (!controller.signal.aborted) timer = setTimeout(() => refresh(true), 15000);
    }
    timer = setTimeout(() => refresh(false), 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadNotifications]);

  async function markAsRead(id) {
    setBusyId(id);
    setError("");
    try {
      const res = await fetch(`${apiBase}/api/notifications/${id}/read`, {
        method: "PATCH",
        credentials: "include",
        headers: headers(),
      });
      if (!res.ok) {
        throw new Error("Could not mark notification as read.");
      }
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      setError(err.message || "Failed to update notification.");
    } finally {
      setBusyId(null);
    }
  }

  async function markAllAsRead() {
    setMarkingAll(true);
    setError("");
    try {
      const res = await fetch(`${apiBase}/api/notifications/read-all`, {
        method: "PATCH",
        credentials: "include",
        headers: headers(),
      });
      if (!res.ok) {
        throw new Error("Could not mark all notifications as read.");
      }
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      setError(err.message || "Failed to update notifications.");
    } finally {
      setMarkingAll(false);
    }
  }

  if (loading) {
    return <p>Loading notifications...</p>;
  }

  return (
    <section>
      <div>
        <h2>
          Notifications {unreadCount > 0 ? `(${unreadCount} unread)` : ""}
        </h2>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllAsRead}
            disabled={markingAll}
          >
            {markingAll ? "Marking..." : "Mark all as read"}
          </button>
        )}
      </div>

      {error && <p role="alert">{error}</p>}

      {notifications.length === 0 ? (
        <p>You have no notifications yet.</p>
      ) : (
        <ul>
          {notifications.map((n) => (
            <li key={n.id}>
              <div>
                <strong>{n.title}</strong>
                {!n.isRead && <span> (Unread)</span>}
              </div>
              <p>{n.message}</p>
              <small>{new Date(n.createdAt).toLocaleString()}</small>
              {n.type === "WAITLIST_OFFER" && onOpenWaitlist && (
                <div>
                  <button type="button" className="nav-secondary" disabled={busyId === n.id}
                    onClick={async () => {
                      if (!n.isRead) await markAsRead(n.id);
                      onOpenWaitlist();
                    }}>View waitlist offer</button>
                </div>
              )}
              {!n.isRead && (
                <div>
                  <button
                    type="button"
                    onClick={() => markAsRead(n.id)}
                    disabled={busyId === n.id}
                  >
                    {busyId === n.id ? "Saving..." : "Mark as read"}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
