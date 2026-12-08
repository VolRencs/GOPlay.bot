import { Bot } from "lucide-react";
import { AppLink } from "#components/brand.tsx";

export default function NotFound() {
  return <main className="container page">
    <article className="card empty-state not-found-card">
      <span className="tile"><Bot size={20}/></span>
      <h1>Страница не найдена</h1>
      <p>Возможно, ссылка устарела или у вас нет доступа к этому разделу.</p>
      <AppLink className="btn" href="/dashboard">Вернуться в панель</AppLink>
    </article>
  </main>;
}
