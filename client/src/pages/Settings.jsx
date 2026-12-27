import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { getSocket } from '../socket';
import { useAuth } from '../AuthContext';
import { useTheme } from '../ThemeContext';
import Avatar from '../components/Avatar';
import ThemeToggle from '../components/ThemeToggle';

const PRESET_AVATARS = [
  'monster', 'robot', 'fox', 'frog',
  'ghost', 'cat', 'alien', 'bear', 'banana',
];

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const AVATAR_SIZE_PX = 256;

function resizeImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose an image file.'));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      reject(new Error('Image is too large (max 2 MB).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not load image.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > AVATAR_SIZE_PX || height > AVATAR_SIZE_PX) {
          if (width >= height) {
            height = Math.round((height * AVATAR_SIZE_PX) / width);
            width = AVATAR_SIZE_PX;
          } else {
            width = Math.round((width * AVATAR_SIZE_PX) / height);
            height = AVATAR_SIZE_PX;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export default function Settings() {
  const { user, setUser } = useAuth();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const socket = getSocket();

  const [username, setUsername] = useState(user?.username || '');
  const [avatarPreview, setAvatarPreview] = useState(user?.avatarUrl || null);
  // undefined -> unchanged, null -> reset to seed,
  // { type: 'preset' | 'custom', value }
  const [pendingAvatar, setPendingAvatar] = useState(undefined);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!user) navigate('/auth');
  }, [user, navigate]);

  if (!user) return null;

  const trimmed = username.trim();
  const usernameChanged = trimmed !== user.username;
  const usernameValid = /^[A-Za-z0-9_-]{3,20}$/.test(trimmed);
  const avatarChanged = pendingAvatar !== undefined;
  const hasChanges = usernameChanged || avatarChanged;
  const canSave =
    hasChanges && (!usernameChanged || usernameValid) && !saving;

  function pickPreset(id) {
    setError('');
    setNotice('');
    setPendingAvatar({ type: 'preset', value: id });
    setAvatarPreview(`/avatars/${id}.svg`);
  }

  function resetToSeed() {
    setError('');
    setNotice('');
    setPendingAvatar(null);
    setAvatarPreview(null);
  }

  async function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setNotice('');
    try {
      const dataUrl = await resizeImage(file);
      setPendingAvatar({ type: 'custom', value: dataUrl });
      setAvatarPreview(dataUrl);
    } catch (err) {
      setError(err.message || 'Could not process image.');
    }
  }

  async function save() {
    if (!canSave) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const payload = {};
      if (usernameChanged) payload.username = trimmed;
      if (avatarChanged) payload.avatar = pendingAvatar;

      const data = await api('/profile', { method: 'PATCH', body: payload });

      setUser(data.user);
      socket.emit('session:profile-updated', {
        username: data.user.username,
        avatarUrl: data.user.avatarUrl ?? null,
      });
      setPendingAvatar(undefined);
      setNotice('Profile saved.');
    } catch (err) {
      setError(err.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="wrap stack gap-20 settings-page">
      <div className="row space-between wrap-row gap-12">
        <div>
          <h1>Settings</h1>
          <p className="muted small">Manage your profile and appearance.</p>
        </div>
        <ThemeToggle />
      </div>

      <section className="card stack gap-12">
        <h3>Profile</h3>

        <div className="row gap-12 settings-avatar-row">
          <Avatar
            seed={user.avatarSeed}
            name={usernameChanged ? trimmed : user.username}
            size={72}
            avatarUrl={avatarPreview}
          />
          <div className="stack gap-6 grow">
            <label className="field">
              <span>Username</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="3-20 chars: a-z 0-9 _ -"
                maxLength={20}
                autoComplete="off"
              />
            </label>
            {usernameChanged && !usernameValid && (
              <p className="error small">
                3-20 characters; letters, numbers, _ or - only.
              </p>
            )}
          </div>
        </div>

        <div className="stack gap-8">
          <span className="muted small">Preset avatars</span>
          <div className="avatar-grid">
            {PRESET_AVATARS.map((id) => {
              const src = `/avatars/${id}.svg`;
              const selected =
                avatarPreview === src ||
                (pendingAvatar?.type === 'preset' &&
                  pendingAvatar.value === id);
              return (
                <button
                  key={id}
                  type="button"
                  className={`avatar-pick ${selected ? 'selected' : ''}`}
                  onClick={() => pickPreset(id)}
                  title={id}
                >
                  <img src={src} alt={id} width={56} height={56} />
                </button>
              );
            })}
          </div>

          <div className="row gap-8 wrap-row">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFile}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              className="btn"
              onClick={() => fileInputRef.current?.click()}
            >
              Upload photo
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={resetToSeed}
            >
              Use default
            </button>
          </div>
          <p className="muted small">
            Uploads are resized to {AVATAR_SIZE_PX}×{AVATAR_SIZE_PX} and capped
            at 2 MB.
          </p>
        </div>

        {error && <p className="error">{error}</p>}
        {notice && <p className="notice">{notice}</p>}

        <div className="row gap-12 end">
          <button
            className="btn btn-ghost"
            onClick={() => navigate('/app')}
            disabled={saving}
          >
            Back
          </button>
          <button
            className="btn btn-primary"
            onClick={save}
            disabled={!canSave}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </section>

      <section className="card stack gap-12">
        <h3>Appearance</h3>
        <p className="muted small">
          Current theme: <strong>{theme}</strong>
        </p>
        <div>
          <ThemeToggle />
        </div>
      </section>
    </main>
  );
}