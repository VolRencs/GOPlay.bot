"use client";
import { useRef, useState } from "react";
import { ArrowRight, Check, LogOut, ShieldCheck, X } from "lucide-react";
import { useAsyncAction, useDismissOnOutside } from "./dashboard/actions.ts";
import type { AccountAccess } from "../lib/access.ts";
import { AppLink } from "./brand.tsx";

function UserAvatar({ src, large = false }: { src: string | null | undefined; large?: boolean }) {
  return <img className={large ? "user-menu-avatar large" : "user-menu-avatar"} src={src || "/bot-logo.avif"} alt="" onError={event => { event.currentTarget.src = "/bot-logo.avif"; }} />;
}

export default function UserMenu({ access }: { access: AccountAccess }) {
  const [open, setOpen] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const { busy, run } = useAsyncAction();

  useDismissOnOutside(root, open, () => setOpen(false));

  if (!access.authenticated) {
    return <AppLink className="btn secondary small" href="/login"><span>Войти</span><ArrowRight size={16} /></AppLink>;
  }

  async function signOut() {
    setSignOutError("");
    const result = await run(async () => {
      try {
        const { authClient } = await import("../lib/auth-client.ts");
        const response = await authClient.signOut();
        if (response && typeof response === "object" && "error" in response && response.error) return false;
      } catch {
        return false;
      }
      try {
        for (let index = sessionStorage.length - 1; index >= 0; index--) {
          const key = sessionStorage.key(index);
          if (key?.startsWith("goplay-draft-")) sessionStorage.removeItem(key);
        }
      } catch {  }
      return true;
    });
    if (result === true) window.location.assign("/");
    else if (result === false) setSignOutError("Не удалось выйти из аккаунта. Попробуйте ещё раз.");
  }

  return <div className="user-menu" ref={root}>
    <button type="button" className="user-menu-trigger" aria-haspopup="menu" aria-expanded={open} aria-label="Меню аккаунта" onClick={() => setOpen((value) => !value)}>
      <UserAvatar src={access.image}/>
    </button>
    {open && <div className="user-menu-dropdown" role="menu">
      <div className="user-menu-header">
        <UserAvatar src={access.image} large/>
        <div>
          <strong>{access.name}</strong>
          <code>Discord ID: {access.discordId}</code>
        </div>
      </div>
      <div className="user-menu-statuses">
        <span className={access.allowed ? "user-status ok" : "user-status bad"}>
          {access.allowed ? <Check size={14} /> : <X size={14} />}
          {access.allowed ? "Доступ к Dashboard разрешён" : "Доступ к Dashboard запрещён"}
        </span>
        <span className={access.canManage ? "user-status ok" : "user-status bad"}>
          {access.canManage ? <ShieldCheck size={14} /> : <X size={14} />}
          {access.canManage ? "Есть права на добавление и редактирование" : "Нет прав на добавление и редактирование"}
        </span>
      </div>
      {access.isAdmin && <AppLink className="btn" href="/admin">Админ панель <ShieldCheck size={15} /></AppLink>}
      {access.allowed && access.canManage && <AppLink className="btn" href="/dashboard">Панель управления <ArrowRight size={15} /></AppLink>}
      {signOutError && <p className="error-note" role="alert">⚠ {signOutError}</p>}
      <button type="button" className="btn danger" onClick={() => void signOut()} disabled={busy}>
        <LogOut size={15} />{busy ? "Выход…" : "Выйти из аккаунта"}
      </button>
    </div>}
  </div>;
}
