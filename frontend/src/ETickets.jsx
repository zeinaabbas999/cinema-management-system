import { useEffect, useState } from "react";
import QRCode from "qrcode";

function Ticket({ ticket }) {
  const [qr, setQr] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(ticket.code, { width: 180, margin: 2 })
      .then(url => { if (active) setQr(url); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [ticket.code]);
  return <article>
    <h3>Seat {ticket.seat}</h3>
    {qr && <img src={qr} alt={"Ticket QR code for seat " + ticket.seat} />}
    {error && <p role="alert">QR code unavailable. Use the ticket code below.</p>}
    <p>Ticket code: {ticket.code}</p>
  </article>;
}

export default function ETickets({ booking, onBack }) {
  return <section>
    <h1>Booking Confirmation</h1>
    <p>Booking reference: {booking.id}</p>
    <p>{booking.movie} · {booking.hall}</p>
    <p>{new Date(booking.startTime).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })}</p>
    <p>Total paid: EGP {booking.total}</p>
    <h2>Your E-Tickets</h2>
    {booking.tickets.map(ticket => <Ticket key={ticket.code} ticket={ticket} />)}
    {onBack && <button onClick={onBack}>Back to movies</button>}
  </section>;
}
