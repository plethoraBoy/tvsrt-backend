// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuantityStepper } from "../src/quantity-stepper";

afterEach(cleanup);

describe("QuantityStepper", () => {
  it("is a labelled group with a live value and 44px controls", () => {
    const { container } = render(
      <QuantityStepper value={2} onChange={() => {}} label="Table 12 quantity" />
    );
    const group = screen.getByRole("group", { name: "Table 12 quantity" });
    expect(group.getAttribute("aria-label")).toBe("Table 12 quantity");
    expect(screen.getByText("2").getAttribute("aria-live")).toBe("polite");
    expect(container.querySelectorAll("button")).toHaveLength(2);
    for (const button of container.querySelectorAll("button")) {
      expect(button.className).toContain("size-11");
    }
  });

  it("clamps to min/max and blocks edits while loading", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <QuantityStepper value={1} min={1} max={3} onChange={onChange} />
    );
    expect(screen.getByRole("button", { name: "Decrease quantity" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Increase quantity" }));
    expect(onChange).toHaveBeenLastCalledWith(2);

    rerender(<QuantityStepper value={3} min={1} max={3} onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Increase quantity" }).disabled).toBe(true);

    rerender(<QuantityStepper value={3} min={1} max={3} onChange={onChange} loading />);
    expect(screen.getByRole("group").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("button", { name: "Decrease quantity" }).disabled).toBe(true);
  });

  it("exposes the error message and an editable numeric input", () => {
    render(
      <QuantityStepper
        value={2}
        min={1}
        onChange={() => {}}
        editable
        error="Quantity is required"
      />
    );
    expect(screen.getByRole("spinbutton")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Quantity is required");
    expect(screen.getByRole("group").getAttribute("aria-invalid")).toBe("true");
  });
});

