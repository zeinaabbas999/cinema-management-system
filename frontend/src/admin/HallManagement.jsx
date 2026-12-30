import { useCallback, useEffect, useRef, useState } from "react";
import StatusBadge from "../components/StatusBadge";
import { useDialog } from "../components/dialogContext";
import { confirmScreeningCancellation, reviewScreeningCancellation } from "./confirmScreeningCancellation";
import { createSeatGrid } from "../seat3d/auditoriumLayout";

const API_URL = "/api/admin/halls";

const EMPTY_SEAT_FORM = {
  rowLabel: "",
  seatNumber: "",
  type: "STANDARD",
};

const EMPTY_BULK_FORM = {
  rows: "4",
  seatsPerRow: "10",
  type: "STANDARD",
};

export default function HallManagement({ token }) {
  const showDialog = useDialog();
  const [halls, setHalls] = useState([]);
  const [hallName, setHallName] = useState("");
  const [editingHallId, setEditingHallId] = useState(null);
  const [seatForm, setSeatForm] = useState(EMPTY_SEAT_FORM);
  const [bulkForm, setBulkForm] = useState(EMPTY_BULK_FORM);
  const [selectedHallId, setSelectedHallId] = useState(null);
  const [hallView, setHallView] = useState("layout");
  const [showHallForm, setShowHallForm] = useState(false);
  const [seatEditor, setSeatEditor] = useState(null);
  const [rowFilter, setRowFilter] = useState("");
  const [editingSeatId, setEditingSeatId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const hallInput = useRef(null);
  const seatInput = useRef(null);

  useEffect(() => {
    if (showHallForm) hallInput.current?.focus();
  }, [showHallForm, editingHallId]);

  useEffect(() => {
    if (seatEditor) seatInput.current?.focus();
  }, [seatEditor, editingSeatId]);

  const apiRequest = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.message || "Something went wrong.");
    }

    return data;
  }, [token]);

  const loadHalls = useCallback(async (signal) => {
    if (!token) {
      setError("You must be logged in as an admin.");
      setLoading(false);
      return;
    }

    try {
      setError("");
      const data = await apiRequest(API_URL, { signal });
      if (signal?.aborted) return;
      setHalls(data.halls);
    } catch (err) {
      if (!signal?.aborted) setError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [apiRequest, token]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => loadHalls(controller.signal), 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadHalls]);

  async function handleHallSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (!hallName.trim()) {
      setError("Enter a hall name.");
      return;
    }

    try {
      setSaving(true);

      if (editingHallId) {
        await apiRequest(`${API_URL}/${editingHallId}`, {
          method: "PATCH",
          body: JSON.stringify({ name: hallName.trim() }),
        });
        setMessage("Hall updated successfully.");
      } else {
        const { hall } = await apiRequest(API_URL, {
          method: "POST",
          body: JSON.stringify({ name: hallName.trim() }),
        });
        setSelectedHallId(hall.id);
        openHallView("layout");
        setMessage("Hall created successfully.");
      }

      closeHallForm();
      await loadHalls();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function handleEditHall(hall) {
    setEditingHallId(hall.id);
    setHallName(hall.name);
    setShowHallForm(true);
    setError("");
    setMessage("");
  }

  function closeHallForm() {
    setShowHallForm(false);
    setEditingHallId(null);
    setHallName("");
  }

  function openHallView(view) {
    setHallView(view);
    resetSeatForm();
    setBulkForm(EMPTY_BULK_FORM);
    setRowFilter("");
    closeHallForm();
  }

  function chooseHall(hallId) {
    setSelectedHallId(hallId);
    openHallView("layout");
    setError("");
    setMessage("");
  }

  async function duplicateHall(hall) {
    const name = await showDialog({ title: "Duplicate hall", message: "The new hall will have a copy of the seating layout.", input: { label: "New hall name", defaultValue: `${hall.name} Copy` }, confirmLabel: "Duplicate hall" });
    if (!name?.trim()) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const data = await apiRequest(`${API_URL}/${hall.id}/duplicate`, { method: "POST", body: JSON.stringify({ name: name.trim() }) });
      await loadHalls();
      chooseHall(data.hall.id);
      setMessage("Hall duplicated successfully.");
    } catch (error) { setError(error.message); }
    finally { setSaving(false); }
  }

  async function handleHallStatus(hall) {
    try {
      setSaving(true);
      setError("");
      setMessage("");
      const confirmation = hall.isActive ? await confirmScreeningCancellation(apiRequest, showDialog, `${API_URL}/${hall.id}/cancellation-impact`, { title: `Deactivate ${hall.name}?`, action: "Deactivate hall", emptyMessage: "This hall will be unavailable for new screenings until reactivated." }) : {};
      if (!confirmation) return;

      await apiRequest(`${API_URL}/${hall.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !hall.isActive, ...confirmation }),
      });

      setMessage("Hall status updated successfully.");
      await loadHalls();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function resetSeatForm() {
    setSeatForm(EMPTY_SEAT_FORM);
    setEditingSeatId(null);
    setSeatEditor(null);
  }

  function handleEditSeat(seat) {
    setEditingSeatId(seat.id);
    setSeatEditor("single");
    setSeatForm({
      rowLabel: seat.rowLabel,
      seatNumber: String(seat.seatNumber),
      type: seat.type,
    });
    setError("");
    setMessage("");
  }

  function handleSeatFormChange(field, value) {
    setSeatForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleSeatSubmit(event, hallId) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (
      !seatForm.rowLabel.trim() ||
      !Number.isInteger(Number(seatForm.seatNumber)) ||
      Number(seatForm.seatNumber) <= 0
    ) {
      setError("Enter a valid row label and positive seat number.");
      return;
    }

    const seatData = {
      rowLabel: seatForm.rowLabel.trim(),
      seatNumber: Number(seatForm.seatNumber),
      type: seatForm.type,
    };

    try {
      setSaving(true);

      if (editingSeatId) {
        await apiRequest(
          `${API_URL}/${hallId}/seats/${editingSeatId}`,
          {
            method: "PATCH",
            body: JSON.stringify(seatData),
          },
        );
        setMessage("Seat updated successfully.");
      } else {
        await apiRequest(`${API_URL}/${hallId}/seats`, {
          method: "POST",
          body: JSON.stringify(seatData),
        });
        setMessage("Seat added successfully.");
      }

      resetSeatForm();
      setRowFilter("");
      await loadHalls();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleBulkSeatSubmit(event, hallId) {
    event.preventDefault();
    setError("");
    setMessage("");

    const rows = Number(bulkForm.rows);
    const seatsPerRow = Number(bulkForm.seatsPerRow);

    if (
      !Number.isInteger(rows) ||
      rows < 1 ||
      rows > 26 ||
      !Number.isInteger(seatsPerRow) ||
      seatsPerRow < 1 ||
      seatsPerRow > 100
    ) {
      setError("Rows must be 1-26 and seats per row must be 1-100.");
      return;
    }

    try {
      setSaving(true);

      const data = await apiRequest(`${API_URL}/${hallId}/seats/bulk`, {
        method: "POST",
        body: JSON.stringify({
          rows,
          seatsPerRow,
          type: bulkForm.type,
        }),
      });

      setMessage(data.message);
      setSeatEditor(null);
      setRowFilter("");
      await loadHalls();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleResetHallSeats(hall) {
    try {
      setSaving(true);
      setError("");
      setMessage("");

      const impact = await apiRequest(`${API_URL}/${hall.id}/seats/reset-impact`);
      const warning = impact.linkedSeats > 0
        ? `All ${impact.totalSeats} seats will be removed from the active layout. Unused seats will be deleted and seats still linked to booking history will be retained as inactive.`
        : `All ${impact.totalSeats} seats in ${hall.name} will be permanently removed.`;
      const confirmation = await reviewScreeningCancellation(showDialog, impact.screenings, { title: `Reset ${hall.name} seating?`, action: "Reset seats", emptyMessage: `${warning} This cannot be undone.`, warning, requireReason: impact.linkedSeats > 0 });
      if (!confirmation) return;

      const data = await apiRequest(`${API_URL}/${hall.id}/seats`, {
        method: "DELETE",
        body: JSON.stringify({ ...confirmation, expectedSeatCount: impact.totalSeats, expectedLinkedSeats: impact.linkedSeats }),
      });

      setMessage(data.message);
      await loadHalls();

      resetSeatForm();
      setRowFilter("");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSeatStatus(hall, seat) {
    try {
      setSaving(true);
      setError("");
      setMessage("");

      await apiRequest(`${API_URL}/${hall.id}/seats/${seat.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !seat.isActive }),
      });

      setMessage("Seat status updated successfully.");
      await loadHalls();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const hall = halls.find(({ id }) => id === selectedHallId) ?? halls[0];
  const rows = new Map();
  for (const seat of hall?.seats ?? []) {
    if (!rows.has(seat.rowLabel)) rows.set(seat.rowLabel, []);
    rows.get(seat.rowLabel).push(seat);
  }
  const visibleSeats = rowFilter ? rows.get(rowFilter) ?? [] : hall?.seats ?? [];
  const seatGrid = createSeatGrid(hall?.seats ?? []);
  const activeSeats = hall?.seats.filter((seat) => seat.isActive).length ?? 0;

  const hallForm = showHallForm && (
    <form onSubmit={handleHallSubmit}>
      <label htmlFor="hallName">{editingHallId ? "New hall name" : "Hall name"}</label>
      <input id="hallName" ref={hallInput} value={hallName} onChange={(event) => setHallName(event.target.value)} required />
      <button type="submit" disabled={saving}>
        {saving ? "Saving…" : editingHallId ? "Save name" : "Create hall"}
      </button>
      <button type="button" onClick={closeHallForm} disabled={saving}>Cancel</button>
    </form>
  );

  return (
    <section className="hall-management">
      <header className="admin-page-heading">
        <div>
          <h1>Hall Management</h1>
          <p>Manage cinema halls and their seating.</p>
        </div>
        <button type="button" className="admin-primary" disabled={saving || loading || (showHallForm && !editingHallId)}
          onClick={() => { closeHallForm(); setShowHallForm(true); }}>
          Create hall
        </button>
      </header>

      {loading && <p role="status">Loading halls…</p>}
      {error && <p className="admin-feedback" role="alert">{error}</p>}
      {message && <p className="admin-feedback" role="status">{message}</p>}
      {showHallForm && !editingHallId && hallForm}

      {!loading && !hall && <p>No halls found.</p>}
      {hall && (
        <div className="hall-workspace">
          <nav className="hall-picker" aria-label="Cinema halls">
            <h2>Halls</h2>
            <ul>
              {halls.map((item) => (
                <li key={item.id}>
                  <button type="button" className="hall-picker-button" aria-pressed={item.id === hall.id}
                    disabled={saving} onClick={() => { if (item.id !== hall.id) chooseHall(item.id); }}>
                    <strong>{item.name}</strong>
                    <small>{item.seats.length} seats{!item.isActive && " · Inactive"}</small>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <section className="hall-panel" aria-labelledby="hall-heading">
            <header className="hall-heading">
              <h2 id="hall-heading">{hall.name}</h2>
              <button type="button" disabled={saving} onClick={() => duplicateHall(hall)}>Duplicate hall</button>
              <p className="hall-heading-meta"><StatusBadge status={hall.isActive ? "Active" : "Inactive"} />
                <span>{activeSeats} of {hall.seats.length} seats active</span>
              </p>
            </header>
            <nav className="hall-views" aria-label={hall.name + " views"}>
              {[["layout", "Layout"], ["seats", "Seats"], ["settings", "Settings"]].map(([view, label]) => (
                <button key={view} type="button" aria-pressed={hallView === view} disabled={saving}
                  onClick={() => { if (hallView !== view) openHallView(view); }}>{label}</button>
              ))}
            </nav>

            {hallView === "layout" && (
              <section className="hall-view">
                <div className="admin-panel-heading">
                  <h3>Seating layout</h3>
                  <button type="button" onClick={() => openHallView("seats")}>Manage seats</button>
                </div>
                {rows.size === 0 ? <p>No seats in this hall yet.</p> : (
                  <div className="seat-map hall-seat-map">
                    <p className="seat-screen">Screen</p>
                    <div className="hall-layout-scroll" role="region" tabIndex={0} aria-label="Hall seating layout">
                      <table aria-label={hall.name + " seats by row"}><tbody>
                        {seatGrid.rows.map(({rowLabel,cells}) => (
                          <tr key={rowLabel}>
                            <th scope="row">{rowLabel}</th>
                            {cells.map(({kind,key,seat}) => kind==="aisle" ? <td key={key} className="seat-aisle" aria-hidden="true" /> :
                              !seat ? <td key={key} className="seat-gap" aria-hidden="true" /> : (
                              <td key={key}>
                                <span className="seat-chair" data-state={seat.isActive ? "available" : "unavailable"}
                                  title={seat.type + (seat.isActive ? "" : " · Inactive")}>
                                  {seat.seatNumber}{!seat.isActive && " ×"}
                                </span>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody></table>
                    </div>
                    <p className="hall-layout-key">× Inactive seat</p>
                  </div>
                )}
              </section>
            )}

            {hallView === "seats" && (
              <section className="hall-view">
                <div className="admin-panel-heading">
                  <h3>Manage seats</h3>
                  <div className="admin-actions">
                    <button type="button" className="admin-primary" disabled={saving}
                      onClick={() => { resetSeatForm(); setSeatEditor("single"); }}>Add seat</button>
                    <button type="button" disabled={saving}
                      onClick={() => { resetSeatForm(); setSeatEditor("bulk"); }}>Add seats in bulk</button>
                  </div>
                </div>

                {seatEditor === "single" && (
                  <section className="hall-seat-editor" aria-label={editingSeatId ? "Edit seat" : "Add seat"}>
                    <h4>{editingSeatId ? "Edit seat" : "Add seat"}</h4>
                    <form onSubmit={(event) => handleSeatSubmit(event, hall.id)}>
                      <label htmlFor="hall-seat-row">Row label</label>
                      <input id="hall-seat-row" ref={seatInput} value={seatForm.rowLabel}
                        onChange={(event) => handleSeatFormChange("rowLabel", event.target.value)} required />
                      <label htmlFor="hall-seat-number">Seat number</label>
                      <input id="hall-seat-number" type="number" min="1" step="1" value={seatForm.seatNumber}
                        onChange={(event) => handleSeatFormChange("seatNumber", event.target.value)} required />
                      <label htmlFor="hall-seat-type">Seat type</label>
                      <select id="hall-seat-type" value={seatForm.type}
                        onChange={(event) => handleSeatFormChange("type", event.target.value)}>
                        <option value="STANDARD">Standard</option>
                        <option value="PREMIUM">Premium</option>
                        <option value="ACCESSIBLE">Accessible</option>
                      </select>
                      <button type="submit" disabled={saving}>
                        {saving ? "Saving…" : editingSeatId ? "Save seat" : "Add seat"}
                      </button>
                      <button type="button" disabled={saving} onClick={resetSeatForm}>Cancel</button>
                    </form>
                  </section>
                )}

                {seatEditor === "bulk" && (
                  <section className="hall-seat-editor" aria-label="Add seats in bulk">
                    <h4>Add seats in bulk</h4>
                    <form onSubmit={(event) => handleBulkSeatSubmit(event, hall.id)}>
                      <label htmlFor="hall-bulk-rows">Number of rows</label>
                      <input id="hall-bulk-rows" ref={seatInput} type="number" min="1" max="26" value={bulkForm.rows}
                        onChange={(event) => setBulkForm((current) => ({ ...current, rows: event.target.value }))} required />
                      <label htmlFor="hall-bulk-count">Seats per row</label>
                      <input id="hall-bulk-count" type="number" min="1" max="100" value={bulkForm.seatsPerRow}
                        onChange={(event) => setBulkForm((current) => ({ ...current, seatsPerRow: event.target.value }))} required />
                      <label htmlFor="hall-bulk-type">Seat type</label>
                      <select id="hall-bulk-type" value={bulkForm.type}
                        onChange={(event) => setBulkForm((current) => ({ ...current, type: event.target.value }))}>
                        <option value="STANDARD">Standard</option>
                        <option value="PREMIUM">Premium</option>
                        <option value="ACCESSIBLE">Accessible</option>
                      </select>
                      <button type="submit" disabled={saving}>{saving ? "Adding…" : "Generate seats"}</button>
                      <button type="button" disabled={saving} onClick={resetSeatForm}>Cancel</button>
                    </form>
                  </section>
                )}

                {rows.size === 0 ? <p>No seats in this hall yet.</p> : (
                  <>
                    <div className="hall-row-filter">
                      <label htmlFor="hall-row-filter">Row</label>
                      <select id="hall-row-filter" value={rowFilter} onChange={(event) => setRowFilter(event.target.value)}>
                        <option value="">All rows</option>
                        {Array.from(rows.keys(), (row) => <option key={row} value={row}>Row {row}</option>)}
                      </select>
                      <span>{visibleSeats.length} seats</span>
                    </div>
                    <div className="hall-seat-inventory" role="region" tabIndex={0} aria-label="Seat inventory">
                      <table aria-label={hall.name + " seat inventory"}>
                        <thead><tr><th>Seat</th><th>Type</th><th>Status</th><th>Actions</th></tr></thead>
                        <tbody>
                          {visibleSeats.map((seat) => (
                            <tr key={seat.id}>
                              <th scope="row">{seat.rowLabel}{seat.seatNumber}</th>
                              <td>{seat.type.charAt(0) + seat.type.slice(1).toLowerCase()}</td>
                              <td><StatusBadge status={seat.isActive ? "Active" : "Inactive"} /></td>
                              <td>
                                <div className="admin-row-actions">
                                  <button type="button" onClick={() => handleEditSeat(seat)} disabled={saving}
                                    aria-label={`Edit seat ${seat.rowLabel}${seat.seatNumber}`}>Edit</button>
                                  <button type="button" onClick={() => handleSeatStatus(hall, seat)} disabled={saving}
                                    aria-label={`${seat.isActive ? "Deactivate" : "Activate"} seat ${seat.rowLabel}${seat.seatNumber}`}>
                                    {seat.isActive ? "Deactivate" : "Activate"}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            )}

            {hallView === "settings" && (
              <section className="hall-view">
                <h3>Hall settings</h3>
                <div className="hall-setting">
                  <div><h4>Hall name</h4><p>{hall.name}</p></div>
                  <button type="button" onClick={() => handleEditHall(hall)} disabled={saving || Boolean(editingHallId)}>
                    Rename hall
                  </button>
                </div>
                {editingHallId && hallForm}
                <div className="hall-setting">
                  <div><h4>Availability</h4><p>{hall.isActive ? "Active" : "Inactive"}</p></div>
                  <button type="button" onClick={() => handleHallStatus(hall)} disabled={saving}>
                    {hall.isActive ? "Deactivate hall" : "Activate hall"}
                  </button>
                </div>
                <div className="hall-setting">
                  <div><h4>Emergency seating reset</h4><p>Use only when replacing the entire seating layout. Requires confirmation and review of affected screenings.</p></div>
                  <button type="button" className="admin-danger" onClick={() => handleResetHallSeats(hall)}
                    disabled={saving || hall.seats.length === 0}>Reset seats</button>
                </div>
              </section>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
