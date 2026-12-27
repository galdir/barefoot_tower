import type { PlayerInput } from '../sim/index.js';

export interface InputController {
  readInput(): PlayerInput;
  neutralize(): void;
  setJoystickValue(value: number): void;
  setJoystickVector(x: number, y: number): void;
  setJumpButton(pressed: boolean): void;
  setAim(active: boolean, angle: number): void;
  cancelAim(): void;
  requestFire(angle?: number): void;
  selectElevatorFloor(floorIndex: number): void;
  cancelTransport(): void;
  dispose(): void;
}

export function createInputController(): InputController {
  let leftHeld = false;
  let rightHeld = false;
  let upHeld = false;
  let downHeld = false;
  let keyJumpHeld = false;
  let joystickX = 0;
  let joystickY = 0;
  let touchJumpHeld = false;
  let aimActive = false;
  let aimAngle = 0;
  let pendingCancel = false;
  let pendingFire = false;
  let pendingElevatorFloor: number | null = null;
  let pendingCancelTransport = false;

  const isTypingTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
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
      case 'KeyW':
      case 'ArrowUp':
        upHeld = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        downHeld = true;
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
      case 'KeyW':
      case 'ArrowUp':
        upHeld = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        downHeld = false;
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
    upHeld = false;
    downHeld = false;
    keyJumpHeld = false;
    joystickX = 0;
    joystickY = 0;
    touchJumpHeld = false;
    if (aimActive) {
      pendingCancel = true;
    }
    aimActive = false;
    pendingFire = false;
    pendingElevatorFloor = null;
    pendingCancelTransport = false;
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
      const keyboardY = (upHeld ? 1 : 0) - (downHeld ? 1 : 0);
      const moveX = Math.abs(joystickX) > 0.01 ? joystickX : keyboardX;
      const moveY = Math.abs(joystickY) > 0.01 ? joystickY : keyboardY;
      const fire = pendingFire && !pendingCancel;
      const aimCancel = pendingCancel;
      const selectElevatorFloor = pendingElevatorFloor;
      const cancelTransport = pendingCancelTransport;
      pendingFire = false;
      pendingCancel = false;
      pendingElevatorFloor = null;
      pendingCancelTransport = false;
      return {
        moveX: Math.max(-1, Math.min(1, moveX)),
        moveY: Math.max(-1, Math.min(1, moveY)),
        jump: keyJumpHeld || touchJumpHeld,
        aimActive,
        aimAngle,
        aimCancel,
        fire,
        selectElevatorFloor,
        cancelTransport,
      };
    },
    neutralize,
    setJoystickValue(value: number) {
      joystickX = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    },
    setJoystickVector(x: number, y: number) {
      joystickX = Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0;
      joystickY = Number.isFinite(y) ? Math.max(-1, Math.min(1, y)) : 0;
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
    selectElevatorFloor(floorIndex: number) {
      pendingElevatorFloor = floorIndex;
      pendingCancelTransport = false;
    },
    cancelTransport() {
      pendingElevatorFloor = null;
      pendingCancelTransport = true;
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', neutralize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}
