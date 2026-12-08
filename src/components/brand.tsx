import NextLink from "next/link.js";
import NextImage from "next/image.js";
import type { ComponentProps, ComponentType } from "react";

// Next 16 + TS 7 resolve the default Link import as a namespace; keep the runtime
// component with an anchor-compatible type until the upstream typings are fixed.
export const AppLink = NextLink as unknown as ComponentType<ComponentProps<"a">>;
export const AppImage = NextImage as unknown as ComponentType<ComponentProps<"img"> & { priority?: boolean; sizes?: string }>;

export function Brand({ href = "/" }: { href?: string }) {
  return <AppLink className="brand" href={href}>
    <AppImage src="/bot-logo.avif" alt="" width={32} height={32}/>
    <span>GOPlay</span>
  </AppLink>;
}
