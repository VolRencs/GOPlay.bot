import { makeTr } from "../bot.ts";

export const automodTr = makeTr({
  reason: { ru: "Автомодерация: {rule}", en: "AutoMod: {rule}" },
  blocked: { ru: "Сообщение заблокировано автомодерацией: {rule}", en: "Message blocked by AutoMod: {rule}" },
  trapReason: { ru: "Защищённый канал: сообщения разрешены только администраторам", en: "Protected channel: only administrators may write here" },
  trapTitle: { ru: "Trap-канал", en: "Trap channel" },
  noActions: { ru: "Только блокировка", en: "Block only" },
});
