export default function StatusBadge({ status }) {
  return (
    <span className="status-badge" data-status={status.toUpperCase()}>
      {status.replaceAll("_", " ").toLowerCase()}
    </span>
  );
}
