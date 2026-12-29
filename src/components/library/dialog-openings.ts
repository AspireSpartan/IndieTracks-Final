/**
 * Tells the add dialog's current opening from earlier ones. A save started in an earlier opening
 * (or before the dialog closed) must not show its result under a track the user opened later.
 */
export function createOpenings() {
  let latest = 0;
  return {
    /** Starts an opening. Every earlier one is stale from now on. */
    begin(): number {
      latest += 1;
      return latest;
    },
    /** Closing ends the opening too, so a save still running from it is stale. */
    end(): void {
      latest += 1;
    },
    isCurrent(opening: number): boolean {
      return opening === latest;
    },
  };
}
