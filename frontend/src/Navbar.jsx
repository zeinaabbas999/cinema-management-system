const pages = [
  ["/", "Home"],
  ["/movies", "Movies"],
  ["/snacks", "Snacks & Drinks"],
];

export function NavLink({ to, onNavigate, ...props }) {
  function follow(event) {
    if (!onNavigate || event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    onNavigate(to);
  }

  return <a href={to} onClick={follow} {...props} />;
}

export default function Navbar({
  user = null, path = "/", onNavigate, onLoginClick, onSignupClick, onLogout,
}) {
  return (
    <header className="customer-header">
      <nav className="customer-navbar" aria-label="Main navigation">
        <NavLink to="/" className="cinema-brand" onNavigate={onNavigate}>
          <img src="/cnc-favicon.png" alt="" width="40" height="40" />
          <span>Cairo National<br />Cinema</span>
        </NavLink>
        <div className="customer-nav-links">
          {pages.map(([to, text]) => (
            <NavLink key={to} to={to} onNavigate={onNavigate}
              aria-current={path === to || path.startsWith(to + "/") ? "page" : undefined}>
              {text}
            </NavLink>
          ))}
        </div>
        <div className="customer-nav-actions">
          {user ? (
            <>
              {["ADMIN", "STAFF"].includes(user.role) && <NavLink to="/admin" onNavigate={onNavigate}>Admin panel</NavLink>}
              {user.role === "CUSTOMER" && <NavLink to="/account" onNavigate={onNavigate}
                aria-current={path === "/account" ? "page" : undefined}>Account</NavLink>}
              <button type="button" className="nav-secondary" onClick={onLogout}>Log out</button>
            </>
          ) : (
            <>
              <button type="button" className="nav-secondary" onClick={onSignupClick}>Sign up</button>
              <button type="button" onClick={onLoginClick}>Sign in</button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
