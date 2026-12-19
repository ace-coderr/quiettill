"use client";

import dynamic from "next/dynamic";
import { InView } from "@/components/InView";

const Tiles = dynamic(() => import("./HomeLive").then((m) => m.LiveTilesPanel), { ssr: false });
const SplitLive = dynamic(() => import("./HomeLive").then((m) => m.SplitPanel), { ssr: false });

/** Live chain panels for the home page. Their code (chain reader, wallet, encryption SDK) loads when they come near the screen, not with the page. */
export function LiveTilesIsland() {
  return (
    <InView className="island-tiles">
      <Tiles />
    </InView>
  );
}

export function SplitIsland() {
  return (
    <InView className="island-split">
      <SplitLive />
    </InView>
  );
}
