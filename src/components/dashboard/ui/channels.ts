import type { Channel } from "../types.ts";

export function channelOptions(channels: Channel[], emptyLabel: string) {
  return [{ value: "", label: emptyLabel }, ...channels.map(c => ({ value: c.id, label: `# ${c.name}` }))];
}
