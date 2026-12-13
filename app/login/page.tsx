"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { authClient } from "#lib/auth-client.ts";
import { Brand } from "#components/brand.tsx";
import { useAsyncAction } from "#components/dashboard/actions.ts";

export default function Login() {
  const { busy, run } = useAsyncAction();
  const [error, setError] = useState("");
  async function signIn() {
    setError("");
    await run(async () => {
      try {
        const result = await authClient.signIn.social({ provider: "discord", callbackURL: "/dashboard", scopes: ["identify", "guilds"] });
        if (result.error) setError("Не удалось начать вход через Discord.");
      } catch {
        setError("Не удалось связаться с Discord. Попробуйте ещё раз.");
      }
    });
  }
  return (
    <main className="auth-page">
      <section className="card auth-card">
        <Brand/>
        <span className="tile"><ShieldCheck size={24}/></span>
        <h1>Вход в Dashboard</h1>
        <p className="muted">Авторизуйтесь через Discord, чтобы настроить серверы, которыми вы управляете.</p>
        {error && <p className="error-note" role="alert">⚠ {error}</p>}
        <button type="button" className="btn" disabled={busy} onClick={signIn}>{busy ? "Открываем Discord…" : "Продолжить с Discord"}</button>
      </section>
    </main>
  );
}
