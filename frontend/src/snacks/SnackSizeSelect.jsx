export default function SnackSizeSelect({ group, value, onChange, disabled }) {
  return (
    <label className="snack-size">
      Size
      <select
        aria-label={"Size for " + group.name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      >
        {group.options.map((snack) => (
          <option key={snack.id} value={snack.id}>
            {snack.size}{snack.stockQuantity === 0 ? " (unavailable)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
