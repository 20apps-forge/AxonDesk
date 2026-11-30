import "./layout.css";
import { Navbar } from "./Navbar";
import { Footer } from "./Footer";

export function PublicLayout({ children, online = true }) {
  return (
    <div className="layout">
      <Navbar tier="public" online={online} />
      <main className="main main--public">
        <div className="main__inner">{children}</div>
      </main>
      <Footer tier="public" online={online} />
    </div>
  );
}
