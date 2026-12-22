import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../styles/app.css";

export const metadata: Metadata = { title: "Вход" };

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
