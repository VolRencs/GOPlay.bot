import type { Handle } from "@sveltejs/kit/hooks";

const scriptSrc = process.env.NODE_ENV === "development"
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";
const csp = [
  "default-src 'self'",
  scriptSrc,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' https://discord.com https://cdn.discordapp.com${process.env.NODE_ENV === "development" ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": csp,
};

export const handle: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  const missing = Object.entries(securityHeaders).filter(([key]) => !response.headers.has(key));
  if (!missing.length) return response;
  const headers = new Headers(response.headers);
  for (const [key, value] of missing) headers.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};
