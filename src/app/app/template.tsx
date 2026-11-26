import type { ReactNode } from "react";

/**
 * Re-mounts on every navigation inside /app, so each page settles in with the
 * same short rise-and-fade while the sidebar stays put.
 */
export default function AppTemplate({ children }: { children: ReactNode }) {
  return <div className="animate-page-in">{children}</div>;
}
