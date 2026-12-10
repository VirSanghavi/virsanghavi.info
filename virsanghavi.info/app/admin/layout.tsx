import type { Metadata } from "next";
import type { ReactNode } from "react";
import { isAdmin } from "@/lib/admin/auth";
import { AdminNav } from "./_components/admin-nav";
import { LoginForm } from "./login-form";
import { logout } from "./actions";

export const metadata: Metadata = {
  title: { absolute: "Admin | Vir Sanghavi" },
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * Every /admin page sits behind this one gate. Each page and every API route
 * also checks the session itself; this layout is the sign-in screen, not the
 * security boundary.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  if (!(await isAdmin())) {
    return (
      <main>
        <section>
          <article className="article admin">
            <h1>Admin</h1>
            <p className="admin-lede">This page is for the site owner.</p>
            <LoginForm />
          </article>
        </section>
      </main>
    );
  }
  return (
    <main>
      <section>
        <div className="article admin">
          <div className="admin-bar">
            <AdminNav />
            <form action={logout}>
              <button type="submit" className="admin-link-btn">
                Sign out
              </button>
            </form>
          </div>
          {children}
        </div>
      </section>
    </main>
  );
}
