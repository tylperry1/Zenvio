"use client";
import { useEffect } from "react";

/**
 * Publishes the visual viewport as CSS variables on the document element:
 * `--app-vvh` (height), `--app-vv-top` (offset), `--app-vvw` (width) and
 * `--app-vv-left` (offset). iOS Safari neither resizes the layout viewport when
 * the keyboard opens nor shrinks it when the page is zoomed, so fixed chat and
 * support panels read these variables to stay above the keyboard and inside the
 * visible area — including when Safari has zoomed the page in.
 */
export function VisualViewportVars() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const apply = () => {
      root.style.setProperty("--app-vvh", `${Math.round(viewport.height)}px`);
      root.style.setProperty("--app-vv-top", `${Math.round(viewport.offsetTop)}px`);
      root.style.setProperty("--app-vvw", `${Math.round(viewport.width)}px`);
      root.style.setProperty("--app-vv-left", `${Math.round(viewport.offsetLeft)}px`);
    };
    apply();
    viewport.addEventListener("resize", apply);
    viewport.addEventListener("scroll", apply);
    return () => {
      viewport.removeEventListener("resize", apply);
      viewport.removeEventListener("scroll", apply);
      root.style.removeProperty("--app-vvh");
      root.style.removeProperty("--app-vv-top");
      root.style.removeProperty("--app-vvw");
      root.style.removeProperty("--app-vv-left");
    };
  }, []);
  return null;
}
