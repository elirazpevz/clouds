import { useEffect, useId, useRef, useState } from "react";

export interface SoftSelectOption {
  value: string;
  label: string;
  swatch?: string;
}

interface Props {
  values: string[];
  onChange: (values: string[]) => void;
  options: SoftSelectOption[];
  placeholder: string;
  ariaLabel: string;
  align?: "left" | "right";
  className?: string;
}

export function SoftSelect({
  values,
  onChange,
  options,
  placeholder,
  ariaLabel,
  align = "left",
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();

  const selectedOptions = options.filter((o) => values.includes(o.value));
  const menuItems: { isAll: boolean; value: string; label: string; swatch?: string }[] = [
    { isAll: true, value: "", label: placeholder },
    ...options.map((o) => ({ isAll: false, ...o })),
  ];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggleMenu = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) setActiveIndex(0);
      return next;
    });
  };

  const toggleValue = (val: string) => {
    if (val === "") {
      onChange([]);
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (menuItems.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(menuItems.length > 1 ? 1 : 0);
      } else {
        setActiveIndex((i) => (i + 1) % menuItems.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(menuItems.length - 1);
      } else {
        setActiveIndex((i) => (i - 1 + menuItems.length) % menuItems.length);
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
      } else if (activeIndex >= 0 && menuItems[activeIndex]) {
        toggleValue(menuItems[activeIndex].value);
      } else {
        setOpen(false);
      }
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const swatchesToShow = selectedOptions.filter((o) => o.swatch).slice(0, 2);

  return (
    <div
      ref={wrapRef}
      className={`soft-select-wrap ${open ? "is-open" : ""} ${className ?? ""}`.trim()}
    >
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        className={`soft-select-trigger ${selectedOptions.length > 0 ? "has-value" : ""}`}
        onClick={toggleMenu}
        onKeyDown={handleKeyDown}
      >
        <span className="soft-select-value">
          {swatchesToShow.length > 0 && (
            <span className="soft-select-swatches" aria-hidden="true">
              {swatchesToShow.map((s) => (
                <span key={s.value} className="mood-swatch" style={{ background: s.swatch }} />
              ))}
            </span>
          )}
          <span className="soft-select-label">
            {selectedOptions.length === 0 ? placeholder : selectedOptions[0].label}
          </span>
          {selectedOptions.length >= 2 && (
            <span className="soft-select-count">+{selectedOptions.length - 1}</span>
          )}
        </span>
        <svg
          className="soft-select-chevron"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          aria-multiselectable="true"
          className={`soft-select-menu ${align === "right" ? "align-right" : ""}`}
        >
          {menuItems.map((opt, idx) => {
            const isSelected = opt.isAll ? values.length === 0 : values.includes(opt.value);
            const isActive = idx === activeIndex;
            return (
              <li
                key={opt.isAll ? "__all" : opt.value}
                role="option"
                aria-selected={isSelected}
                className={`soft-select-option ${opt.isAll ? "is-all" : ""} ${isSelected ? "selected" : ""} ${isActive ? "active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggleValue(opt.value)}
              >
                <span className="soft-select-option-main">
                  {!opt.isAll && (
                    <span
                      className={`soft-select-checkbox ${isSelected ? "checked" : ""}`}
                      aria-hidden="true"
                    >
                      {isSelected ? "✓" : ""}
                    </span>
                  )}
                  {opt.swatch && (
                    <span className="mood-swatch" style={{ background: opt.swatch }} aria-hidden="true" />
                  )}
                  <span>{opt.label}</span>
                </span>
                {opt.isAll && isSelected && (
                  <span className="soft-select-check" aria-hidden="true">✦</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
