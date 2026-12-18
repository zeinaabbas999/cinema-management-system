import { NavLink } from "../Navbar";

export default function PolicyPage({ policy, onNavigate }) {
  return (
    <article className="cinema-container policy-page">
      <header className="policy-page-header">
        <h1>{policy.title}</h1>
      </header>
      {policy.sections.map(({ heading, text, action, details, socialLinks }) => (
        <section key={heading} className="policy-page-section">
          <h2>{heading}</h2>
          {text && <p>{text}</p>}
          {details && <dl className="policy-contact-details">
            {details.map(({ label, value }) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>}
          {socialLinks && <ul className="policy-social-links" aria-label="Social media">
            {socialLinks.map(({ label, href }) => (
              <li key={label}><a href={href}>{label}</a></li>
            ))}
          </ul>}
          {action && <NavLink to={action.to} onNavigate={onNavigate}>{action.label}</NavLink>}
        </section>
      ))}
    </article>
  );
}
