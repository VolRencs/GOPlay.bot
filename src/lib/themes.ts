export const THEMES = [
  { id: "base", label: "Базовая", preview: ["#06010d", "#0d0618", "#8b3dff", "#e935ff", "#d9b8ff", "#ff4fd8"] },
  { id: "newyear", label: "Новогодняя", preview: ["#030914", "#071426", "#3f8cff", "#5eead4", "#cfe8ff", "#7dd3fc"] },
  { id: "halloween", label: "Хеллоуинская", preview: ["#09050b", "#160b12", "#f97316", "#a855f7", "#ffd2a8", "#c084fc"] },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export const DEFAULT_THEME: ThemeId = "newyear";

export function isThemeId(value: string): value is ThemeId {
  return THEMES.some(theme => theme.id === value);
}

export function themeColor(id: ThemeId): string {
  const theme = THEMES.find(entry => entry.id === id)
    ?? THEMES.find(entry => entry.id === DEFAULT_THEME)!;
  return theme.preview[0];
}

export function applyDocumentTheme(theme: ThemeId): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColor(theme));
}
