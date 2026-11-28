import React, { useEffect, useState } from 'react';
import { AtSign, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import * as api from '../../lib/community/api';
import { toCommunityError } from '../../lib/community/errors';
import type { PublicProfile } from '../../lib/community/types';
import { Avatar, AVATAR_COLOR_KEYS, InlineError } from './ui';

const FORMAT = /^[A-Za-z0-9_]{3,24}$/;

export const UsernameSetup: React.FC<{ onDone: (profile: PublicProfile) => void }> = ({ onDone }) => {
  const [username, setUsername] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [color, setColor] = useState('sky');
  const [availability, setAvailability] = useState<'idle' | 'checking' | 'available' | 'unavailable'>('idle');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Debounced availability check (the server also rate-limits checks).
  useEffect(() => {
    setError('');
    if (!username) {
      setAvailability('idle');
      return undefined;
    }
    if (!FORMAT.test(username)) {
      setAvailability('unavailable');
      setReason('Use 3–24 letters, numbers or underscores.');
      return undefined;
    }
    setAvailability('checking');
    const timer = setTimeout(() => {
      api
        .checkUsername(username)
        .then((r) => {
          setAvailability(r.available ? 'available' : 'unavailable');
          setReason(r.reason === 'taken' ? 'That username is taken.' : r.reason === 'reserved' ? 'That username is reserved.' : r.reason ? 'Invalid username.' : '');
        })
        .catch((e) => {
          setAvailability('idle');
          setReason(toCommunityError(e).message);
        });
    }, 450);
    return () => clearTimeout(timer);
  }, [username]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!FORMAT.test(username) || saving) return;
    setSaving(true);
    setError('');
    try {
      const profile = await api.claimUsername(username, displayNameInput.trim() || null, color);
      onDone(profile);
    } catch (e) {
      setError(toCommunityError(e).message);
      if (/taken|reserved/i.test(toCommunityError(e).message)) setAvailability('unavailable');
    } finally {
      setSaving(false);
    }
  };

  const preview: PublicProfile = { user_id: 'preview', username: username.toLowerCase() || null, display_name: displayNameInput || null, avatar_color: color };

  return (
    <div className="flex flex-1 items-center justify-center p-4 sm:p-8">
      <form onSubmit={submit} className="w-full max-w-md bg-white rounded-3xl border border-sky-100 shadow-sm p-6 sm:p-8 space-y-5" aria-labelledby="username-setup-title">
        <div>
          <span className="text-[10px] font-black uppercase tracking-wider text-[#0088E0] bg-sky-50 px-2.5 py-0.5 rounded-full">Community identity</span>
          <h1 id="username-setup-title" className="mt-2 text-2xl font-black text-[#10233F] tracking-tight">Choose your username</h1>
          <p className="mt-1 text-sm text-slate-500">
            This is how other members see you in club channels and direct messages. Your e-mail, phone and application details are never shown.
            Usernames cannot be changed later.
          </p>
        </div>

        <div>
          <label htmlFor="community-username" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Username</label>
          <div className="relative">
            <AtSign size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              id="community-username"
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/\s/g, ''))}
              maxLength={24}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="username-hint"
              aria-invalid={availability === 'unavailable'}
              className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-[#0088E0]"
              placeholder="ada_lovelace"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2">
              {availability === 'checking' && <Loader2 size={16} className="animate-spin text-slate-400" />}
              {availability === 'available' && <CheckCircle2 size={16} className="text-emerald-600" />}
              {availability === 'unavailable' && <XCircle size={16} className="text-red-500" />}
            </span>
          </div>
          <p id="username-hint" className={`mt-1 text-[11px] ${availability === 'unavailable' ? 'text-red-600' : 'text-slate-400'}`} aria-live="polite">
            {availability === 'available' ? `@${username.toLowerCase()} is available.` : reason || '3–24 letters, numbers or underscores. Case-insensitive.'}
          </p>
        </div>

        <div>
          <label htmlFor="community-display-name" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Display name (optional)</label>
          <input
            id="community-display-name"
            value={displayNameInput}
            onChange={(e) => setDisplayNameInput(e.target.value)}
            maxLength={40}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-[#0088E0]"
            placeholder="Ada"
          />
        </div>

        <fieldset>
          <legend className="block text-[10px] font-bold uppercase text-slate-500 mb-2">Avatar colour</legend>
          <div className="flex flex-wrap items-center gap-2">
            {AVATAR_COLOR_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setColor(key)}
                aria-pressed={color === key}
                aria-label={key}
                className={`rounded-full p-0.5 ${color === key ? 'ring-2 ring-[#0088E0]' : ''}`}
              >
                <Avatar profile={{ ...preview, avatar_color: key }} size="sm" />
              </button>
            ))}
          </div>
        </fieldset>

        {error && <InlineError message={error} />}

        <button
          type="submit"
          disabled={saving || availability !== 'available'}
          className="w-full py-3 rounded-full bg-[#0088E0] hover:bg-[#0077CC] disabled:opacity-50 text-white font-bold text-sm shadow"
        >
          {saving ? 'Saving…' : 'Enter the community'}
        </button>
      </form>
    </div>
  );
};
