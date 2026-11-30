"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

interface BackToShelfButtonProps {
  className?: string;
}

export const SHELF_SCROLL_KEY = "dumpyard_shelf_scroll";
export const SHELF_RESTORE_KEY = "dumpyard_restore_scroll";

export function BackToShelfButton({
  className = "btn compact"
}: BackToShelfButtonProps) {
  const router = useRouter();

  useEffect(() => {
    router.prefetch("/");
  }, [router]);

  const handleBack = () => {
    try {
      window.sessionStorage.setItem(SHELF_RESTORE_KEY, "1");
    } catch {
      // ignore storage errors
    }

    router.push("/", { scroll: false });
  };

  return (
    <button className={className} onClick={handleBack} type="button">
      Back to shelf
    </button>
  );
}
