import type { PlayerInput } from '../sim/index.js';

export interface InputController {
  readInput(): PlayerInput;
  neutralize(): void;
  setJoystickValue(value: number): void;
  setJumpButton(pressed: boolean): void;
  setAim(active: boolean, angle: number): void;
  cancelAim(): void;
  requestFire(angle?: number): void;
  dispose(): void;
}

export function createInputController(): InputController {
  let leftHeld = false;
  let rightHeld = false;
  let keyJumpHeld = false;
  let joystickValue = 0;
  let touchJumpHeld = false;
  let aimActive = false;
  let aimAngle = 0;
  let pendingCancel = false;
  let pendingFire = false;

  const isTypingTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (isTypingTarget(event.target)) return;

    switch (event.code) {
      case 'KeyA':
      case 'ArrowLeft':
        leftHeld = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        rightHeld = true;
        break;
      case 'Space':
        event.preventDefault();
        keyJumpHeld = true;
        break;
      default:
        break;
    }
  };

  const onKeyUp = (event: KeyboardEvent) => {
    switch (event.code) {
      case 'KeyA':
      case 'ArrowLeft':
        leftHeld = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        rightHeld = false;
        break;
      case 'Space':
        keyJumpHeld = false;
        break;
      default:
        break;
    }
  };

  const neutralize = () => {
    leftHeld = false;
    rightHeld = false;
    keyJumpHeld = false;
    joystickValue = 0;
    touchJumpHeld = false;
    if (aimActive) {
      pendingCancel = true;
    }
    aimActive = false;
    pendingFire = false;
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      neutralize();
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', neutralize);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    readInput(): PlayerInput {
      const keyboardX = (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0);
      const moveX = Math.abs(joystickValue) > 0.01 ? joystickValue : keyboardX;
      const fire = pendingFire && !pendingCancel;
      const aimCancel = pendingCancel;
      pendingFire = false;
      pendingCancel = false;
      return {
        moveX: Math.max(-1, Math.min(1, moveX)),
        jump: keyJumpHeld || touchJumpHeld,
        aimActive,
        aimAngle,
        aimCancel,
        fire,
      };
    },
    neutralize,
    setJoystickValue(value: number) {
      joystickValue = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    },
    setJumpButton(pressed: boolean) {
      touchJumpHeld = pressed;
    },
    setAim(active: boolean, angle: number) {
      aimActive = active;
      if (Number.isFinite(angle)) {
        aimAngle = angle;
      }
      if (active) {
        pendingCancel = false;
      }
    },
    cancelAim() {
      aimActive = false;
      pendingFire = false;
      pendingCancel = true;
    },
    requestFire(angle?: number) {
      if (typeof angle === 'number' && Number.isFinite(angle)) {
        aimAngle = angle;
      }
      aimActive = false;
      pendingFire = true;
      pendingCancel = false;
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', neutralize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}
