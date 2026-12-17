import type { Metadata } from "next";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import "./rbac.css";
import { DashboardAuthProvider } from "@/context/auth-context";

export const metadata: Metadata = {
  title: "Punjab Industrial Survey | Field Monitoring",
  description: "Industrial survey field monitoring dashboard for Punjab, Pakistan. Demonstration prototype.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><DashboardAuthProvider>{children}</DashboardAuthProvider></body></html>;
}
