import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../styles/app.css";

export const metadata: Metadata = { title: "Администрирование" };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
