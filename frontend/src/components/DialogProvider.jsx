import { useCallback, useEffect, useId, useRef, useState } from "react";
import { DialogContext } from "./dialogContext";
import "./Dialog.css";

export default function DialogProvider({ children }) {
  const [options, setOptions] = useState(null);
  const resolver = useRef(null);

  const showDialog = useCallback(settings => {
    if (resolver.current) return Promise.resolve(null);
    return new Promise(resolve => {
      resolver.current = resolve;
      setOptions(settings);
    });
  }, []);

  const finish = useCallback(value => {
    const resolve = resolver.current;
    resolver.current = null;
    setOptions(null);
    resolve?.(value);
  }, []);

  useEffect(() => {
    const cancel = () => { if (resolver.current) finish(null); };
    window.addEventListener("popstate", cancel);
    return () => window.removeEventListener("popstate", cancel);
  }, [finish]);

  return <DialogContext.Provider value={showDialog}>
    {children}
    {options && <CinemaDialog options={options} finish={finish} />}
  </DialogContext.Provider>;
}

function CinemaDialog({ options, finish }) {
  const ref = useRef(null);
  const titleId = useId();
  const messageId = useId();
  const [value, setValue] = useState(options.input?.defaultValue ?? "");
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  function close(result) {
    ref.current.close();
    finish(result);
  }

  return <dialog ref={ref} className="cinema-dialog" aria-labelledby={titleId} aria-describedby={options.message ? messageId : undefined}
    onCancel={event => { event.preventDefault(); close(null); }}>
    <form onSubmit={event => { event.preventDefault(); close(options.input ? value.trim() : true); }}>
      <h2 id={titleId}>{options.title}</h2>
      {options.message && <p id={messageId}>{options.message}</p>}
      {options.details?.length > 0 && <ul className="cinema-dialog-details">{options.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}
      {options.input && <label className="cinema-dialog-field">
        {options.input.label}
        {options.input.choices ? <select required value={value} onChange={event => setValue(event.target.value)}>
          {options.input.choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </select> : options.input.multiline ? <textarea required rows={3} maxLength={options.input.maxLength ?? 500} value={value} onChange={event => setValue(event.target.value)} /> : <input required maxLength={options.input.maxLength ?? 100} value={value} onChange={event => setValue(event.target.value)} />}
      </label>}
      <div className="cinema-dialog-actions">
        {!options.dismissOnly && <button type="button" className="cinema-dialog-secondary" onClick={() => close(null)}>{options.cancelLabel ?? "Cancel"}</button>}
        <button type="submit" disabled={Boolean(options.input && !value.trim())}>{options.confirmLabel ?? (options.dismissOnly ? "Close" : "Confirm")}</button>
      </div>
    </form>
  </dialog>;
}
