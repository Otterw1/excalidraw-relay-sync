/** The logging surface testable units accept instead of the concrete logger. */
export interface LogSink {
  debug(message: string, ...details: unknown[]): void;
  info(message: string, ...details: unknown[]): void;
  error(message: string, ...details: unknown[]): void;
}

/**
 * Minimal leveled logger.
 *
 * Every diagnostic the plugin emits goes through here so that debug output can
 * be turned off in settings without scattering conditionals across modules.
 */
export class Logger implements LogSink {
  private readonly prefix: string;
  private debugEnabled: boolean;

  constructor(prefix: string, debugEnabled = false) {
    this.prefix = prefix;
    this.debugEnabled = debugEnabled;
  }

  setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
  }

  debug(message: string, ...details: unknown[]): void {
    if (!this.debugEnabled) return;
    console.debug(`${this.prefix} ${message}`, ...details);
  }

  info(message: string, ...details: unknown[]): void {
    console.info(`${this.prefix} ${message}`, ...details);
  }

  error(message: string, ...details: unknown[]): void {
    console.error(`${this.prefix} ${message}`, ...details);
  }
}
