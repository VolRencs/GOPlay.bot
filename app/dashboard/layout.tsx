import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../styles/app.css";

export const metadata: Metadata = { title: "Панель управления" };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return children;
}
