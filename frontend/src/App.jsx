import { useEffect, useState } from "react";
import CustomerLayout from "./layouts/CustomerLayout";
import MovieBrowsing from "./movies/MovieBrowsing";
import MovieDetails from "./movies/MovieDetails";
import UpcomingMovies from "./movies/UpcomingMovies";
import PublicSnackMenu from "./snacks/PublicSnackMenu";
import LoginForm from "./LoginForm";
import RegisterForm from "./RegisterForm";
import CustomerAccount from "./account/CustomerAccount";
import SeatSelection from "./SeatSelection";
import Checkout from "./Checkout";
import AdminLayout from "./layouts/AdminLayout";
import AdminDashboard from "./admin/AdminDashboard";
import AdminMovieManagement from "./admin/AdminMovieManagement";
import HallManagement from "./admin/HallManagement";
import ShowtimeScheduling from "./admin/ShowtimeScheduling";
import AdminSnackManagement from "./admin/AdminSnackManagement";
import AdminBookingManagement from "./admin/AdminBookingManagement";
import PolicyPage from "./policies/PolicyPage";
import { sitePolicies } from "./policies/sitePolicies";
import AdminUserManagement from "./admin/AdminUserManagement";
import { useDialog } from "./components/dialogContext";
import "./App.css";

const adminPages = [
  { to: "/admin", label: "Dashboard", Screen: AdminDashboard },
  { to: "/admin/movies", label: "Movies", Screen: AdminMovieManagement },
  { to: "/admin/halls", label: "Halls", Screen: HallManagement },
  { to: "/admin/showtimes", label: "Showtimes", Screen: ShowtimeScheduling },
  { to: "/admin/snacks", label: "Snacks", Screen: AdminSnackManagement },
  { to: "/admin/bookings", label: "Bookings", Screen: AdminBookingManagement, staff: true },
  { to: "/admin/users", label: "Users", Screen: AdminUserManagement },
];

function currentLocation() {
  return window.location.pathname + window.location.search;
}

function loginDestination(value) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  const url = new URL(value, window.location.origin);
  if (url.origin !== window.location.origin || ["/login", "/signup"].includes(url.pathname)) return "/";
  return url.pathname + url.search;
}

const sessionKey = "cnc-session-token";

function readSavedToken() {
  try { return window.sessionStorage.getItem(sessionKey); }
  catch { return null; }
}

function saveToken(token) {
  try {
    if (token) window.sessionStorage.setItem(sessionKey, token);
    else window.sessionStorage.removeItem(sessionKey);
  } catch { /* Storage may be disabled by the browser. */ }
}

function App() {
  const showDialog = useDialog();
  const [location, setLocation] = useState(currentLocation);
  const [session, setSession] = useState(null);
  const [restoringToken, setRestoringToken] = useState(readSavedToken);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [restoreError, setRestoreError] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const token = session?.token;
    if (!token) return;
    let expiresAt;
    try {
      const payload = JSON.parse(window.atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      expiresAt = payload.exp * 1000;
    } catch { expiresAt = 0; }
    function expireSession() {
      if (Number.isFinite(expiresAt) && expiresAt > Date.now()) return;
      saveToken(null);
      setSession(current => current?.token === token ? null : current);
      setNotice("Your session expired. Sign in again to continue.");
    }
    const timer = setTimeout(expireSession, Math.max(0, expiresAt - Date.now()));
    window.addEventListener("focus", expireSession);
    return () => { clearTimeout(timer); window.removeEventListener("focus", expireSession); };
  }, [session?.token]);

  useEffect(() => {
    if (!restoringToken) return;
    const controller = new AbortController();
    let retryTimer;
    async function restore(attempt = 0) {
      try {
        const response = await fetch("/api/auth/me", {
          headers: { Authorization: "Bearer " + restoringToken },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          saveToken(null);
          setRestoringToken(null);
          return;
        }
        if (!response.ok) throw new Error("Session service unavailable.");
        const { user } = await response.json();
        if (!controller.signal.aborted) {
          setSession({ token: restoringToken, user });
          setRestoringToken(null);
        }
      } catch {
        if (!controller.signal.aborted) {
          if (attempt === 0) retryTimer = setTimeout(() => restore(1), 1500);
          else setRestoreError(true);
        }
      }
    }
    restore();
    return () => { controller.abort(); clearTimeout(retryTimer); };
  }, [restoringToken, restoreAttempt]);

  useEffect(() => {
    function backOrForward() {
      setLocation(currentLocation());
      setNotice("");
    }
    window.addEventListener("popstate", backOrForward);
    return () => window.removeEventListener("popstate", backOrForward);
  }, []);

  function navigate(path, message = "", replace = false) {
    if (path !== currentLocation()) {
      if (replace) window.history.replaceState(null, "", path);
      else window.history.pushState(null, "", path);
      window.scrollTo(0, 0);
    }
    setLocation(currentLocation());
    setNotice(message);
  }

  const [pathname, search = ""] = location.split("?");
  const params = new URLSearchParams(search);
  const token = session?.token;
  const movieRoute = /^\/movies\/([\w-]+)$/.exec(pathname);
  const seatRoute = /^\/showtimes\/([\w-]+)\/seats$/.exec(pathname);
  const checkoutRoute = /^\/bookings\/([\w-]+)\/checkout$/.exec(pathname);
  const authReturn = params.get("returnTo") ?? "/";

  function requestLogin(returnTo) {
    saveToken(null);
    setSession(null);
    navigate("/login?" + new URLSearchParams({ returnTo }));
  }

  function finishLogin(value) {
    saveToken(value.token);
    setSession(value);
    navigate(loginDestination(pathname === "/login" ? authReturn : location), "", true);
  }

  function openMovie(movieId, date) {
    navigate("/movies/" + encodeURIComponent(movieId) + (date ? "?" + new URLSearchParams({ date }) : ""));
  }

  async function openSeats({ movieId, showtimeId }) {
    if (token && ["CUSTOMER", "STAFF"].includes(session.user.role)) {
      async function switchShowtime(confirmed) {
        const response = await fetch("/api/bookings/switch-showtime", {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ showtimeId, confirmed }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not change screenings.");
        return data;
      }
      try {
        const result = await switchShowtime(false);
        if (result.requiresConfirmation) {
          if (!await showDialog({ title: "Change screening?", message: "Your previous reserved seats and saved snacks will be released.", confirmLabel: "Change screening", cancelLabel: "Keep reservation" })) return;
          await switchShowtime(true);
        }
      } catch (error) {
        setNotice(error.message);
        return;
      }
    }
    navigate("/showtimes/" + encodeURIComponent(showtimeId) + "/seats?" + new URLSearchParams({ movie: movieId }));
  }

  function openCheckout(bookingId) {
    navigate("/bookings/" + encodeURIComponent(bookingId) + "/checkout");
  }

  const adminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  const role = session?.user.role;
  const pages = adminPages.filter(({ staff }) => role === "ADMIN" || (role === "STAFF" && staff));
  const requiresLogin = pathname === "/account" || Boolean(checkoutRoute) || adminRoute;
  const showingLogin = pathname === "/login" || (requiresLogin && !token);
  let page;

  function logout() {
    saveToken(null);
    setSession(null);
    navigate("/", "You’re signed out.", true);
  }

  if (restoringToken) return <section className="cinema-container site-notice">
    {restoreError ? <>
      <p role="alert">Could not reconnect to your session. Please retry.</p>
      <button type="button" onClick={() => { setRestoreError(false); setRestoreAttempt(value => value + 1); }}>Retry</button>
      <button type="button" className="nav-secondary" onClick={() => { setRestoringToken(null); requestLogin(location); }}>Sign in again</button>
    </> : <p role="status">Restoring your session…</p>}
  </section>;

  if (adminRoute && token && pages.length) {
    const adminPath = pathname === "/admin" && role === "STAFF" ? "/admin/bookings" : pathname;
    const Screen = pages.find(({ to }) => to === adminPath)?.Screen;
    return (
      <AdminLayout user={session.user} pages={pages} path={adminPath} onNavigate={navigate} onLogout={logout}>
        {Screen ? <Screen key={adminPath === "/admin/bookings" ? location : adminPath} token={token} role={role} showtimeId={params.get("showtime") ?? ""} onStartBooking={() => navigate("/movies")} onOpenCheckout={openCheckout} onNavigate={(target) => navigate("/admin/" + target)} /> : (
          <section><h1>Page unavailable</h1><p>This admin page is unavailable for your account.</p></section>
        )}
      </AdminLayout>
    );
  }

  if (showingLogin || pathname === "/signup") {
    const returnTo = showingLogin && pathname !== "/login" ? location : authReturn;
    page = (
      <section className="auth-page">
        <img className="auth-logo" src="/cnc-logo.png" alt="Cairo National Cinema" width="160" height="103" />
        {showingLogin ? <LoginForm onLogin={finishLogin} /> : <RegisterForm />}
        <button type="button" className="text-button"
          onClick={() => navigate((showingLogin ? "/signup?" : "/login?") + new URLSearchParams({ returnTo }))}>
          {showingLogin ? "Create an account" : "Back to sign in"}
        </button>
      </section>
    );
  } else if (adminRoute) {
    page = <section className="cinema-container catalog-page">
      <h1>Admin access required</h1>
      <button type="button" onClick={() => navigate("/")}>Back to home</button>
    </section>;
  } else if (pathname === "/movies/upcoming") {
    page = <UpcomingMovies onOpenMovie={movieId => navigate("/movies/" + encodeURIComponent(movieId) + "?from=upcoming")} />;
  } else if (pathname === "/" || pathname === "/movies") {
    page = <MovieBrowsing key={pathname} initialView={pathname === "/" ? "home" : "catalog"}
      onOpenMovie={openMovie} onViewMovies={() => navigate("/movies")} />;
  } else if (movieRoute) {
    page = <MovieDetails key={location} movieId={movieRoute[1]} initialDate={params.get("date")}
      onBack={status => navigate(params.get("from") === "upcoming" || status === "COMING_SOON" ? "/movies/upcoming" : "/movies")} onBookShowtime={openSeats} />;
  } else if (seatRoute) {
    const movieId = params.get("movie");
    page = <section className="cinema-container seat-page">
      {!token && <button type="button" className="seat-sign-in" onClick={() => requestLogin(location)}>Sign in to reserve seats</button>}
      <SeatSelection showtimeId={seatRoute[1]} token={token} role={role}
        onBack={() => navigate(movieId && /^[\w-]+$/.test(movieId) ? "/movies/" + movieId : "/movies")}
        onBookingCreated={(booking) => openCheckout(booking.id)} />
    </section>;
  } else if (checkoutRoute) {
    page = <section className="cinema-container checkout-page">
      <Checkout bookingId={checkoutRoute[1]} token={token} role={role} onBack={() => navigate("/movies")} />
    </section>;
  } else if (pathname === "/account") {
    page = <section className="cinema-container account-page">
      <CustomerAccount token={token} onOpenCheckout={openCheckout} onProfileUpdated={(user) => setSession((active) =>
        active && { ...active, user }
      )} />
    </section>;
  } else if (pathname === "/snacks") {
    page = <section className="cinema-container snack-page">
      <PublicSnackMenu onBookTickets={() => navigate("/movies")} />
    </section>;
  } else if (Object.hasOwn(sitePolicies, pathname)) {
    page = <PolicyPage policy={sitePolicies[pathname]} onNavigate={navigate} />;
  } else {
    page = <section className="cinema-container catalog-page">
      <h1>Page not found</h1>
      <button type="button" onClick={() => navigate("/")}>Back to home</button>
    </section>;
  }

  return (
    <CustomerLayout
      path={pathname}
      user={session?.user}
      onNavigate={navigate}
      onLoginClick={() => requestLogin(location)}
      onSignupClick={() => navigate("/signup")}
      onLogout={logout}
    >
      {notice && <p className="cinema-container site-notice" role="status">{notice}</p>}
      {page}
    </CustomerLayout>
  );
}

export default App;
