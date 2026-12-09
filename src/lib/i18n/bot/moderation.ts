import { makeTr } from "../bot.ts";

export const trModeration = makeTr({
  noPermsTarget: { ru: "❌ Нельзя управлять этим пользователем: проверьте иерархию ролей.", en: "❌ Cannot moderate this user: check role hierarchy." },
  noPermsSelf: { ru: "❌ Недостаточно прав для этой команды.", en: "❌ You don't have permission to use this command." },
  noPermsGeneric: { ru: "❌ У бота недостаточно прав или ресурс был удалён.", en: "❌ The bot lacks permissions or the resource was deleted." },
  warnListEmpty: { ru: "Активных предупреждений нет.", en: "No active warnings." },
  clearwarnNeedTarget: { ru: "Укажите пользователя (user) или включите снятие всех предупреждений сервера (all).", en: "Specify a user (user) or enable clearing all server warnings (all)." },
  clearwarnExclusive: { ru: "Выберите что-то одно: пользователя (user) или все предупреждения сервера (all).", en: "Pick one: a user (user) or all server warnings (all)." },
  clearwarnNoneUser: { ru: "У пользователя {user} нет предупреждений.", en: "{user} has no warnings." },
  clearwarnDone: { ru: "✅ Снято предупреждений: {n}{target}.", en: "✅ Warnings cleared: {n}{target}." },
  targetAll: { ru: " (все на сервере)", en: " (whole server)" },
  purgeDone: { ru: "✅ Удалено {n}; сообщения старше 14 дней пропущены.", en: "✅ Deleted {n}; messages older than 14 days were skipped." },
  needTextChannel: { ru: "❌ Нужен текстовый канал.", en: "❌ A text channel is required." },
  channelUpdated: { ru: "✅ Настройки канала обновлены.", en: "✅ Channel settings updated." },
});
