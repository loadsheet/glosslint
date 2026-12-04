export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function inlineOptions(modules: unknown, name: string): Record<string, unknown> {
  if (!Array.isArray(modules)) return {};
  const entry = modules.find((entry) => Array.isArray(entry) && entry[0] === name);
  return isRecord(entry?.[1]) ? entry[1] : {};
}
