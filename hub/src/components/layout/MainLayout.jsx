import "./layout.css";
import { Navbar } from "./Navbar";
import { Sidebar } from "./Sidebar";
import { Footer } from "./Footer";
import { ToastHost } from "../ui";

export function MainLayout({ children, online }) {
  return (
    <div className="layout">
      <Navbar online={online} />
      <div className="app-body">
        <Sidebar />
        <main className="main">
          <div className="main__inner">{children}</div>
        </main>
      </div>
      <Footer />
      <ToastHost />
    </div>
  );
}
