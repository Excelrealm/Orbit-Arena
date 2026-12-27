export default function Avatar({ seed = '', name = '?', size = 40, avatarUrl }) {
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name || 'avatar'}
        width={size}
        height={size}
        className="avatar avatar-image"
        style={{ width: size, height: size }}
      />
    );
  }

  const hues = [210, 160, 280, 20, 340, 120];
  const n = parseInt(String(seed).slice(0, 6), 16) || 0;
  const hue = hues[n % hues.length];
  const initials = String(name || '?').slice(0, 2).toUpperCase();

  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: `hsl(${hue} 62% 46%)`,
      }}
    >
      {initials}
    </span>
  );
}