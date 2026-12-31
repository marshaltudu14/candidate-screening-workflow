"use client";
import { createContext, useContext } from "react";
import type { Settings } from "@/lib/api/types";

type App = {
  /** The server's time, or the demo clock. */
  now: number;
  maxAttempts: number;
  callsSimulated: boolean;
  /** All calling is paused. */
  paused: boolean;
  /** Inside calling hours now. */
  windowOpen: boolean;
  settings?: Settings;
  openUpload: (openingId?: string) => void;
};

export const AppContext = createContext<App>({
  now: 0, maxAttempts: 3, callsSimulated: false, paused: false, windowOpen: true, openUpload: () => {},
});
export const useApp = () => useContext(AppContext);
