import { describe, expect, it } from 'vitest';
import { AnimationStateMachine } from './state';

describe('AnimationStateMachine', () => {
  it('transitions to typing on key press', () => {
    const fsm = new AnimationStateMachine();
    fsm.handle({ type: 'key_press' });
    expect(fsm.state).toBe('typing');
  });

  it('returns to idle after typing timeout', () => {
    const fsm = new AnimationStateMachine();
    fsm.handle({ type: 'key_press' });
    fsm.tick(0.6);
    expect(fsm.state).toBe('idle');
  });

  it('enters sleeping after idle timeout', () => {
    const fsm = new AnimationStateMachine();
    fsm.tick(10.1);
    expect(fsm.state).toBe('sleeping');
  });

  it('forces dragging state until drag end', () => {
    const fsm = new AnimationStateMachine();
    fsm.handle({ type: 'drag_start' });
    fsm.tick(5);
    expect(fsm.state).toBe('dragging');
    fsm.handle({ type: 'drag_end' });
    expect(fsm.state).toBe('idle');
  });
});
