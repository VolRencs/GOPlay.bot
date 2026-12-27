<script lang="ts">
  import EmojiPicker from "./EmojiPicker.svelte";
  import type { ServerEmoji } from "../types.ts";

  let { value, onChange, serverEmojis }: {
    value: string;
    onChange: (value: string) => void;
    serverEmojis: ServerEmoji[];
  } = $props();
</script>

<div class="role-emoji-field">
  <span class="field-label">Эмодзи</span>
  <EmojiPicker {value} {onChange} {serverEmojis} />
</div>
