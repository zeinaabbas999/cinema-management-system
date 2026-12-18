import { NavLink } from "../Navbar";
import { customerService, sitePolicies } from "./sitePolicies";

const footerGroups = [
  { title: "About", links: ["/about-us", "/faq", "/contact"] },
  { title: "Help & Policies", links: ["/returns-and-refunds", "/privacy-policy", "/terms-and-conditions"] },
];

export default function PolicyFooter({ path, onNavigate }) {
  return (
    <footer className="cinema-footer">
      <div className="cinema-container cinema-footer-inner">
        <div className="cinema-footer-identity">
          <div className="cinema-footer-brand">
            <img src="/cnc-favicon.png" width="40" height="40" alt="" />
            <span>Cairo National Cinema</span>
          </div>
          <p>Customer service <span>{customerService.phone}</span></p>
          <ul className="cinema-footer-socials" aria-label="Social media">
            {customerService.socialChannels.map(({ label, href }) => (
              <li key={label}><a href={href}>{label}</a></li>
            ))}
          </ul>
        </div>
        <nav aria-label="Footer">
          {footerGroups.map(({ title, links }) => (
            <div className="cinema-footer-group" key={title}>
              <h2>{title}</h2>
              <ul>
                {links.map((to) => (
                  <li key={to}>
                    <NavLink to={to} onNavigate={onNavigate} aria-current={path === to ? "page" : undefined}>
                      {sitePolicies[to].footerLabel ?? sitePolicies[to].title}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
