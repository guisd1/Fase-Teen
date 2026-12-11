"use client";

import { useRef, type MouseEvent, type PointerEvent } from "react";

export function usePhotoSwipe(count: number, onSwipe: (direction: -1 | 1) => void) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);

  if (count < 2) return {};

  return {
    "data-photo-swipe": true,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      suppressClick.current = false;
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      if (event.target instanceof Element && event.target.closest("button")) return;
      start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    },
    onPointerCancel(event: PointerEvent<HTMLDivElement>) {
      if (start.current?.id === event.pointerId) start.current = null;
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const origin = start.current;
      if (!origin || origin.id !== event.pointerId) return;
      start.current = null;
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy) * 1.25) return;
      suppressClick.current = true;
      onSwipe(dx < 0 ? 1 : -1);
    },
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (!suppressClick.current || event.detail === 0) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  };
}
