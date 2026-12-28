export default function ReservationCountdown({ seconds }) {
  if (seconds === null) return null;
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return seconds === 0 ? <p role="status">Your reservation has expired.</p> : (
    <p>Time remaining: <strong role="timer">{time}</strong></p>
  );
}
