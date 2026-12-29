import { useEffect, useState } from "react";
import TableRegion from "../components/TableRegion";
import StatusBadge from "../components/StatusBadge";
import "./AdminRefinements.css";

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
    <div className="admin-page-heading">
      <div><h1>Dashboard</h1><p>Overview of cinema operations</p></div>
      <div className="admin-actions">
        <button type="button" onClick={reload}>Refresh</button>
        <button type="button" className="admin-primary" onClick={() => onNavigate?.("movies")}>Add movie</button>
      </div>
    </div>
    {!current && <p role="status">Loading dashboard…</p>}
    {current?.error && <p role="alert">{current.error}</p>}
    {current?.data && <DashboardContent data={current.data} onNavigate={onNavigate} />}
  </section>;
}

function DashboardContent({ data, onNavigate }) {
  const { metrics, showtimes, halls, recentBookings } = data;
  return <>
    <p>Reporting date: {data.date} (Cairo)</p>
    <dl className="admin-metrics">
      <div><dt>Total bookings</dt><dd>{metrics.totalBookings}</dd></div>
      <div><dt>Today’s audience</dt><dd>{metrics.audience}</dd></div>
      <div><dt>Occupancy rate</dt><dd>{metrics.occupancy}%</dd></div>
      <div><dt>Today’s revenue</dt><dd>{money.format(Number(metrics.revenue))}</dd></div>
    </dl>
    <div className="admin-dashboard-grid">
    <section className="admin-panel">
    <div className="admin-panel-heading"><h2>Today's Showtimes</h2>
      <button type="button" onClick={() => onNavigate?.("showtimes")}>View schedule</button>
    </div>
    {!showtimes.length ? <p>No showtimes today.</p> : <TableRegion label="Today's showtimes"><table><thead><tr>
      <th scope="col">Movie</th><th scope="col">Hall</th><th scope="col">Time</th><th scope="col">Status</th><th scope="col">Seats</th><th scope="col">Occupancy</th>
    </tr></thead><tbody>{showtimes.map(s => <tr key={s.id}>
      <td>{s.movie}</td><td>{s.hall}</td><td>{time.format(new Date(s.startTime))}</td><td><StatusBadge status={s.status} /></td><td>{s.status === "CANCELLED" ? "—" : `${s.booked}/${s.capacity}`}</td>
      <td>{s.status === "CANCELLED" ? "—" : <><progress value={s.occupancy} max="100" aria-label={s.hall + " occupancy"} /> {s.occupancy}%</>}</td>
    </tr>)}</tbody></table></TableRegion>}
    </section>
    <section className="admin-panel">
    <h2>Occupancy by Hall</h2>
    <p><strong>{metrics.occupancy}% overall</strong> · {metrics.booked}/{metrics.capacity} seats</p>
    {!halls.length ? <p>No hall occupancy data today.</p> : <ul>{halls.map(h => <li key={h.id}>{h.name}: <progress value={h.occupancy} max="100" aria-label={h.name + " occupancy"} /> {h.occupancy}% ({h.booked}/{h.capacity})</li>)}</ul>}
    </section>
    <section className="admin-panel">
    <div className="admin-panel-heading"><h2>Recent Bookings</h2>
      <button type="button" onClick={() => onNavigate?.("bookings")}>View bookings</button>
    </div>
    {!recentBookings.length ? <p>No bookings yet.</p> : <TableRegion label="Recent bookings"><table><thead><tr>
      {["Booking ID", "Customer", "Movie", "Showtime", "Seats", "Total", "Status"].map(label => <th scope="col" key={label}>{label}</th>)}
    </tr></thead><tbody>{recentBookings.map(b => <tr key={b.id}>
      <td><span className="table-reference" title={b.id}>{b.id}</span></td><td>{b.customer}</td><td>{b.movie}</td><td>{time.format(new Date(b.startTime))}</td><td>{b.seats || "—"}</td><td className="table-amount">{money.format(Number(b.total))}</td><td><StatusBadge status={b.status} /></td>
    </tr>)}</tbody></table></TableRegion>}
    </section>
    <section className="admin-panel">
    <h2>Quick Actions</h2>
    <ul className="admin-quick-actions">{actions.map(([target, label]) => <li key={target}><button type="button" disabled={!onNavigate} onClick={() => onNavigate?.(target)}>{label}</button></li>)}</ul>
    </section>
    </div>
  </>;
}
