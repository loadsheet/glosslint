// Runs test/nuxt/e2e.test.ts, `nuxt prepare` then ESLint on examples/nuxt with the built module:
// `pnpm test:e2e`, which builds first when src/ is newer than dist/. It needs the example's
// dependencies, which `pnpm install --filter glosslint` leaves out, so it is not in `pnpm test`.
import { defineConfig, mergeConfig } from "vite-plus";
import base from "../vite.config.ts";
import { buildDistIfStale } from "./build-dist.ts";

buildDistIfStale();

// mergeConfig would concatenate the base's include and exclude, which skip this file.
const config = mergeConfig(base, defineConfig({}));
config.test = { ...config.test, include: ["test/nuxt/e2e.test.ts"], exclude: [] };

export default config;
