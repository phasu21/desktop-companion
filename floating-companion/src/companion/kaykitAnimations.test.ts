import { describe, expect, it } from 'vitest';

import { clipNameForCompanionState } from './kaykitAnimations';

describe('clipNameForCompanionState', () => {
  it('maps companion states to KayKit animation clip names', () => {
    expect(clipNameForCompanionState('idle')).toBe('Idle_A');
    expect(clipNameForCompanionState('typing')).toBe('Interact');
    expect(clipNameForCompanionState('clicking')).toBe('Hit_A');
    expect(clipNameForCompanionState('dragging')).toBe('Walking_A');
    expect(clipNameForCompanionState('sleeping')).toBe('Idle_B');
    expect(clipNameForCompanionState('waking')).toBe('Spawn_Ground');
  });
});
