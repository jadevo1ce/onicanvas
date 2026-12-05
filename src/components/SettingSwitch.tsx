export function SettingSwitch({ checked, onChange, label }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`oni-settings-switch${checked ? ' is-on' : ''}`}
    >
      <span className="oni-settings-switch-track" aria-hidden>
        <span className="oni-settings-switch-thumb" />
      </span>
    </button>
  );
}
