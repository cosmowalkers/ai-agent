"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { StickToBottomContext } from "use-stick-to-bottom";

// Keep the reader's current message in place while prepended replies finish
// rendering. User scroll intent ends preservation; a timer would race rendering.
export function useHistoryScrollAnchor(
  contextRef: RefObject<StickToBottomContext | null>,
  messages: unknown,
) {
  const preservation = useRef<{ restore: () => void; cancel: () => void } | null>(null);
  const cancel = useCallback(() => {
    preservation.current?.cancel();
    preservation.current = null;
  }, []);

  const capture = useCallback(() => {
    cancel();
    const context = contextRef.current;
    const scroller = context?.scrollRef.current;
    const content = context?.contentRef.current;
    if (!context || !scroller || !content) return;
    const controls = scroller.parentElement ?? scroller;
    const viewport = scroller.getBoundingClientRect();
    const anchor = Array.from(content.querySelectorAll<HTMLElement>(".chat-message"))
      .find((element) => element.getBoundingClientRect().bottom > viewport.top);
    if (!anchor) return;
    const top = anchor.getBoundingClientRect().top - viewport.top;
    let active = true;
    const restore = () => {
      if (!active || !anchor.isConnected) return;
      const delta = anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top - top;
      if (Math.abs(delta) < 0.5) return;
      context.stopScroll();
      // Use the library's setter so its scroll listener recognizes compensation.
      context.state.scrollTop = scroller.scrollTop + delta;
    };
    context.stopScroll();
    const observer = new ResizeObserver(restore);
    observer.observe(content);
    observer.observe(scroller);
    const release = () => {
      active = false;
      observer.disconnect();
      scroller.removeEventListener("wheel", cancel);
      scroller.removeEventListener("touchstart", cancel);
      controls.removeEventListener("pointerdown", cancel);
      controls.removeEventListener("keydown", cancel);
    };
    preservation.current = { restore, cancel: release };
    scroller.addEventListener("wheel", cancel, { passive: true });
    scroller.addEventListener("touchstart", cancel, { passive: true });
    controls.addEventListener("pointerdown", cancel, { passive: true });
    controls.addEventListener("keydown", cancel);
  }, [cancel, contextRef]);

  useLayoutEffect(() => { preservation.current?.restore(); }, [messages]);
  useEffect(() => cancel, [cancel]);
  return { capture, cancel };
}
