/** A source refused or blocked the run; the job stops and the CLI exits 2. */
export class SourceBlockedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SourceBlockedError';
  }
}
