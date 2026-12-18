import { useEffect, useState } from "react";
import TableRegion from "../components/TableRegion";
import StatusBadge from "../components/StatusBadge";

const roles = ["CUSTOMER", "STAFF", "ADMIN"];

async function requestUsers(token, suffix, options) {
  const response = await fetch("/api/admin/users" + suffix, {
    ...options,
    headers: { Authorization: "Bearer " + token, ...options?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Could not manage users.");
  return data;
}

export default function AdminUserManagement({ token }) {
  if (!token) return <p>Sign in with an admin account to manage users.</p>;
  return <UserManagement key={token} token={token} />;
}

function UserManagement({ token }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1 });
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    requestUsers(token, "?" + new URLSearchParams(query), { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ query, reload, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ query, reload, error: error.message });
      });
    return () => controller.abort();
  }, [token, query, reload]);

  const current = result?.query === query && result.reload === reload ? result : null;
  const data = current?.data;

  function applySearch(event) {
    event.preventDefault();
    setMessage("");
    setQuery({ search, page: 1 });
  }

  return (
    <section>
      <h1>User Management</h1>
      <form onSubmit={applySearch}>
        <fieldset disabled={Boolean(editing)}>
          <label>
            Search by name or email
            <input type="search" value={search} maxLength={254} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <button type="submit">Search</button>
          <button type="button" onClick={() => {
            setSearch("");
            setMessage("");
            setQuery({ search: "", page: 1 });
          }}>Clear search</button>
        </fieldset>
      </form>

      {!current && <p role="status">Loading users…</p>}
      {current?.error && (
        <>
          <p role="alert">{current.error}</p>
          <button type="button" onClick={() => setReload((count) => count + 1)}>Retry</button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {data && (
        <>
          {data.users.length ? (
            <TableRegion label="Users"><table>
              <thead><tr>
                {["Name", "Email", "Role", "Status", "Actions"].map((column) => (
                  <th scope="col" key={column}>{column}</th>
                ))}
              </tr></thead>
              <tbody>
                {data.users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.name}</td>
                    <td>{user.email}</td>
                    <td>{user.role}</td>
                    <td><StatusBadge status={user.isActive ? "Active" : "Inactive"} /></td>
                    <td>{user.id === data.currentUserId ? "Your account" : (
                      <button type="button" disabled={Boolean(editing)} onClick={() => {
                        setEditing(user);
                        setMessage("");
                      }}>Edit access for {user.name}</button>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table></TableRegion>
          ) : <p>No matching users.</p>}
          <nav className="admin-pagination" aria-label="User pages">
            <button type="button" disabled={Boolean(editing) || data.page <= 1}
              onClick={() => setQuery({ ...query, page: data.page - 1 })}>Previous</button>
            <span>Page {data.page} of {Math.max(1, Math.ceil(data.total / data.pageSize))}</span>
            <button type="button" disabled={Boolean(editing) || data.page * data.pageSize >= data.total}
              onClick={() => setQuery({ ...query, page: data.page + 1 })}>Next</button>
          </nav>
        </>
      )}
      {editing && (
        <EditAccess
          key={editing.id}
          user={editing}
          token={token}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setMessage("User access updated.");
            setReload((count) => count + 1);
          }}
        />
      )}
    </section>
  );
}

function EditAccess({ user, token, onCancel, onSaved }) {
  const [role, setRole] = useState(user.role);
  const [isActive, setIsActive] = useState(user.isActive);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event) {
    event.preventDefault();
    const changes = {};
    if (role !== user.role) changes.role = role;
    if (isActive !== user.isActive) changes.isActive = isActive;
    setSaving(true);
    setError("");

    try {
      await requestUsers(token, "/" + encodeURIComponent(user.id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      onSaved();
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save}>
      <fieldset disabled={saving}>
        <legend>Edit access for {user.name} ({user.email})</legend>
        <label>
          Role
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            {roles.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
          Active account
        </label>
        <button type="submit" disabled={role === user.role && isActive === user.isActive}>
          {saving ? "Saving…" : "Save changes"}
        </button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
