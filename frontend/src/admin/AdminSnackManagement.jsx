import { useCallback, useEffect, useRef, useState } from "react";
import TableRegion from "../components/TableRegion";
import StatusBadge from "../components/StatusBadge";
import { useDialog } from "../components/dialogContext";

const EMPTY_FORM = {
  name: "",
  description: "",
  imageUrl: "",
  price: "",
  stockQuantity: "0",
  isAvailable: true,
};

const API_URL = "/api/admin/snacks";

const ORDER_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "COLLECTED",
  "CANCELLED",
];

export default function AdminSnackManagement({ token }) {
  const showDialog = useDialog();
  const [snacks, setSnacks] = useState([]);
  const [orders, setOrders] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const editorInput = useRef(null);
  const imageInput = useRef(null);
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

  const loadData = useCallback(async (signal) => {
    if (!token) {
      setError("You must be logged in as an admin.");
      setLoading(false);
      return;
    }

    try {
      setError("");

      const [snackData, orderData] = await Promise.all([
        apiRequest(API_URL, { signal }),
        apiRequest(`${API_URL}/orders`, { signal }),
      ]);

      if (signal?.aborted) return;
      setSnacks(snackData.snacks);
      setOrders(orderData.orders);
    } catch (err) {
      if (!signal?.aborted) setError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [apiRequest, token]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => loadData(controller.signal), 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadData]);

  function handleChange(event) {
    const { name, value, type, checked } = event.target;

    setForm((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setImageFile(null);
    if (imageInput.current) imageInput.current.value = "";
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (
      !form.name.trim() ||
      form.price === "" ||
      !Number.isFinite(Number(form.price)) ||
      Number(form.price) < 0 ||
      !Number.isInteger(Number(form.stockQuantity)) ||
      Number(form.stockQuantity) < 0
    ) {
      setError("Enter a valid name, price, and stock quantity.");
      return;
    }

    const snackData = {
      ...form,
      name: form.name.trim(),
      price: Number(form.price),
      stockQuantity: Number(form.stockQuantity),
    };

    try {
      setSaving(true);

      if (imageFile) {
        const body = new FormData();
        body.append("image", imageFile);
        const response = await fetch(`${API_URL}/upload-image`, {
          method: "POST", headers: { Authorization: `Bearer ${token}` }, body,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || "Could not upload the snack image.");
        snackData.imageUrl = data.imageUrl;
        setForm(current => ({ ...current, imageUrl: data.imageUrl }));
        setImageFile(null);
        if (imageInput.current) imageInput.current.value = "";
      }

      if (editingId) {
        await apiRequest(`${API_URL}/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(snackData),
        });

        setMessage("Snack updated successfully.");
      } else {
        await apiRequest(API_URL, {
          method: "POST",
          body: JSON.stringify(snackData),
        });

        setMessage("Snack added successfully.");
      }

      resetForm();
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function handleEdit(snack) {
    editorInput.current?.focus();
    setEditingId(snack.id);
    setImageFile(null);
    if (imageInput.current) imageInput.current.value = "";

    setForm({
      name: snack.name ?? "",
      description: snack.description ?? "",
      imageUrl: snack.imageUrl ?? "",
      price: String(snack.price ?? ""),
      stockQuantity: String(snack.stockQuantity ?? 0),
      isAvailable: snack.isAvailable,
    });

    setError("");
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDelete(snack) {
    if (!await showDialog({ title: "Delete snack?", message: `Delete ${snack.name}? This cannot be undone.`, confirmLabel: "Delete snack" })) {
      return;
    }

    try {
      setError("");
      setMessage("");

      await apiRequest(`${API_URL}/${snack.id}`, {
        method: "DELETE",
      });

      setMessage("Snack deleted successfully.");
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleOrderStatus(orderId, status) {
    try {
      setError("");
      setMessage("");

      await apiRequest(`${API_URL}/orders/${orderId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });

      setMessage("Order status updated successfully.");
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) {
    return <p>Loading snack management...</p>;
  }

  return (
    <section className="admin-catalog-management">
      <header className="admin-page-heading">
        <div><h1>Snack Management</h1><p>Manage the menu, stock, and snack orders.</p></div>
      </header>

      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      <section>
        <h2>{editingId ? "Edit Snack" : "Add New Snack"}</h2>

        <form className="admin-editor-grid" onSubmit={handleSubmit}>
          <div className="admin-editor-field admin-editor-field-wide">
            <label htmlFor="name">Snack Name *</label>
            <input
              id="name"
              ref={editorInput}
              name="name"
              value={form.name}
              onChange={handleChange}
              required
            />
          </div>
          <div className="admin-editor-field admin-editor-field-wide">
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              name="description"
              value={form.description}
              onChange={handleChange}
            />
          </div>
          <div className="admin-editor-field admin-editor-field-wide">
            <label htmlFor="snackImage">Snack image</label>
            <input id="snackImage" ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif"
              disabled={saving} onChange={event => setImageFile(event.target.files?.[0] ?? null)} />
            {form.imageUrl && !imageFile && <img src={form.imageUrl} alt="Current snack image" width="80" />}
          </div>
          <div className="admin-editor-field admin-editor-field-wide">
            <label htmlFor="imageUrl">Image URL (optional)</label>
            <input
              id="imageUrl"
              name="imageUrl"
              type="text"
              value={form.imageUrl}
              onChange={handleChange}
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="price">Price *</label>
            <input
              id="price"
              name="price"
              type="number"
              min="0"
              step="0.01"
              value={form.price}
              onChange={handleChange}
              required
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="stockQuantity">Stock Quantity *</label>
            <input
              id="stockQuantity"
              name="stockQuantity"
              type="number"
              min="0"
              step="1"
              value={form.stockQuantity}
              onChange={handleChange}
              required
            />
          </div>
          <div className="admin-editor-field admin-editor-field-wide">
            <label>
              <input
                name="isAvailable"
                type="checkbox"
                checked={form.isAvailable}
                onChange={handleChange}
              />
              Available for ordering
            </label>
          </div>
          <div className="admin-editor-actions">
            <button type="submit" disabled={saving}>
              {saving ? "Saving..." : editingId ? "Save Changes" : "Add Snack"}
            </button>

            {editingId && (
              <button type="button" onClick={resetForm} disabled={saving}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      </section>

      <div className="admin-catalog-lists">
        <section>
          <h2>All Snacks ({snacks.length})</h2>

          {snacks.length === 0 ? (
            <p>No snacks found. Add your first snack above.</p>
          ) : (
            <TableRegion label="Snack inventory"><table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Price</th>
                  <th>Stock</th>
                  <th>Availability</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {snacks.map((snack) => (
                  <tr key={snack.id}>
                    <td>{snack.name}</td>
                    <td className="table-amount">{Number(snack.price).toFixed(2)}</td>
                    <td>{snack.stockQuantity}</td>
                    <td><StatusBadge status={snack.isAvailable ? "Available" : "Unavailable"} /></td>
                    <td><div className="admin-row-actions">
                      <button type="button" onClick={() => handleEdit(snack)}>
                        Edit
                      </button>

                      <button type="button" className="admin-danger" onClick={() => handleDelete(snack)}>
                        Delete
                      </button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table></TableRegion>
          )}
        </section>

        <section>
          <h2>Snack Orders ({orders.length})</h2>

          {orders.length === 0 ? (
            <p>No snack orders found.</p>
          ) : (
            <TableRegion label="Snack orders"><table>
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Update Status</th>
                </tr>
              </thead>

              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td><span className="table-reference" title={order.id}>{order.id}</span></td>
                    <td>
                      {order.items
                        .map((item) => `${item.snack.name} x ${item.quantity}`)
                        .join(", ")}
                    </td>
                    <td>{Number(order.totalAmount).toFixed(2)}</td>
                    <td><StatusBadge status={order.status} /></td>
                    <td>
                      <select
                        value={order.status}
                        onChange={(event) =>
                          handleOrderStatus(order.id, event.target.value)
                        }
                      >
                        {ORDER_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status.replaceAll("_", " ")}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></TableRegion>
          )}
        </section>
      </div>
    </section>
  );
}
