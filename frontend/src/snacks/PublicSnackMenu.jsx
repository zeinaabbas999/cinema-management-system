import { useEffect, useState } from "react";
import { groupSnacks, selectedSnack, snackCategory, snackPhoto } from "./snackCatalog";
import "./SnackMenu.css";

const currency = new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" });

export default function PublicSnackMenu({ onBookTickets }) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/snacks", { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load the snack menu.");
        if (!controller.signal.aborted) setResult({ catalog: data.catalog });
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ error: error.message });
      });
    return () => controller.abort();
  }, []);

  const menu = result;
  const categories = new Map();
  for (const group of groupSnacks(menu?.catalog ?? [])) {
    const category = snackCategory(group.name);
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category).push(group);
  }

  return (
    <section className="public-snack-menu">
      <header className="snack-menu-heading">
        <div>
          <h1>Snacks &amp; Drinks</h1>
          <p>Pre-order your favourite snacks and drinks when booking your movie tickets.</p>
        </div>
        <button type="button" onClick={onBookTickets}>Book tickets</button>
      </header>
      {!menu && <p role="status">Loading snacks…</p>}
      {menu?.error && <p role="alert">{menu.error} Please reload the page to view the menu.</p>}
      {menu?.catalog && (menu.catalog.length ? (
        [...categories].map(([category, groups]) => <section className="snack-menu-category" key={category}>
        <h2>{category}</h2>
        <ul className="snack-menu">
          {groups.map(group => {
            const snack = selectedSnack(group);
            const image = snackPhoto(group, snack.imageUrl);
            return (
              <li key={group.key}>
                <article>
                  {image && <img src={image} alt="" width="160" loading="lazy" />}
                  <div className="snack-menu-copy">
                    <h3>{group.name}</h3>
                    {snack.description && <p>{snack.description}</p>}
                  </div>
                  {group.isPopcorn ? (
                    <dl className="snack-menu-prices">
                      {group.options.map(option => (
                        <div key={option.id}><dt>{option.size}</dt><dd>{currency.format(Number(option.price))}</dd></div>
                      ))}
                    </dl>
                  ) : <strong className="snack-menu-price">{currency.format(Number(snack.price))}</strong>}
                </article>
              </li>
            );
          })}
        </ul>
        </section>)
      ) : <p>No snacks are available right now.</p>)}
    </section>
  );
}
