"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export function useDragReorder<T extends { id: string }>({
  items,
  enabled,
  onCommitOrder
}: {
  items: T[];
  enabled: boolean;
  onCommitOrder: (reordered: T[]) => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [draftOrder, setDraftOrder] = useState<T[] | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const cleanupRef = useRef<(() => void) | null>(null);
  const pendingFlipRef = useRef<Map<string, number> | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const lastVisualTopRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const clearCardStyles = useCallback(() => {
    for (const el of cardRefs.current.values()) {
      el.style.transform = "";
      el.style.transition = "";
      el.style.willChange = "";
    }
  }, []);

  // FLIP animation for non-dragged sibling cards + keep held card locked to pointer
  useLayoutEffect(() => {
    const activeDragId = draggingIdRef.current;

    if (activeDragId && lastVisualTopRef.current !== null) {
      const draggedEl = cardRefs.current.get(activeDragId);
      if (draggedEl) {
        const delta = lastVisualTopRef.current - draggedEl.offsetTop;
        draggedEl.style.transition = "none";
        draggedEl.style.willChange = "transform";
        draggedEl.style.transform = `translate3d(0, ${delta}px, 0) scale(1.015)`;
      }
    }

    const prevTops = pendingFlipRef.current;
    if (!prevTops) return;
    pendingFlipRef.current = null;

    const animatedNodes: HTMLElement[] = [];
    for (const [cardId, prevTop] of prevTops.entries()) {
      if (cardId === activeDragId) continue;
      const el = cardRefs.current.get(cardId);
      if (!el) continue;
      const deltaY = prevTop - el.offsetTop;
      if (Math.abs(deltaY) < 0.5) continue;

      el.style.transition = "none";
      el.style.willChange = "transform";
      el.style.transform = `translate3d(0, ${deltaY}px, 0)`;
      animatedNodes.push(el);
    }

    if (animatedNodes.length > 0) {
      // Force reflow once before transitioning back to natural slot
      void animatedNodes[0].offsetHeight;
      for (const el of animatedNodes) {
        el.style.transition = "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = "translate3d(0, 0, 0)";
      }
    }
  }, [draftOrder]);

  const registerCard = useCallback((id: string) => {
    return (node: HTMLElement | null) => {
      if (node) {
        cardRefs.current.set(id, node);
      } else {
        cardRefs.current.delete(id);
      }
    };
  }, []);

  const startDrag = useCallback(
    (id: string, event: React.PointerEvent<HTMLElement>) => {
      if (!enabled) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;

      const draggedEl = cardRefs.current.get(id);
      if (!draggedEl) return;

      event.preventDefault();
      cleanupRef.current?.();

      const startSnapshot = [...items];
      let currentOrder = [...startSnapshot];

      const startTop = draggedEl.offsetTop;
      const draggedHeight = draggedEl.offsetHeight;
      const startClientY = event.clientY;
      const startScrollY = window.scrollY;
      let latestClientY = startClientY;
      let rafId = 0;

      const prevBodyCursor = document.body.style.cursor;
      const prevBodyUserSelect = document.body.style.userSelect;
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";

      draggingIdRef.current = id;
      lastVisualTopRef.current = startTop;
      setDraggingId(id);
      setDraftOrder(currentOrder);

      draggedEl.style.willChange = "transform";
      draggedEl.style.transition = "none";
      draggedEl.style.transform = "translate3d(0, 0, 0) scale(1.015)";

      const updateDragVisual = () => {
        rafId = 0;
        if (draggingIdRef.current !== id) return;

        // Auto-scroll smoothly near top/bottom viewport edges
        const edgeThreshold = 82;
        if (latestClientY < edgeThreshold) {
          const strength = Math.ceil(((edgeThreshold - latestClientY) / edgeThreshold) * 14);
          window.scrollBy(0, -strength);
        } else if (latestClientY > window.innerHeight - edgeThreshold) {
          const strength = Math.ceil(
            ((latestClientY - (window.innerHeight - edgeThreshold)) / edgeThreshold) * 14
          );
          window.scrollBy(0, strength);
        }

        const desiredVisualTop =
          startTop + (latestClientY - startClientY) + (window.scrollY - startScrollY);
        lastVisualTopRef.current = desiredVisualTop;

        const currentDraggedEl = cardRefs.current.get(id);
        if (currentDraggedEl) {
          const translateY = desiredVisualTop - currentDraggedEl.offsetTop;
          currentDraggedEl.style.transition = "none";
          currentDraggedEl.style.transform = `translate3d(0, ${translateY}px, 0) scale(1.015)`;
        }

        const currentIndex = currentOrder.findIndex((item) => item.id === id);
        if (currentIndex < 0) return;

        const draggedCenter = desiredVisualTop + draggedHeight / 2;
        let targetIndex = currentIndex;

        // Check swap upward or downward with adjacent/non-dragged items
        for (let i = 0; i < currentOrder.length; i += 1) {
          const siblingId = currentOrder[i].id;
          if (siblingId === id) continue;
          const siblingEl = cardRefs.current.get(siblingId);
          if (!siblingEl) continue;

          const siblingMid = siblingEl.offsetTop + siblingEl.offsetHeight / 2;
          if (i < currentIndex && draggedCenter < siblingMid) {
            targetIndex = i;
            break;
          }
          if (i > currentIndex && draggedCenter > siblingMid) {
            targetIndex = i;
          }
        }

        if (targetIndex !== currentIndex) {
          const snapshot = new Map<string, number>();
          for (const item of currentOrder) {
            const el = cardRefs.current.get(item.id);
            if (el) snapshot.set(item.id, el.offsetTop);
          }
          pendingFlipRef.current = snapshot;

          const next = [...currentOrder];
          const [moved] = next.splice(currentIndex, 1);
          next.splice(targetIndex, 0, moved);
          currentOrder = next;
          setDraftOrder(next);
        }

        // Keep auto-scrolling smoothly if pointer remains held near edge
        if (
          latestClientY < edgeThreshold ||
          latestClientY > window.innerHeight - edgeThreshold
        ) {
          rafId = window.requestAnimationFrame(updateDragVisual);
        }
      };

      const handleMove = (moveEvent: PointerEvent) => {
        if (moveEvent.cancelable) {
          moveEvent.preventDefault();
        }
        latestClientY = moveEvent.clientY;
        if (!rafId) {
          rafId = window.requestAnimationFrame(updateDragVisual);
        }
      };

      const finish = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        cleanupRef.current = null;

        document.body.style.cursor = prevBodyCursor;
        document.body.style.userSelect = prevBodyUserSelect;

        draggingIdRef.current = null;
        lastVisualTopRef.current = null;
        pendingFlipRef.current = null;
        clearCardStyles();

        setDraggingId(null);
        setDraftOrder(null);

        const changed = currentOrder.some(
          (item, index) => item.id !== startSnapshot[index]?.id
        );
        if (changed) {
          onCommitOrder(currentOrder);
        }
      };

      window.addEventListener("pointermove", handleMove, { passive: false });
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
      cleanupRef.current = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
        }
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        document.body.style.cursor = prevBodyCursor;
        document.body.style.userSelect = prevBodyUserSelect;
        draggingIdRef.current = null;
        lastVisualTopRef.current = null;
        pendingFlipRef.current = null;
        clearCardStyles();
      };
    },
    [clearCardStyles, enabled, items, onCommitOrder]
  );

  return {
    displayItems: draftOrder ?? items,
    draggingId,
    registerCard,
    startDrag
  };
}
