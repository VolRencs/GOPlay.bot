"use client";

import { CardHeader, SaveButton, Select, settingsGate } from "./ui.tsx";
import type { LangCode, LangDto } from "#contracts/dashboard.ts";
import { useSettingsTab } from "./useSettingsTab.ts";

export function BotLanguageCard() {
  const { value, setValue, saved, dirty, loadError, reload, saving, saveNow } = useSettingsTab<LangDto, LangCode>({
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
      <CardHeader title="Язык сообщений бота"
        action={<SaveButton saving={saving} disabled={!dirty} onClick={saveNow}/>}/>
      <Select value={value} onChange={next => setValue(next === "en" ? "en" : "ru")} disabled={saving} ariaLabel="Язык сообщений бота"
        options={[{ value: "ru", label: "Русский" }, { value: "en", label: "English" }]}/>
    </article>
  );
}
