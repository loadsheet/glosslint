const SGR: Readonly<Record<string, readonly [open: number, close: number] | undefined>> = {
  bold: [1, 22],
  dim: [2, 22],
  red: [31, 39],
  green: [32, 39],
  cyan: [36, 39],
};

export function createStyle(enabled: boolean) {
  return (format: string | readonly string[], text: string): string => {
    if (!enabled) return text;
    let open = "";
    let close = "";
    for (const name of typeof format === "string" ? [format] : format) {
      const codes = SGR[name];
      if (!codes) continue;
      open += `\u001B[${codes[0]}m`;
      close = `\u001B[${codes[1]}m${close}`;
    }
    return open + text + close;
  };
}
