export function FormerAvatar({ size = 24 }: { size?: number }) {
  return <span className="avatar-former" aria-hidden="true" style={{ width: size, height: size }} />;
}
