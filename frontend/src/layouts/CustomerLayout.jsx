import Navbar from "../Navbar";
import PolicyFooter from "../policies/PolicyFooter";

export default function CustomerLayout({ children, ...navbarProps }) {
  return (
    <div className="customer-layout">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navbar {...navbarProps} />
      <main id="main-content">{children}</main>
      <PolicyFooter path={navbarProps.path} onNavigate={navbarProps.onNavigate} />
    </div>
  );
}
