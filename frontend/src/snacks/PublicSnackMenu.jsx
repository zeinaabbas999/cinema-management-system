import { useEffect, useRef, useState } from "react";
import SnackSizeSelect from "./SnackSizeSelect";
import { groupSnacks, selectedSnack, snackPhoto } from "./snackCatalog";

const currency = new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" });
const bookingMessage = "Choose a movie and reserve your seats first. You can add snacks at checkout.";

export default function PublicSnackMenu({ token, onSignIn, onSelectSeats, onOpenCheckout }) {
  return (
    <SnackMenu
      key={token ?? ""}
      token={token}
      onSignIn={onSignIn}
      onSelectSeats={onSelectSeats}
      onOpenCheckout={onOpenCheckout}
    />
  );
}

function SnackMenu({ token, onSignIn, onSelectSeats, onOpenCheckout }) {
  const request = useRef(null);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState("");
  const [error, setError] = useState("");
  const [cart, setCart] = useState(null);
  const [sizes, setSizes] = useState({});

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/snacks", { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load the snack menu.");
        if (!controller.signal.aborted) setResult({ attempt, catalog: data.catalog });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ attempt, error: error.message });
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => () => request.current?.abort(), []);

  const menu = result?.attempt === attempt ? result : null;

  async function addToCart(snack) {
    if (!token) {
      onSignIn?.();
      return;
    }
    if (request.current) return;

    const controller = new AbortController();
    request.current = controller;
    setAdding(snack.id);
    setError("");

    let selectSeats = false;
    try {
      const response = await fetch("/api/snacks/" + encodeURIComponent(snack.id) + "/cart", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (response.status === 401 && onSignIn) {
        onSignIn();
        return;
      }

      if (response.status === 409 && data.code === "NO_ACTIVE_BOOKING" && onSelectSeats) {
        selectSeats = true;
      } else if (!response.ok) {
        setError(data.message || "Could not add this snack.");
      } else {
        setCart({ bookingId: data.bookingId, subtotal: data.snackSubtotal, name: snack.name });
      }
    } catch {
      if (!controller.signal.aborted) setError("Could not reach the snack service. Try again.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setAdding("");
    }

    if (selectSeats) onSelectSeats(bookingMessage);
  }

  return (
    <section>
      <h1>Snacks &amp; Drinks</h1>
      <p>{bookingMessage}</p>
      {onSelectSeats && (
        <div className="customer-actions">
          <button type="button" className="nav-secondary" onClick={() => onSelectSeats(bookingMessage)}>Book a movie</button>
        </div>
      )}
      {!menu && <p role="status">Loading snacks…</p>}
      {menu?.error && (
        <>
          <p role="alert">{menu.error}</p>
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry</button>
        </>
      )}
      {menu?.catalog && (menu.catalog.length ? (
        <ul className="snack-menu">
          {groupSnacks(menu.catalog).map((group) => {
            const snack = selectedSnack(group, sizes[group.key]);
            const image = snackPhoto(group, snack.imageUrl);
            return (
              <li key={group.key}>
                <article>
                  {image && <img src={image} alt="" width="160" loading="lazy" />}
                  <div className="snack-menu-copy">
                    <h2>{group.name}</h2>
                    {snack.description && <p>{snack.description}</p>}
                  </div>
                  {group.isPopcorn && (
                    <SnackSizeSelect group={group} value={snack.id} disabled={Boolean(adding)}
                      onChange={(id) => setSizes((current) => ({ ...current, [group.key]: id }))} />
                  )}
                  <strong>{currency.format(Number(snack.price))}</strong>
                  <button
                    type="button"
                    aria-label={"Add " + snack.name + " to cart"}
                    disabled={Boolean(adding) || (!token && !onSignIn)}
                    onClick={() => addToCart(snack)}
                  >
                    {adding === snack.id ? "Adding…" : "Add to cart"}
                  </button>
                </article>
              </li>
            );
          })}
        </ul>
      ) : <p>No snacks are available right now.</p>)}
      {error && <p role="alert">{error}</p>}
      {cart && (
        <>
          <p role="status">{cart.name} added. Snack subtotal: {currency.format(Number(cart.subtotal))}.</p>
          {onOpenCheckout && (
            <button type="button" onClick={() => onOpenCheckout(cart.bookingId)}>Continue to checkout</button>
          )}
        </>
      )}
    </section>
  );
}
