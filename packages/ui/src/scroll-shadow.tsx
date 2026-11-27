"use client";

import * as React from "react";
import { cn } from "./cn";

export interface ScrollShadowProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Which axes should receive scroll indicators. */
  orientation?: "vertical" | "horizontal" | "both";
  /** Reserved size of each indicator band, in px or any CSS length. */
  size?: number | string;
  /** `auto` reveals an indicator only away from that edge; `always` whenever the axis can scroll. */
  visibility?: "auto" | "always";
}

interface ScrollEdges {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
}

const initialEdges: ScrollEdges = { top: false, bottom: false, left: false, right: false };

/**
 * Scroll container with subtle token-colored border indicators.
 * Exposes `data-scroll-top|bottom|left|right` on both the wrapper and the
 * scrollable element for styling and testing hooks.
 */
export const ScrollShadow = React.forwardRef<HTMLDivElement, ScrollShadowProps>(
  (
    {
      orientation = "vertical",
      size = 24,
      visibility = "auto",
      className,
      style,
      children,
      onScroll,
      ...props
    },
    forwardedRef
  ) => {
    const scrollerRef = React.useRef<HTMLDivElement | null>(null);
    const [edges, setEdges] = React.useState<ScrollEdges>(initialEdges);

    const setRefs = React.useCallback(
      (node: HTMLDivElement | null) => {
        scrollerRef.current = node;
        if (typeof forwardedRef === "function") forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      },
      [forwardedRef]
    );

    const update = React.useCallback(() => {
      const element = scrollerRef.current;
      if (!element) return;
      const { scrollTop, scrollHeight, clientHeight, scrollLeft, scrollWidth, clientWidth } =
        element;
      const next: ScrollEdges = {
        top: scrollTop > 1,
        bottom: scrollTop + clientHeight < scrollHeight - 1,
        left: scrollLeft > 1,
        right: scrollLeft + clientWidth < scrollWidth - 1,
      };
      setEdges((previous) =>
        previous.top === next.top &&
        previous.bottom === next.bottom &&
        previous.left === next.left &&
        previous.right === next.right
          ? previous
          : next
      );
    }, []);

    React.useLayoutEffect(() => {
      const element = scrollerRef.current;
      if (!element) return;
      update();

      element.addEventListener("scroll", update, { passive: true });
      window.addEventListener("resize", update);
      const observer =
        typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
      observer?.observe(element);
      Array.from(element.children).forEach((child) => observer?.observe(child));

      return () => {
        element.removeEventListener("scroll", update);
        window.removeEventListener("resize", update);
        observer?.disconnect();
      };
    }, [children, update]);

    const vertical = orientation === "vertical" || orientation === "both";
    const horizontal = orientation === "horizontal" || orientation === "both";
    const canTop = vertical && edges.top;
    const canBottom = vertical && edges.bottom;
    const canLeft = horizontal && edges.left;
    const canRight = horizontal && edges.right;
    const showTop = visibility === "always" ? edges.top || edges.bottom : canTop;
    const showBottom = visibility === "always" ? edges.top || edges.bottom : canBottom;
    const showLeft = visibility === "always" ? edges.left || edges.right : canLeft;
    const showRight = visibility === "always" ? edges.left || edges.right : canRight;
    const band = typeof size === "number" ? `${size}px` : size;

    const scrollHooks = {
      "data-scroll-top": String(canTop),
      "data-scroll-bottom": String(canBottom),
      "data-scroll-left": String(canLeft),
      "data-scroll-right": String(canRight),
    } as const;

    return (
      <div
        className={cn("ui-scroll-shadow relative", className)}
        style={style}
        {...scrollHooks}
        {...props}
      >
        <div
          ref={setRefs}
          className={cn(
            "ui-scroll-shadow__content h-full w-full [scrollbar-width:thin]",
            orientation === "vertical" && "overflow-x-hidden overflow-y-auto",
            orientation === "horizontal" && "overflow-x-auto overflow-y-hidden",
            orientation === "both" && "overflow-auto"
          )}
          {...scrollHooks}
          onScroll={(event) => {
            update();
            onScroll?.(event);
          }}
        >
          {children}
        </div>
        {vertical ? (
          <>
            <div
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-x-0 top-0 z-10 transition-opacity duration-150",
                showTop ? "opacity-100" : "opacity-0"
              )}
              style={{ height: band }}
            >
              <span className="block h-px w-full bg-line shadow-sm" />
            </div>
            <div
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-x-0 bottom-0 z-10 transition-opacity duration-150",
                showBottom ? "opacity-100" : "opacity-0"
              )}
              style={{ height: band }}
            >
              <span className="block h-px w-full bg-line shadow-sm" />
            </div>
          </>
        ) : null}
        {horizontal ? (
          <>
            <div
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-y-0 left-0 z-10 transition-opacity duration-150",
                showLeft ? "opacity-100" : "opacity-0"
              )}
              style={{ width: band }}
            >
              <span className="block h-full w-px bg-line shadow-sm" />
            </div>
            <div
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-y-0 right-0 z-10 transition-opacity duration-150",
                showRight ? "opacity-100" : "opacity-0"
              )}
              style={{ width: band }}
            >
              <span className="block h-full w-px bg-line shadow-sm" />
            </div>
          </>
        ) : null}
      </div>
    );
  }
);
ScrollShadow.displayName = "ScrollShadow";
