export function Switch({ id, label, checked, disabled, onChange }: { id?: string; label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return <input id={id} type="checkbox" role="switch" className="roles-switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />;
}
