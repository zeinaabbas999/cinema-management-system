export default function Navbar({
  user = null,
  onLoginClick,
  onSignupClick,
  onLogout,
}) {
  return (
    <nav
      aria-label="Main navigation"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "16px 32px",
        gap: "24px",
      }}
    >
      <div
        className="navbar-logo-placeholder"
        aria-label="Logo placeholder"
        style={{ minWidth: "100px" }}
      />

      <div style={{ display: "flex", gap: "24px" }}>
        <a href="/">Home</a>
        <a href="/movies">Movies</a>
        <a href="/snacks">Snacks & Drinks</a>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        {user ? (
          <>
            <span>Hi, {user.name}</span>
            <button type="button" onClick={onLogout}>
              Log out
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onLoginClick}>
              Login
            </button>
            <button type="button" onClick={onSignupClick}>
              Sign Up
            </button>
          </>
        )}
      </div>
    </nav>
  );
}
