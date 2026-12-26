import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SoftSelect, type SoftSelectOption } from "../components/SoftSelect";

const OPTIONS: SoftSelectOption[] = [
  { value: "Cu", label: "Cumulus" },
  { value: "Ci", label: "Cirrus" },
  { value: "Cb", label: "Cumulonimbus" },
];

function ControlledMultiSelect({ initial = [] as string[], onSpy = vi.fn() }) {
  const [values, setValues] = useState<string[]>(initial);
  return (
    <SoftSelect
      values={values}
      onChange={(next) => {
        setValues(next);
        onSpy(next);
      }}
      options={OPTIONS}
      placeholder="All cloud types"
      ariaLabel="Filter by cloud type"
    />
  );
}

describe("SoftSelect (multi-select)", () => {
  it("shows placeholder when empty and displays label + count pill when multiple selected", () => {
    const { rerender } = render(
      <SoftSelect
        values={[]}
        onChange={vi.fn()}
        options={OPTIONS}
        placeholder="All cloud types"
        ariaLabel="Filter by cloud type"
      />
    );
    const trigger = screen.getByRole("combobox", { name: "Filter by cloud type" });
    expect(trigger).toHaveTextContent("All cloud types");

    rerender(
      <SoftSelect
        values={["Cu", "Ci"]}
        onChange={vi.fn()}
        options={OPTIONS}
        placeholder="All cloud types"
        ariaLabel="Filter by cloud type"
      />
    );
    expect(trigger).toHaveTextContent("Cumulus");
    expect(trigger).toHaveTextContent("+1");
  });

  it("toggles multiple options while keeping the listbox open, and clears with All option", async () => {
    const user = userEvent.setup();
    const onSpy = vi.fn();
    render(<ControlledMultiSelect onSpy={onSpy} />);

    const trigger = screen.getByRole("combobox", { name: "Filter by cloud type" });
    await user.click(trigger);

    const listbox = screen.getByRole("listbox", { name: "Filter by cloud type" });
    expect(listbox).toHaveAttribute("aria-multiselectable", "true");

    await user.click(screen.getByRole("option", { name: "Cumulus" }));
    expect(onSpy).toHaveBeenLastCalledWith(["Cu"]);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "Cumulonimbus" }));
    expect(onSpy).toHaveBeenLastCalledWith(["Cu", "Cb"]);
    expect(trigger).toHaveTextContent("Cumulus");
    expect(trigger).toHaveTextContent("+1");

    // Unselect Cumulus
    await user.click(screen.getByRole("option", { name: /Cumulus/ }));
    expect(onSpy).toHaveBeenLastCalledWith(["Cb"]);

    // Clicking "All cloud types" clears and closes
    await user.click(screen.getByRole("option", { name: /All cloud types/ }));
    expect(onSpy).toHaveBeenLastCalledWith([]);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("supports keyboard navigation with ArrowDown and Enter", async () => {
    const user = userEvent.setup();
    const onSpy = vi.fn();
    render(<ControlledMultiSelect onSpy={onSpy} />);

    const trigger = screen.getByRole("combobox", { name: "Filter by cloud type" });
    trigger.focus();
    // ArrowDown opens at index 1 (Cumulus), next ArrowDown moves to index 2 (Cirrus), Enter toggles Cirrus
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(onSpy).toHaveBeenLastCalledWith(["Ci"]);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("closes on Escape and outside click", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <span>Outside area</span>
        <ControlledMultiSelect />
      </div>
    );

    const trigger = screen.getByRole("combobox", { name: "Filter by cloud type" });

    await user.click(trigger);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    await user.click(trigger);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.click(screen.getByText("Outside area"));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
