"use client";
import { useEffect } from "react";

/**
 * Publishes the visual viewport as `--app-vvh` (height) and `--app-vv-top`
 * (offset) on the document element. iOS Safari does not resize the layout
 * viewport when the keyboard opens, so fixed chat and support panels read these
 * variables to stay above the keyboard and inside the visible area.
 */
export function VisualViewportVars() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const apply = () => {
      root.style.setProperty("--app-vvh", `${Math.round(viewport.height)}px`);
      root.style.setProperty("--app-vv-top", `${Math.round(viewport.offsetTop)}px`);
    };
    apply();
    viewport.addEventListener("resize", apply);
    viewport.addEventListener("scroll", apply);
    return () => {
      viewport.removeEventListener("resize", apply);
      viewport.removeEventListener("scroll", apply);
      root.style.removeProperty("--app-vvh");
      root.style.removeProperty("--app-vv-top");
    };
  }, []);
  return null;
}
