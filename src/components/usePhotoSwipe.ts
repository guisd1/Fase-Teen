"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

export type PhotoDrag = { offset: number; direction: -1 | 1; settling: boolean };

export function usePhotoSwipe(count: number, onSwipe: (direction: -1 | 1) => void) {
  const start = useRef<{ id: number; x: number; y: number; width: number } | null>(null);
  const moved = useRef(false);
  const suppressClick = useRef(false);
  const animationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);
  const [drag, setDrag] = useState<PhotoDrag | null>(null);
  const [switching, setSwitching] = useState(false);

  useEffect(() => () => {
    clearTimeout(animationTimer.current);
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
  }, []);

  if (count < 2) return { drag: null, handlers: {} };

  const settle = (dx: number, width: number) => {
    const direction = dx < 0 ? 1 : -1;
    const commit = Math.abs(dx) >= Math.min(60, width * .25);
    setDrag({ offset: commit ? -direction * width : 0, direction, settling: true });
    animationTimer.current = setTimeout(() => {
      if (commit) {
        setSwitching(true);
        onSwipe(direction);
        frame.current = requestAnimationFrame(() => {
          frame.current = requestAnimationFrame(() => setSwitching(false));
        });
      }
      setDrag(null);
      animationTimer.current = undefined;
    }, 200);
  };

  return {
    drag,
    handlers: {
      "data-photo-swipe": true,
      "data-photo-dragging": drag || switching ? true : undefined,
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (animationTimer.current !== undefined) return;
        suppressClick.current = false;
        if (event.pointerType !== "touch") return;
        if (!event.isPrimary) {
          start.current = null;
          setDrag(null);
          return;
        }
        if (event.target instanceof Element && event.target.closest("button")) return;
        moved.current = false;
        start.current = { id: event.pointerId, x: event.clientX, y: event.clientY, width: event.currentTarget.clientWidth };
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const origin = start.current;
        if (!origin || origin.id !== event.pointerId) return;
        const dx = event.clientX - origin.x;
        const dy = event.clientY - origin.y;
        if (!moved.current) {
          if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
            start.current = null;
            return;
          }
          if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy) * 1.25) return;
          moved.current = true;
        }
        const offset = Math.max(-origin.width, Math.min(origin.width, dx));
        setDrag({ offset, direction: offset < 0 ? 1 : -1, settling: false });
      },
      onPointerCancel(event: PointerEvent<HTMLDivElement>) {
        if (start.current?.id !== event.pointerId) return;
        start.current = null;
        setDrag(null);
      },
      onPointerUp(event: PointerEvent<HTMLDivElement>) {
        const origin = start.current;
        if (!origin || origin.id !== event.pointerId) return;
        start.current = null;
        if (!moved.current) return;
        suppressClick.current = true;
        settle(event.clientX - origin.x, origin.width);
      },
      onClickCapture(event: MouseEvent<HTMLDivElement>) {
        if (!suppressClick.current || event.detail === 0) return;
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }
    }
  };
}
