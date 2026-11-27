// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";
import { ToastProvider, useToast } from "../src/toast";

afterEach(cleanup);

function ToastTrigger() {
  const { toast } = useToast();
  return (
    <button type="button" onClick={() => toast({ title: "Saved", tone: "success" })}>
      notify
    </button>
  );
}

describe("ToastProvider", () => {
  it("mounts with the supplied viewport label without throwing", () => {
    expect(() =>
      render(
        <ToastProvider label="Notifications" closeLabel="Close notification">
          <div>page content</div>
        </ToastProvider>
      )
    ).not.toThrow();
  });

  it("keeps the viewport label when a toast is enqueued", () => {
    render(
      <ToastProvider label="Notifications" closeLabel="Close notification">
        <ToastTrigger />
      </ToastProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "notify" }));
    expect(screen.getByText("Saved")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Notifications" })).toBeTruthy();
  });
});
