import { useState } from "react";

export default function AdminLayout({ user, pages, path, onNavigate, onLogout, children }) {
  const [expanded, setExpanded] = useState(false);

  function follow(event, destination) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    setExpanded(false);
    onNavigate(destination);
  }

  return (
    <div className="admin-layout">
      <a className="admin-skip" href="#admin-content">Skip to content</a>
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/" onClick={(event) => follow(event, "/")}>
          <img src="/cnc-favicon.png" alt="" width="42" height="42" />
          <span>Cairo National Cinema<small>Admin panel</small></span>
        </a>
        <button type="button" className="admin-menu-toggle" aria-expanded={expanded}
          aria-controls="admin-navigation" onClick={() => setExpanded((value) => !value)}>Menu</button>
        <nav id="admin-navigation" aria-label="Admin navigation" data-expanded={expanded}>
          {pages.map(({ to, label }) => (
            <a key={to} href={to} aria-current={path === to ? "page" : undefined}
              onClick={(event) => follow(event, to)}>{label}</a>
          ))}
        </nav>
      </aside>
      <div className="admin-workspace">
        <header className="admin-topbar">
          <a href="/" onClick={(event) => follow(event, "/")}>Customer site</a>
          <div className="admin-identity"><strong>{user.name}</strong><small>{user.role === "ADMIN" ? "Administrator" : "Staff"}</small></div>
          <button type="button" onClick={onLogout}>Log out</button>
        </header>
        <main id="admin-content" tabIndex={-1} className="admin-content">{children}</main>
      </div>
    </div>
  );
}
