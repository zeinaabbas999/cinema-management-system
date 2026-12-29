import { useEffect, useId, useRef, useState } from "react";
import "./Navbar.css";

export function NavLink({ to, onNavigate, ...props }) {
  function follow(event) {
    if (!onNavigate || event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    onNavigate(to);
  }

  return <a href={to} onClick={follow} {...props} />;
}

function MovieNavigation({ path, onNavigate }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapper = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!open) return;
    function closeOutside(event) { if (!wrapper.current?.contains(event.target)) setOpen(false); }
    function closeOnEscape(event) { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function follow(to) { setOpen(false); onNavigate(to); }
  const active = path === "/movies" || path.startsWith("/movies/");
  return <div ref={wrapper} className="movie-nav-dropdown" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button ref={trigger} type="button" className="movie-nav-trigger" aria-expanded={open} aria-controls={menuId} data-active={active} onClick={() => setOpen(value => !value)}>
      Movies <span className="movie-nav-chevron" aria-hidden="true" />
    </button>
    <div id={menuId} className="movie-nav-options" hidden={!open}>
      <NavLink to="/movies" onNavigate={onNavigate ? follow : undefined} aria-current={path === "/movies" ? "page" : undefined}>Now showing</NavLink>
      <NavLink to="/movies/upcoming" onNavigate={onNavigate ? follow : undefined} aria-current={path === "/movies/upcoming" ? "page" : undefined}>Upcoming</NavLink>
    </div>
  </div>;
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
          <NavLink to="/" onNavigate={onNavigate} aria-current={path === "/" ? "page" : undefined}>Home</NavLink>
          <MovieNavigation key={path} path={path} onNavigate={onNavigate} />
          <NavLink to="/snacks" onNavigate={onNavigate} aria-current={path === "/snacks" ? "page" : undefined}>Snacks &amp; Drinks</NavLink>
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
