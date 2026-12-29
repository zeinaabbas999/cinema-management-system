import { useEffect, useState } from "react";
import QRCode from "qrcode";
import "./components/TicketPrint.css";

const showtimeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Cairo",
});

function Ticket({ ticket, printBooking }) {
  const [qr, setQr] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(ticket.code, { width: 180, margin: 2 })
      .then(url => { if (active) setQr(url); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [ticket.code]);
  return <article className="ticket-card">
    {printBooking && <div className="counter-ticket-print-details">
      <div className="counter-ticket-print-brand">
        <img src="/cnc-favicon.png" alt="" />
        <strong>Cairo National Cinema</strong>
      </div>
      <h2>{printBooking.movie}</h2>
      <dl>
        <dt>Hall</dt><dd>{printBooking.hall}</dd>
        <dt>Showtime</dt><dd>{showtimeFormat.format(new Date(printBooking.startTime))} (Cairo time)</dd>
        <dt>Payment</dt><dd>{printBooking.paymentMethod === "CASH" ? "Cash" : "Card"}</dd>
        <dt>Booking reference</dt><dd><code>{printBooking.id}</code></dd>
      </dl>
    </div>}
    <h3>Seat {ticket.seat}</h3>
    {qr && <img className="ticket-qr" src={qr} alt={"Ticket QR code for seat " + ticket.seat} />}
    {error && <p role="alert">QR code unavailable. Use the ticket code below.</p>}
    <p><span>Ticket code</span> <code>{ticket.code}</code></p>
  </article>;
}

export function TicketGrid({ tickets, printBooking }) {
  return <div className="ticket-grid">
    {tickets.map(ticket => <Ticket key={ticket.code} ticket={ticket} printBooking={printBooking} />)}
  </div>;
}

export default function ETickets({ booking, onBack, printable = false }) {
  return <section className={`booking-confirmation${printable ? " counter-ticket-confirmation" : ""}`}>
    <h1>Booking Confirmation</h1>
    <section className="booking-confirmation-summary" aria-labelledby="booking-summary-heading">
      <h2 id="booking-summary-heading">Booking details</h2>
      <dl className="customer-details booking-confirmation-details">
        <dt>Movie</dt><dd>{booking.movie}</dd>
        <dt>Hall</dt><dd>{booking.hall}</dd>
        <dt>Showtime (Cairo time)</dt><dd>{showtimeFormat.format(new Date(booking.startTime))}</dd>
        <dt>Total paid</dt><dd><strong>EGP {booking.total}</strong></dd>
        {printable && <><dt>Payment method</dt><dd>{booking.paymentMethod === "CASH" ? "Cash" : "Card"}</dd></>}
        <dt>Booking reference</dt><dd><code>{booking.id}</code></dd>
      </dl>
    </section>
    <section className="booking-confirmation-tickets" aria-labelledby="booking-tickets-heading">
      <h2 id="booking-tickets-heading">Your E-Tickets</h2>
      <TicketGrid tickets={booking.tickets} printBooking={printable ? booking : undefined} />
    </section>
    {printable ? <div className="customer-actions counter-ticket-actions">
      <button type="button" onClick={() => window.print()}>Print tickets</button>
      {onBack && <button type="button" className="nav-secondary" onClick={onBack}>Back to movies</button>}
    </div> : onBack && <button type="button" onClick={onBack}>Back to movies</button>}
  </section>;
}
