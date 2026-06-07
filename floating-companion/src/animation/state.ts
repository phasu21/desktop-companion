export type CompanionState =
  | 'idle'
  | 'typing'
  | 'clicking'
  | 'dragging'
  | 'sleeping'
  | 'waking';

export type NormalizedInput =
  | { type: 'key_press' }
  | { type: 'mouse_click' }
  | { type: 'pointer_move' }
  | { type: 'drag_start' }
  | { type: 'drag_end' }
  | { type: 'idle' }
  | { type: 'activity_resume' };

const TYPING_DURATION = 0.5;
const IDLE_TO_SLEEP = 10;
const SLEEP_TO_WAKE = 2;
const WAKE_TO_IDLE = 1;

export class AnimationStateMachine {
  state: CompanionState = 'idle';
  private stateTimer = 0;

  tick(deltaSeconds: number): void {
    this.stateTimer += deltaSeconds;

    if (this.state === 'dragging') {
      return;
    }

    if (this.state === 'typing' || this.state === 'clicking') {
      if (this.stateTimer >= TYPING_DURATION) {
        this.state = 'idle';
        this.stateTimer = 0;
      }
      return;
    }

    if (this.state === 'idle' && this.stateTimer >= IDLE_TO_SLEEP) {
      this.state = 'sleeping';
      this.stateTimer = 0;
      return;
    }

    if (this.state === 'sleeping' && this.stateTimer >= SLEEP_TO_WAKE) {
      this.state = 'waking';
      this.stateTimer = 0;
      return;
    }

    if (this.state === 'waking' && this.stateTimer >= WAKE_TO_IDLE) {
      this.state = 'idle';
      this.stateTimer = 0;
    }
  }

  handle(event: NormalizedInput): void {
    switch (event.type) {
      case 'key_press':
        if (this.state !== 'dragging') {
          this.state = 'typing';
          this.stateTimer = 0;
        }
        break;
      case 'mouse_click':
        if (this.state !== 'dragging') {
          this.state = 'clicking';
          this.stateTimer = 0;
        }
        break;
      case 'drag_start':
        this.state = 'dragging';
        this.stateTimer = 0;
        break;
      case 'drag_end':
        this.state = 'idle';
        this.stateTimer = 0;
        break;
      case 'activity_resume':
        if (this.state === 'sleeping' || this.state === 'waking') {
          this.state = 'idle';
          this.stateTimer = 0;
        }
        break;
      case 'idle':
      case 'pointer_move':
        break;
    }
  }
}
