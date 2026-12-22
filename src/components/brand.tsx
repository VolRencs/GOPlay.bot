import NextLink from "next/link.js";
import NextImage from "next/image.js";

export const AppLink = NextLink;
export const AppImage = NextImage;

export function Brand({ href = "/" }: { href?: string }) {
  return <AppLink className="brand" href={href}>
    <AppImage src="/bot-logo.avif" alt="" width={32} height={32}/>
    <span>GOPlay</span>
  </AppLink>;
}
