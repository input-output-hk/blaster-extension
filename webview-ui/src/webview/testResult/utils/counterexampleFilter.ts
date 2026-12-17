export type DiscardedFilter = 'hide-discarded' | 'hide-non-discarded';

/** Turns an option on (replacing the other one), or off when it's already on. */
export const toggleFilter = (current: DiscardedFilter | null, option: DiscardedFilter): DiscardedFilter | null =>
  current === option ? null : option;

/** Lists the names of the variables used (not discarded) in at least one step. */
const getUsedNames = (steps: Array<CounterexampleStep>): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const step of steps) {
    for (const variable of step.variables) {
      if (!variable.discarded) names.add(variable.name);
    }
  }
  return names;
};

/**
 * Removes the filtered-out variables from every step. A variable counts as discarded only when every step
 * that lists it discards it. Keeps every step, so the table columns don't change.
 */
export const filterSteps = (
  steps: Array<CounterexampleStep>,
  filter: DiscardedFilter | null
): Array<CounterexampleStep> => {
  if (filter === null) return steps;
  const usedNames = getUsedNames(steps);
  const result: Array<CounterexampleStep> = [];
  for (const step of steps) {
    const variables: Array<CounterexampleVariable> = [];
    for (const variable of step.variables) {
      if (usedNames.has(variable.name) === (filter === 'hide-discarded')) variables.push(variable);
    }
    result.push({ ...step, variables });
  }
  return result;
};
