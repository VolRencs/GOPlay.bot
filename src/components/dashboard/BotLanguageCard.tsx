"use client";

import { CardHeader, Select, settingsGate } from "./ui.tsx";
import type { LangCode, LangDto } from "#contracts/dashboard.ts";
import { useSettingsTab } from "./useSettingsTab.ts";

export function BotLanguageCard() {
  const { value, setValue, saved, loadError, reload, saving } = useSettingsTab<LangDto, LangCode>({
    initial: "ru",
    fromGet: data => data.lang,
    toBody: lang => ({ lang }),
    loadError: "Не удалось загрузить язык бота.",
    saveError: "Не удалось сохранить язык бота.",
    savedMessage: "Язык сообщений бота сохранён.",
    settingsKey: "lang",
  });
  if (loadError || saved === null) return settingsGate(loadError, saved !== null, reload);
  return (
    <article className="card settings-card">
      <CardHeader title="Язык бота" muted="Язык ответов бота в Discord."/>
      <Select value={value} onChange={next => setValue(next === "en" ? "en" : "ru")} disabled={saving} ariaLabel="Язык сообщений бота"
        options={[{ value: "ru", label: "Русский" }, { value: "en", label: "English" }]}/>
    </article>
  );
}
