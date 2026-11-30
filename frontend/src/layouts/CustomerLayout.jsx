import Navbar from "../Navbar";

export default function CustomerLayout({ children, ...navbarProps }) {
  return (
    <div className="customer-layout">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navbar {...navbarProps} />
      <main id="main-content">{children}</main>
    </div>
  );
}
