import { useEffect, useState } from "react";

const money = new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" });
const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" });
const actions = [
  ["movies", "Add movie"], ["showtimes", "Create showtime"], ["halls", "Manage halls"],
  ["snacks", "Update snacks"], ["users", "Manage users"], ["bookings", "View all bookings"],
];

export default function AdminDashboard({ token, onNavigate }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    fetch("/api/admin/dashboard", { headers: { Authorization: "Bearer " + token }, signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load dashboard.");
        if (!controller.signal.aborted) setResult({ token, attempt, data });
      })
      .catch(error => { if (!controller.signal.aborted) setResult({ token, attempt, error: error.message }); });
    return () => controller.abort();
  }, [token, attempt]);
  if (!token) return <p>Sign in with an administrator account.</p>;
  const current = result?.token === token && result.attempt === attempt ? result : null;
  const reload = () => setAttempt(a => a + 1);
  return <section>
    <h1>Dashboard</h1>
    <p>Overview of cinema operations</p>
    <button type="button" onClick={reload}>Refresh</button>
    {!current && <p role="status">Loading dashboard…</p>}
    {current?.error && <p role="alert">{current.error}</p>}
    {current?.data && <DashboardContent data={current.data} onNavigate={onNavigate} />}
  </section>;
}

function DashboardContent({ data, onNavigate }) {
  const { metrics, showtimes, halls, recentBookings } = data;
  return <>
    <p>Reporting date: {data.date} (Cairo)</p>
    <dl>
      <dt>Total bookings (all statuses, all time)</dt><dd>{metrics.totalBookings}</dd>
      <dt>Today's audience (confirmed seats)</dt><dd>{metrics.audience}</dd>
      <dt>Today's revenue (successful payments)</dt><dd>{money.format(Number(metrics.revenue))}</dd>
      <dt>Occupancy rate</dt><dd>{metrics.occupancy}% ({metrics.booked}/{metrics.capacity} seats)</dd>
    </dl>
    <h2>Today's Showtimes</h2>
    {!showtimes.length ? <p>No showtimes today.</p> : <table><thead><tr>
      <th scope="col">Movie</th><th scope="col">Hall</th><th scope="col">Time</th><th scope="col">Seats</th><th scope="col">Occupancy</th>
    </tr></thead><tbody>{showtimes.map(s => <tr key={s.id}>
      <td>{s.movie}</td><td>{s.hall}</td><td>{time.format(new Date(s.startTime))}</td><td>{s.booked}/{s.capacity}</td>
      <td><progress value={s.occupancy} max="100" aria-label={s.hall + " occupancy"} /> {s.occupancy}%</td>
    </tr>)}</tbody></table>}
    <h2>Occupancy by Hall</h2>
    {!halls.length ? <p>No hall occupancy data today.</p> : <ul>{halls.map(h => <li key={h.id}>{h.name}: <progress value={h.occupancy} max="100" aria-label={h.name + " occupancy"} /> {h.occupancy}% ({h.booked}/{h.capacity})</li>)}</ul>}
    <h2>Recent Bookings</h2>
    {!recentBookings.length ? <p>No bookings yet.</p> : <table><thead><tr>
      {["Booking ID", "Customer", "Movie", "Showtime", "Seats", "Total", "Status"].map(label => <th scope="col" key={label}>{label}</th>)}
    </tr></thead><tbody>{recentBookings.map(b => <tr key={b.id}>
      <td>{b.id}</td><td>{b.customer}</td><td>{b.movie}</td><td>{time.format(new Date(b.startTime))}</td><td>{b.seats || "—"}</td><td>{money.format(Number(b.total))}</td><td>{b.status}</td>
    </tr>)}</tbody></table>}
    <h2>Quick Actions</h2>
    <ul>{actions.map(([target, label]) => <li key={target}><button type="button" disabled={!onNavigate} onClick={() => onNavigate?.(target)}>{label}</button></li>)}</ul>
  </>;
}
