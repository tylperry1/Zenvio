"use client";
import { useEffect, useId, useState } from "react";

const HEX_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Accepts #abc, abc, #aabbcc and aabbcc; always returns lowercase #rrggbb. */
export function normalizeHexColor(raw: string): string | null {
  const match = HEX_PATTERN.exec(raw.trim());
  if (!match) return null;
  const value = match[1].toLowerCase();
  return value.length === 3 ? `#${value.split("").map((c) => c + c).join("")}` : `#${value}`;
}

/**
 * Brand color control: the swatch is a real painted element (never a bare native input
 * that generic form styles can squeeze out of view), with native picker, hex entry and
 * validation. Valid edits are applied immediately so the live preview follows along.
 */
export function ColorField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value.toUpperCase());
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setText(value.toUpperCase());
    setInvalid(false);
  }, [value]);

  function commit(raw: string) {
    const hex = normalizeHexColor(raw);
    if (!hex) {
      setInvalid(true);
      return false;
    }
    setInvalid(false);
    setText(hex.toUpperCase());
    onChange(hex);
    return true;
  }

  return (
    <div className="ds-color-field">
      <label htmlFor={`${id}-hex`}>{label}</label>
      <div className={`ds-color-control${invalid ? " is-invalid" : ""}`}>
        <span className="ds-color-swatch" style={{ backgroundColor: value }}>
          <input
            type="color"
            aria-label={`${label} color picker`}
            value={value}
            disabled={disabled}
            onChange={(event) => commit(event.target.value)}
          />
        </span>
        <input
          id={`${id}-hex`}
          className="ds-color-hex"
          value={text}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          maxLength={7}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            const hex = normalizeHexColor(next);
            if (hex) {
              setInvalid(false);
              onChange(hex);
            }
          }}
          onBlur={() => commit(text)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(text);
            }
            if (event.key === "Escape") {
              setInvalid(false);
              setText(value.toUpperCase());
            }
          }}
        />
      </div>
      {invalid && (
        <span className="ds-color-error" id={`${id}-error`} role="alert">
          Enter a hex value such as #365CFF or #36C.
        </span>
      )}
    </div>
  );
}
