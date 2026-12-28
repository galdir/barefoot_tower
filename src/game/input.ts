import type { PlayerInput } from '../sim/index.js';

export interface InputController {
  readInput(): PlayerInput;
  neutralize(): void;
  setJoystickValue(value: number): void;
  setJoystickVector(x: number, y: number): void;
  setJumpButton(pressed: boolean): void;
  setFireButton(pressed: boolean): void;
  setMouseFireHeld(pressed: boolean): void;
  requestFire(): void;
  cancelGrenade(): void;
  selectElevatorFloor(floorIndex: number): void;
  selectRoofExtraction(): void;
  cancelTransport(): void;
  dispose(): void;
}

export function createInputController(): InputController {
  let leftHeld = false;
  let rightHeld = false;
  let upHeld = false;
  let downHeld = false;
  let keyJumpHeld = false;
  let keyFireHeld = false;
  let joystickX = 0;
  let joystickY = 0;
  let touchJumpHeld = false;
  let touchFireHeld = false;
  let mouseFireHeld = false;
  let pendingFire = false;
  let pendingCancelGrenade = false;
  let pendingElevatorFloor: number | null = null;
  let pendingRoofExtraction = false;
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
      case 'KeyJ':
      case 'Enter':
        event.preventDefault();
        keyFireHeld = true;
        pendingFire = true;
        break;
      case 'KeyK':
      case 'ShiftLeft':
      case 'ShiftRight':
        cancelGrenade();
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
      case 'KeyJ':
      case 'Enter':
        keyFireHeld = false;
        break;
      default:
        break;
    }
  };

  const cancelGrenade = () => {
    keyFireHeld = false;
    touchFireHeld = false;
    mouseFireHeld = false;
    pendingFire = false;
    pendingCancelGrenade = true;
  };

  const neutralize = () => {
    leftHeld = false;
    rightHeld = false;
    upHeld = false;
    downHeld = false;
    keyJumpHeld = false;
    keyFireHeld = false;
    joystickX = 0;
    joystickY = 0;
    touchJumpHeld = false;
    touchFireHeld = false;
    mouseFireHeld = false;
    pendingFire = false;
    pendingCancelGrenade = true;
    pendingElevatorFloor = null;
    pendingRoofExtraction = false;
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
      const fireHeld = keyFireHeld || touchFireHeld || mouseFireHeld;
      const fire = pendingFire || fireHeld;
      const cancelGrenade = pendingCancelGrenade;
      const selectElevatorFloor = pendingElevatorFloor;
      const selectRoofExtraction = pendingRoofExtraction;
      const cancelTransport = pendingCancelTransport;
      pendingFire = false;
      pendingCancelGrenade = false;
      pendingElevatorFloor = null;
      pendingRoofExtraction = false;
      pendingCancelTransport = false;
      return {
        moveX: Math.max(-1, Math.min(1, moveX)),
        moveY: Math.max(-1, Math.min(1, moveY)),
        jump: keyJumpHeld || touchJumpHeld,
        fire,
        fireHeld,
        cancelGrenade,
        selectElevatorFloor,
        selectRoofExtraction,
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
    setFireButton(pressed: boolean) {
      touchFireHeld = pressed;
      if (pressed) {
        pendingFire = true;
      }
    },
    setMouseFireHeld(pressed: boolean) {
      mouseFireHeld = pressed;
      if (pressed) {
        pendingFire = true;
      }
    },
    requestFire() {
      pendingFire = true;
    },
    cancelGrenade,
    selectElevatorFloor(floorIndex: number) {
      pendingElevatorFloor = floorIndex;
      pendingRoofExtraction = false;
      pendingCancelTransport = false;
    },
    selectRoofExtraction() {
      pendingElevatorFloor = null;
      pendingRoofExtraction = true;
      pendingCancelTransport = false;
    },
    cancelTransport() {
      pendingElevatorFloor = null;
      pendingRoofExtraction = false;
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
