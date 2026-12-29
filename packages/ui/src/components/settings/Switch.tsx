interface Props {
  id?: string;
  label: string;
  checked: boolean;
  /** Stands for several settings, and only some are on. */
  mixed?: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}

export function Switch({ id, label, checked, mixed = false, disabled, onChange }: Props) {
  return (
    <input
      id={id}
      ref={(el) => { if (el) el.indeterminate = mixed; }}
      type="checkbox"
      role="switch"
      className="roles-switch"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}
