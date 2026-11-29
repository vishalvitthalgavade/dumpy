"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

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

      event.preventDefault();
      cleanupRef.current?.();

      const startSnapshot = [...items];
      let currentOrder = [...startSnapshot];
      setDraggingId(id);
      setDraftOrder(currentOrder);

      const handleMove = (moveEvent: PointerEvent) => {
        if (moveEvent.cancelable) {
          moveEvent.preventDefault();
        }

        const currentIndex = currentOrder.findIndex((item) => item.id === id);
        if (currentIndex < 0) return;

        let targetIndex = currentIndex;
        for (let i = 0; i < currentOrder.length; i += 1) {
          const el = cardRefs.current.get(currentOrder[i].id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          if (moveEvent.clientY < midY) {
            targetIndex = i;
            break;
          }
          targetIndex = i;
        }

        if (targetIndex !== currentIndex) {
          const next = [...currentOrder];
          const [moved] = next.splice(currentIndex, 1);
          next.splice(targetIndex, 0, moved);
          currentOrder = next;
          setDraftOrder(next);
        }
      };

      const finish = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        cleanupRef.current = null;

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
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
      };
    },
    [enabled, items, onCommitOrder]
  );

  return {
    displayItems: draftOrder ?? items,
    draggingId,
    registerCard,
    startDrag
  };
}
