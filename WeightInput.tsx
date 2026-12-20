import React, { useState } from "react";

type Props = {
  value: string;
  name?: "initial" | "target";
  onSave?: (weight: string) => void;
};

// Храним десятичную точку для совместимости с уже записанными днями.
export function normalizeWeight(raw: string) {
  return raw.trim().replace(",", ".").replace(/^(\d+)\.$/, "$1");
}

export function WeightInput({ value, name, onSave }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  return (
    <>
      <input
        name={name}
        type="text"
        inputMode="decimal"
        placeholder={name ? undefined : "—"}
        required={!!name}
        aria-invalid={!!error}
        value={draft ?? value.replace(".", ",")}
        onChange={(e) => {
          const raw = e.target.value;
          const number = normalizeWeight(raw);
          const valid =
            /^\d+(\.\d)?$/.test(number) &&
            Number.isFinite(+number) &&
            +number >= (name ? 0.1 : 0);
          const message =
            raw && !valid ? "Укажите вес в кг, например 75 или 75,5" : "";
          setDraft(raw);
          setError(message);
          e.target.setCustomValidity(message);
          if (!raw || valid) onSave?.(number);
        }}
        onBlur={() => {
          if (!error && !name) setDraft(null);
        }}
      />
      {error && <span className="weight-error" role="alert">{error}</span>}
    </>
  );
}
