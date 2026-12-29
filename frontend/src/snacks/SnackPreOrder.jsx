import { Fragment, useEffect, useId, useRef, useState } from "react";
import SnackSizeSelect from "./SnackSizeSelect";
import { compareSnackNames, groupSnacks, selectedSnack, snackPhoto } from "./snackCatalog";
import "./SnackMenu.css";

const currency = new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" });

async function requestSnacks(bookingId, token, options) {
  const response = await fetch("/api/bookings/" + encodeURIComponent(bookingId) + "/snacks", {
    ...options,
    headers: { Authorization: "Bearer " + token, ...options?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Could not load the snack pre-order.");
  return data;
}

function savedQuantities(order) {
  return Object.fromEntries((order?.items ?? []).map(({ snackId, quantity }) => [snackId, quantity]));
}

export default function SnackPreOrder({ bookingId, token, onOrderSaved, onDraftChange }) {
  const headingId = useId();
  const saveRequest = useRef(null);
  const [result, setResult] = useState(null);
  const [quantities, setQuantities] = useState({});
  const [sizes, setSizes] = useState({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (!bookingId || !token) return;
    const controller = new AbortController();
    requestSnacks(bookingId, token, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setSaving(false);
        setMessage(null);
        setQuantities(savedQuantities(data.order));
        onDraftChange?.(false);
        setResult({ bookingId, token, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ bookingId, token, error: error.message });
      });
    return () => {
      controller.abort();
      saveRequest.current?.abort();
    };
  }, [bookingId, token, onDraftChange]);

  if (!bookingId || !token) return <p>Sign in and select seats before adding snacks.</p>;
  if (result?.bookingId !== bookingId || result.token !== token) return <p role="status">Loading snacks…</p>;
  if (result.error) return <p role="alert">{result.error} You can reload checkout to view the snack menu.</p>;

  const { catalog, order, ticketSubtotal } = result.data;
  const availableIds = new Set(catalog.map(({ id }) => id));
  const menu = [
    ...catalog,
    ...(order?.items ?? []).filter(({ snackId }) => !availableIds.has(snackId)).map((item) => ({
      id: item.snackId,
      name: item.snack.name,
      imageUrl: item.snack.imageUrl,
      price: item.unitPrice,
      stockQuantity: 0,
    })),
  ].sort((a, b) => compareSnackNames(a.name, b.name));
  const saved = savedQuantities(order);
  const edited = menu.some(({ id }) => Number(quantities[id] || 0) !== (saved[id] ?? 0));
  const estimate = menu.reduce((total, snack) =>
    total + Math.round(Number(snack.price) * 100) * Number(quantities[snack.id] || 0), 0) / 100;

  const subtotal = edited ? estimate : Number(result.data.snackSubtotal);
  const total = edited ? Number(ticketSubtotal) + subtotal : Number(result.data.estimatedTotal);

  function changeQuantity(id, quantity) {
    const changed = { ...quantities, [id]: quantity };
    onDraftChange?.(menu.some(item => Number(changed[item.id] || 0) !== (saved[item.id] ?? 0)));
    setQuantities((current) => ({ ...current, [id]: quantity }));
  }

  async function save(event) {
    event.preventDefault();
    const controller = new AbortController();
    saveRequest.current = controller;
    setSaving(true);
    setMessage(null);

    let saved;
    try {
      saved = await requestSnacks(bookingId, token, {
        method: "PUT",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: menu.filter(({ id }) => Number(quantities[id]) > 0).map(({ id }) => ({
            snackId: id, quantity: Number(quantities[id]),
          })),
        }),
      });
      if (controller.signal.aborted) return;
      setQuantities(savedQuantities(saved.order));
      onDraftChange?.(false);
      setResult({ bookingId, token, data: { ...saved, catalog } });
      setMessage({ text: "Snack selection saved." });
    } catch (error) {
      if (!controller.signal.aborted) setMessage({ error: true, text: error.message });
    } finally {
      setSaving(false);
    }

    if (saved) onOrderSaved?.(saved);
  }

  return (
    <section className="snack-order" aria-labelledby={headingId}>
      <header className="snack-order-heading">
        <div><h2 id={headingId}>Add snacks and drinks</h2><p>Optional. Stock is confirmed at checkout.</p></div>
      </header>
      {menu.length === 0 ? <p>No snacks are available right now.</p> : (
        <form onSubmit={save}>
          <fieldset disabled={saving}>
            <legend>Snack menu</legend>
            {groupSnacks(menu).map((group) => {
              const snack = selectedSnack(group, sizes[group.key]);
              const image = snackPhoto(group, snack.imageUrl);
              const visibleOptions = [snack, ...group.options.filter(({ id }) =>
                id !== snack.id && Number(quantities[id] || 0) !== 0)];
              return (
                <div key={group.key} className="snack-order-item">
                  {image && <img src={image} alt="" width="80" loading="lazy" />}
                  <div className="snack-order-info">
                    <h3>{group.name}</h3>
                    {snack.description && <p>{snack.description}</p>}
                  </div>
                  <div className="snack-order-controls">
                    {group.isPopcorn && (
                      <SnackSizeSelect group={group} value={snack.id}
                        onChange={(id) => setSizes((current) => ({ ...current, [group.key]: id }))} />
                    )}
                    <div className="snack-order-options">
                      {visibleOptions.map((option) => (
                        <div key={option.id} className="snack-order-option">
                          <div className="snack-order-quantity">
                            <p className="snack-option-price">{option.size && <span>{option.size}</span>} <strong>{currency.format(Number(option.price))}</strong></p>
                            <label>
                              Quantity
                              <input type="number" min="0" max={option.stockQuantity} step="1"
                                aria-label={"Quantity for " + option.name}
                                value={quantities[option.id] ?? 0}
                                onChange={(event) => changeQuantity(option.id, event.target.value)}
                              />
                            </label>
                            {Number(quantities[option.id]) > 0 && <button type="button" className="nav-secondary" aria-label={"Remove " + option.name} onClick={() => changeQuantity(option.id, 0)}>Remove</button>}
                          </div>
                          {option.stockQuantity === 0 && <p>Unavailable. Remove this item before saving.</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
            <button type="submit">{saving ? "Saving…" : "Save snacks"}</button>
          </fieldset>
        </form>
      )}
      <dl className="snack-order-totals">
        {edited && menu.filter(snack => Number(quantities[snack.id]) > 0).map(snack => (
          <Fragment key={snack.id}>
            <dt>{quantities[snack.id]} × {snack.name}</dt><dd>{currency.format(Math.round(Number(snack.price) * 100) * Number(quantities[snack.id]) / 100)}</dd>
          </Fragment>
        ))}
        <dt>Snack subtotal</dt><dd>{currency.format(subtotal)}</dd>
        <dt>Estimated booking total</dt><dd>{currency.format(total)}</dd>
      </dl>
      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
    </section>
  );
}
