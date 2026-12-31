import { createDemoSource } from "@/lib/demo/source";
import type { DataSource } from "./client";
import { createHttpSource } from "./http";

export const api: DataSource =
  process.env.NEXT_PUBLIC_DATA_SOURCE === "demo" ? createDemoSource() : createHttpSource();
