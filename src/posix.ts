import { sep } from "node:path";

/** A file path with `/` separators, so output and globs read the same on every platform. */
export const toPosix = (path: string): string => path.split(sep).join("/");
