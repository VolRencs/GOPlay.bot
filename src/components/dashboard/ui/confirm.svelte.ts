export type ConfirmTone = "default" | "danger";

type ConfirmItem = { message: string; confirmLabel: string; tone: ConfirmTone; resolve: (ok: boolean) => void };

let queue = $state<ConfirmItem[]>([]);

export const confirmState = {
  get queue() { return queue; },
};

export function confirmAction(message: string, confirmLabel: string, tone: ConfirmTone = "default"): Promise<boolean> {
  return new Promise(resolve => {
    queue = [...queue, { message, confirmLabel, tone, resolve }];
  });
}

export function closeConfirm(current: ConfirmItem, ok: boolean): void {
  queue = queue.filter(item => item !== current);
  current.resolve(ok);
}

export function clearConfirms(): void {
  const pending = queue;
  queue = [];
  for (const item of pending) item.resolve(false);
}

export async function confirmDiscard(dirty: boolean): Promise<boolean> {
  return !dirty || confirmAction("Несохранённые изменения будут потеряны. Сбросить их?", "Сбросить", "danger");
}
