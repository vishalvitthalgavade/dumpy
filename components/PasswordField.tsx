"use client";

import { useState } from "react";
import { EyeIcon, EyeOffIcon } from "@/components/Icons";

export function PasswordField({
  autoFocus = true,
  name = "password"
}: {
  autoFocus?: boolean;
  name?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field-wrap">
      <input
        autoComplete="current-password"
        autoFocus={autoFocus}
        className="input password-input"
        name={name}
        required
        type={visible ? "text" : "password"}
      />
      <button
        aria-label={visible ? "Hide password" : "Show password"}
        className="icon-btn ghost password-toggle-btn"
        onClick={() => setVisible((prev) => !prev)}
        title={visible ? "Hide password" : "Show password"}
        type="button"
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}
