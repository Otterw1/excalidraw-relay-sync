export class Logger {
  warn(...args: unknown[]): void {
    console.warn("[Synqra Relay]", ...args);
  }

  error(...args: unknown[]): void {
    console.error("[Synqra Relay]", ...args);
  }
}
