import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInputController } from '../src/game/input.js';

type Listener = (event: unknown) => void;

function installDomStubs() {
  const winListeners = new Map<string, Set<Listener>>();
  const docListeners = new Map<string, Set<Listener>>();

  const add = (map: Map<string, Set<Listener>>, type: string, fn: Listener) => {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(fn);
  };
  const remove = (map: Map<string, Set<Listener>>, type: string, fn: Listener) => {
    map.get(type)?.delete(fn);
  };

  class FakeHTMLElement {
    tagName = 'DIV';
    isContentEditable = false;
  }

  const fakeWindow = {
    addEventListener: (type: string, fn: Listener) => add(winListeners, type, fn),
    removeEventListener: (type: string, fn: Listener) => remove(winListeners, type, fn),
    dispatch: (type: string, event: Record<string, unknown>) => {
      for (const fn of winListeners.get(type) ?? []) fn(event);
    },
  };

  const fakeDocument = {
    hidden: false,
    addEventListener: (type: string, fn: Listener) => add(docListeners, type, fn),
    removeEventListener: (type: string, fn: Listener) => remove(docListeners, type, fn),
  };

  (globalThis as Record<string, unknown>).window = fakeWindow;
  (globalThis as Record<string, unknown>).document = fakeDocument;
  (globalThis as Record<string, unknown>).HTMLElement = FakeHTMLElement;

  return {
    pressKey(code: string) {
      fakeWindow.dispatch('keydown', {
        code,
        target: new FakeHTMLElement(),
        preventDefault() {},
      });
    },
    releaseKey(code: string) {
      fakeWindow.dispatch('keyup', {
        code,
        target: new FakeHTMLElement(),
      });
    },
  };
}

describe('createInputController — cancelamento de granada por teclado', () => {
  let dom: ReturnType<typeof installDomStubs>;

  beforeEach(() => {
    dom = installDomStubs();
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
    delete (globalThis as Record<string, unknown>).document;
    delete (globalThis as Record<string, unknown>).HTMLElement;
  });

  it.each(['KeyK', 'ShiftLeft', 'ShiftRight'])(
    'cancela granada carregada sem consumo ao pressionar %s e limpa o estado de tiro',
    (cancelCode) => {
      const input = createInputController();
      try {
        dom.pressKey('KeyJ');
        let snap = input.readInput();
        expect(snap.fireHeld).toBe(true);
        expect(snap.cancelGrenade).toBe(false);

        dom.pressKey(cancelCode);
        snap = input.readInput();
        expect(snap.cancelGrenade).toBe(true);
        expect(snap.fireHeld).toBe(false);
        expect(snap.fire).toBe(false);

        // Next read does not keep repeating cancelGrenade
        snap = input.readInput();
        expect(snap.cancelGrenade).toBe(false);
      } finally {
        input.dispose();
      }
    },
  );
});
