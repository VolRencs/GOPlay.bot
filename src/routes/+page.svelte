<script lang="ts">
  import { Bot, PanelsTopLeft, ShieldCheck, Sparkles, Tags, type LucideIcon } from "@lucide/svelte";
  import SiteHeader from "#components/SiteHeader.svelte";
  import "../styles/landing.css";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const features: { icon: LucideIcon; title: string; text: string }[] = [
    { icon: Sparkles, title: "Приветствия", text: "Текст, изображения и шаблоны для новых участников." },
    { icon: ShieldCheck, title: "Защита", text: "Настраиваемые правила против спама, ссылок и флуда." },
    { icon: Tags, title: "Роли", text: "Кнопки, меню и реакции для самостоятельного выбора ролей." },
    { icon: PanelsTopLeft, title: "Сообщения", text: "Embed-сообщения, медиа и сохранённые шаблоны." },
  ];
</script>

<svelte:head>
  <title>GOPlay — Discord-бот и панель управления</title>
</svelte:head>

<main class="container page landing">
  <SiteHeader access={data.access} landing />
  <section class="hero">
    <div>
      <p class="eyebrow">Discord-бот и панель управления</p>
      <h1>Управляйте сервером <span class="grad-text">проще.</span></h1>
      <p class="lead">Один бот и одна понятная панель: приветствия, автомодерация, роли, события, музыка и статистика.</p>
      <div class="hero-cta">
        <a class="btn lg" href={data.inviteUrl}><Bot size={18} />Добавить бота</a>
      </div>
    </div>
    <div class="hero-art">
      <img
        src="/mascot.avif"
        width={1024}
        height={1536}
        sizes="(max-width: 900px) 100vw, 460px"
        alt="Маскот GOPlay — аниме-котёнок в наушниках"
        fetchpriority="high"
      />
    </div>
  </section>
  <section class="features">
    <div class="section-head">
      <h2>Всё нужное — в одной панели</h2>
      <p>Настройте сообщество без десятка ботов и разрозненных команд.</p>
    </div>
    <div class="feature-grid">
      {#each features as feature (feature.title)}
        {const Icon = $derived(feature.icon)}
        <article class="card feature-card">
          <span class="tile"><Icon size={20} /></span>
          <h2>{feature.title}</h2>
          <p>{feature.text}</p>
        </article>
      {/each}
    </div>
  </section>
</main>
