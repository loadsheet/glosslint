// Runs test/dist.test.ts against the built dist/, what npm ships:
// `pnpm test:dist`, which builds first when src/ is newer than dist/.
import { defineConfig, mergeConfig } from "vite-plus";
import base from "../vite.config.ts";
import { buildDistIfStale } from "./build-dist.ts";

buildDistIfStale();

// mergeConfig would concatenate the base's include and exclude, which skip this file.
const config = mergeConfig(base, defineConfig({}));
config.test = { ...config.test, include: ["test/dist.test.ts"], exclude: [] };

export default config;
