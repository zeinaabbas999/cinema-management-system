import { useEffect, useId, useRef } from "react";
import "../components/Dialog.css";
import "./TrailerDialog.css";

export default function TrailerDialog({ trailer, movieTitle, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  function close() {
    dialogRef.current.close();
    onClose();
  }

  return <dialog className="cinema-dialog trailer-dialog" ref={dialogRef} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header className="trailer-dialog-heading">
      <h2 id={titleId}>{movieTitle} — Trailer</h2>
      <button type="button" className="cinema-dialog-secondary trailer-close" aria-label="Close trailer" onClick={close}>×</button>
    </header>
    <iframe title={`${movieTitle} trailer`} src={trailer.embedUrl} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
    <a href={trailer.watchUrl} target="_blank" rel="noopener noreferrer">Watch on YouTube</a>
  </dialog>;
}
