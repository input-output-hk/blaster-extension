import { describe, expect, test } from 'vitest';
import { filterSteps, toggleFilter } from './counterexampleFilter';

/** Builds a variable with the given discarded flag. */
const variable = (name: string, discarded: boolean): CounterexampleVariable => ({ name, type: 'Int', value: '1', discarded });

/** Lists the variable names of each step. */
const getNames = (steps: Array<CounterexampleStep>): Array<Array<string>> =>
  steps.map(step => step.variables.map(({ name }) => name));

const steps: Array<CounterexampleStep> = [
  { stepNumber: 0, variables: [variable('fee', false), variable('policyId', true), variable('validityStart', true)] },
  { stepNumber: 1, variables: [variable('fee', false), variable('policyId', false), variable('validityStart', true)] },
  { stepNumber: 2, variables: [variable('fee', false)] }
];

describe('filterSteps', () => {
  test('keeps every variable without a filter', () => {
    expect(filterSteps(steps, null)).toEqual(steps);
  });

  test('hides only the variables discarded in every step that lists them', () => {
    expect(getNames(filterSteps(steps, 'hide-discarded'))).toEqual([['fee', 'policyId'], ['fee', 'policyId'], ['fee']]);
  });

  test('hides the variables used in any step, keeping steps left without variables', () => {
    expect(getNames(filterSteps(steps, 'hide-non-discarded'))).toEqual([['validityStart'], ['validityStart'], []]);
  });
});

describe('toggleFilter', () => {
  test('turns an option on, off, and replaces the other one', () => {
    expect(toggleFilter(null, 'hide-discarded')).toBe('hide-discarded');
    expect(toggleFilter('hide-discarded', 'hide-discarded')).toBeNull();
    expect(toggleFilter('hide-discarded', 'hide-non-discarded')).toBe('hide-non-discarded');
  });
});
