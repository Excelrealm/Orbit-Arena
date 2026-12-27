export default function ConnectionBadge({ status }) {
  const label =
    status === 'online' ? 'Online' :
    status === 'reconnecting' ? 'Reconnecting…' : 'Offline';

  return <span className={`conn conn-${status}`}>{label}</span>;
}