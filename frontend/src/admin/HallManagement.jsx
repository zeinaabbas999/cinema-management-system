import { useCallback, useEffect, useState } from "react";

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
  const [halls, setHalls] = useState([]);
  const [hallName, setHallName] = useState("");
  const [editingHallId, setEditingHallId] = useState(null);
  const [seatForm, setSeatForm] = useState(EMPTY_SEAT_FORM);
  const [bulkForm, setBulkForm] = useState(EMPTY_BULK_FORM);
  const [selectedHallId, setSelectedHallId] = useState(null);
  const [editingSeatId, setEditingSeatId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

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
        await apiRequest(API_URL, {
          method: "POST",
          body: JSON.stringify({ name: hallName.trim() }),
        });
        setMessage("Hall created successfully.");
      }

      setHallName("");
      setEditingHallId(null);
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
    setError("");
    setMessage("");
  }

  async function handleHallStatus(hall) {
    try {
      setError("");
      setMessage("");

      await apiRequest(`${API_URL}/${hall.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !hall.isActive }),
      });

      setMessage("Hall status updated successfully.");
      await loadHalls();
    } catch (err) {
      setError(err.message);
    }
  }

  function resetSeatForm() {
    setSeatForm(EMPTY_SEAT_FORM);
    setSelectedHallId(null);
    setEditingSeatId(null);
  }

  function handleEditSeat(hall, seat) {
    setSelectedHallId(hall.id);
    setEditingSeatId(seat.id);
    setSeatForm({
      rowLabel: seat.rowLabel,
      seatNumber: String(seat.seatNumber),
      type: seat.type,
    });
    setError("");
    setMessage("");
  }

  function handleSeatFormChange(hallId, field, value) {
    if (selectedHallId !== hallId) {
      setEditingSeatId(null);
      setSeatForm(EMPTY_SEAT_FORM);
    }

    setSelectedHallId(hallId);
    setSeatForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleSeatSubmit(event) {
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
          `${API_URL}/${selectedHallId}/seats/${editingSeatId}`,
          {
            method: "PATCH",
            body: JSON.stringify(seatData),
          },
        );
        setMessage("Seat updated successfully.");
      } else {
        await apiRequest(`${API_URL}/${selectedHallId}/seats`, {
          method: "POST",
          body: JSON.stringify(seatData),
        });
        setMessage("Seat added successfully.");
      }

      resetSeatForm();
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
      await loadHalls();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleResetHallSeats(hall) {
    const confirmed = window.confirm(
      `Are you sure you want to remove all seats from "${hall.name}"? This cannot be undone.`,
    );

    if (!confirmed) return;

    try {
      setSaving(true);
      setError("");
      setMessage("");

      const data = await apiRequest(`${API_URL}/${hall.id}/seats`, {
        method: "DELETE",
      });

      setMessage(data.message);
      await loadHalls();

      if (selectedHallId === hall.id) {
        resetSeatForm();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSeatStatus(hall, seat) {
    try {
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
    }
  }

  if (loading) {
    return <p>Loading hall management...</p>;
  }

  return (
    <main>
      <h1>Hall Management</h1>
      <p>Create halls and manage their seats and seating layouts.</p>

      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      <section>
        <h2>{editingHallId ? "Edit Hall" : "Create New Hall"}</h2>

        <form onSubmit={handleHallSubmit}>
          <label htmlFor="hallName">Hall Name *</label>
          <input
            id="hallName"
            value={hallName}
            onChange={(event) => setHallName(event.target.value)}
            required
          />

          <button type="submit" disabled={saving}>
            {saving
              ? "Saving..."
              : editingHallId
                ? "Save Changes"
                : "Create Hall"}
          </button>

          {editingHallId && (
            <button
              type="button"
              onClick={() => {
                setHallName("");
                setEditingHallId(null);
              }}
              disabled={saving}
            >
              Cancel
            </button>
          )}
        </form>
      </section>

      <section>
        <h2>All Halls ({halls.length})</h2>

        {halls.length === 0 ? (
          <p>No halls found. Create your first hall above.</p>
        ) : (
          halls.map((hall) => {
            const rows = hall.seats.reduce((groups, seat) => {
              if (!groups[seat.rowLabel]) {
                groups[seat.rowLabel] = [];
              }

              groups[seat.rowLabel].push(seat);
              return groups;
            }, {});

            return (
              <section key={hall.id}>
                <h3>{hall.name}</h3>

                <p>Status: {hall.isActive ? "Active" : "Inactive"}</p>
                <p>Total seats: {hall.seats.length}</p>

                <button
                  type="button"
                  onClick={() => handleEditHall(hall)}
                  disabled={saving}
                >
                  Rename Hall
                </button>

                <button
                  type="button"
                  onClick={() => handleHallStatus(hall)}
                  disabled={saving}
                >
                  {hall.isActive ? "Deactivate Hall" : "Activate Hall"}
                </button>

                <h4>Seating Layout</h4>

                <button
                  type="button"
                  onClick={() => handleResetHallSeats(hall)}
                  disabled={saving || hall.seats.length === 0}
                >
                  {saving ? "Resetting..." : "Reset Seats"}
                </button>

                {hall.seats.length === 0 ? (
                  <p>No seats in this hall yet.</p>
                ) : (
                  Object.keys(rows)
                    .sort()
                    .map((rowLabel) => (
                      <div key={rowLabel}>
                        <strong>Row {rowLabel}: </strong>
                        {rows[rowLabel]
                          .sort((a, b) => a.seatNumber - b.seatNumber)
                          .map((seat) => (
                            <span key={seat.id}>
                              [{seat.seatNumber}
                              {seat.isActive ? "" : " (Inactive)"}]{" "}
                            </span>
                          ))}
                      </div>
                    ))
                )}

                <h4>Bulk Add Seats</h4>

                <form
                  onSubmit={(event) => handleBulkSeatSubmit(event, hall.id)}
                >
                  <label htmlFor={`bulk-rows-${hall.id}`}>
                    Number of Rows *
                  </label>
                  <input
                    id={`bulk-rows-${hall.id}`}
                    type="number"
                    min="1"
                    max="26"
                    value={bulkForm.rows}
                    onChange={(event) =>
                      setBulkForm((current) => ({
                        ...current,
                        rows: event.target.value,
                      }))
                    }
                    required
                  />

                  <label htmlFor={`bulk-seats-${hall.id}`}>
                    Seats Per Row *
                  </label>
                  <input
                    id={`bulk-seats-${hall.id}`}
                    type="number"
                    min="1"
                    max="100"
                    value={bulkForm.seatsPerRow}
                    onChange={(event) =>
                      setBulkForm((current) => ({
                        ...current,
                        seatsPerRow: event.target.value,
                      }))
                    }
                    required
                  />

                  <label htmlFor={`bulk-type-${hall.id}`}>Seat Type</label>
                  <select
                    id={`bulk-type-${hall.id}`}
                    value={bulkForm.type}
                    onChange={(event) =>
                      setBulkForm((current) => ({
                        ...current,
                        type: event.target.value,
                      }))
                    }
                  >
                    <option value="STANDARD">Standard</option>
                    <option value="PREMIUM">Premium</option>
                    <option value="ACCESSIBLE">Accessible</option>
                  </select>

                  <button type="submit" disabled={saving}>
                    {saving ? "Generating..." : "Generate Seats"}
                  </button>
                </form>

                <h4>Manage Seats</h4>

                {hall.seats.length > 0 && (
                  <table>
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Number</th>
                        <th>Type</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>

                    <tbody>
                      {hall.seats.map((seat) => (
                        <tr key={seat.id}>
                          <td>{seat.rowLabel}</td>
                          <td>{seat.seatNumber}</td>
                          <td>{seat.type}</td>
                          <td>{seat.isActive ? "Active" : "Inactive"}</td>
                          <td>
                            <button
                              type="button"
                              onClick={() => handleEditSeat(hall, seat)}
                              disabled={saving}
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSeatStatus(hall, seat)}
                              disabled={saving}
                            >
                              {seat.isActive ? "Deactivate" : "Activate"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <h4>
                  {editingSeatId && selectedHallId === hall.id
                    ? "Edit Seat"
                    : "Add Seat"}
                </h4>

                <form onSubmit={handleSeatSubmit}>
                  <label htmlFor={`row-${hall.id}`}>Row Label *</label>
                  <input
                    id={`row-${hall.id}`}
                    value={selectedHallId === hall.id ? seatForm.rowLabel : ""}
                    onChange={(event) =>
                      handleSeatFormChange(
                        hall.id,
                        "rowLabel",
                        event.target.value,
                      )
                    }
                    required
                  />

                  <label htmlFor={`number-${hall.id}`}>Seat Number *</label>
                  <input
                    id={`number-${hall.id}`}
                    type="number"
                    min="1"
                    step="1"
                    value={
                      selectedHallId === hall.id ? seatForm.seatNumber : ""
                    }
                    onChange={(event) =>
                      handleSeatFormChange(
                        hall.id,
                        "seatNumber",
                        event.target.value,
                      )
                    }
                    required
                  />

                  <label htmlFor={`type-${hall.id}`}>Seat Type</label>
                  <select
                    id={`type-${hall.id}`}
                    value={
                      selectedHallId === hall.id ? seatForm.type : "STANDARD"
                    }
                    onChange={(event) =>
                      handleSeatFormChange(hall.id, "type", event.target.value)
                    }
                  >
                    <option value="STANDARD">Standard</option>
                    <option value="PREMIUM">Premium</option>
                    <option value="ACCESSIBLE">Accessible</option>
                  </select>

                  <button type="submit" disabled={saving}>
                    {saving
                      ? "Saving..."
                      : editingSeatId && selectedHallId === hall.id
                        ? "Save Seat Changes"
                        : "Add Seat"}
                  </button>

                  {editingSeatId && selectedHallId === hall.id && (
                    <button
                      type="button"
                      onClick={resetSeatForm}
                      disabled={saving}
                    >
                      Cancel Edit
                    </button>
                  )}
                </form>
              </section>
            );
          })
        )}
      </section>
    </main>
  );
}
