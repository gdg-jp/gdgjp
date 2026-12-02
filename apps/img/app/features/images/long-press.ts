import { useTimeout } from "@gdgjp/gdg-lib/react";
import { type MouseEvent, type PointerEvent, useCallback, useRef } from "react";

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE_PX = 10;

type Press = { x: number; y: number };

export function useLongPress(onLongPress: (id: string) => void) {
  const timeout = useTimeout();
  const press = useRef<Press | null>(null);
  const firedFor = useRef<string | null>(null);
  const lastPointer = useRef<string>("mouse");

  const cancel = useCallback(() => {
    timeout.cancel();
    press.current = null;
  }, [timeout]);

  return useCallback(
    (id: string) => ({
      onPointerDown(event: PointerEvent<HTMLElement>) {
        lastPointer.current = event.pointerType;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        cancel();
        firedFor.current = null;
        press.current = { x: event.clientX, y: event.clientY };
        timeout.start(() => {
          press.current = null;
          firedFor.current = id;
          navigator.vibrate?.(10);
          onLongPress(id);
        }, LONG_PRESS_MS);
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const start = press.current;
        if (!start) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_TOLERANCE_PX) {
          cancel();
        }
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu(event: MouseEvent<HTMLElement>) {
        if (lastPointer.current !== "mouse") event.preventDefault();
      },
      consumeLongPress() {
        const fired = firedFor.current === id;
        firedFor.current = null;
        return fired;
      },
    }),
    [cancel, onLongPress, timeout],
  );
}
