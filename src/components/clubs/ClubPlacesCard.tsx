import React, { useCallback, useEffect, useState } from 'react';
import { DoorOpen, Undo2 } from 'lucide-react';
import { getMyClubPlaces, leaveClub, withdrawClubApplication, type ClubPlaces } from '../../lib/clubsService';

/**
 * "N of 2 club places used" with withdraw/leave actions. The limit is enforced
 * by the database; this card only explains it and offers the actions.
 */
export const ClubPlacesCard: React.FC<{ onChanged?: () => void }> = ({ onChanged }) => {
  const [places, setPlaces] = useState<ClubPlaces | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPlaces(await getMyClubPlaces());
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (key: string, confirmText: string, fn: () => Promise<void>) => {
    if (!window.confirm(confirmText)) return;
    setBusy(key);
    setError('');
    try {
      await fn();
      await load();
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!places && !error) return <p className="text-xs text-slate-500" role="status">Loading club places…</p>;

  return (
    <section aria-labelledby="club-places" className="rounded-2xl border border-sky-100 bg-white p-4 sm:p-5 space-y-3">
      {places && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="club-places" className="text-sm font-black text-[#10233F]">
              {places.used} of {places.limit} club places used
            </h3>
            <div className="flex gap-1" aria-hidden="true">
              {Array.from({ length: places.limit }, (_, i) => (
                <span key={i} className={`h-2.5 w-8 rounded-full ${i < places.used ? 'bg-[#0088E0]' : 'bg-slate-200'}`} />
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-500">
            You can be in at most {places.limit} clubs at a time. Active memberships and pending applications each hold a place;
            rejected or withdrawn applications and clubs you have left do not.
          </p>
          {places.places.length > 0 && (
            <ul className="divide-y divide-slate-100 text-sm">
              {places.places.map((p) => (
                <li key={p.club_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-bold text-slate-800">{p.club_name}</span>
                    <span className="text-slate-500"> · {p.kind === 'membership' ? 'member' : `application ${p.status.toLowerCase()}`}</span>
                  </span>
                  {p.kind === 'application' && p.application_id ? (
                    <button type="button" disabled={busy !== null}
                      onClick={() => act(p.club_id, `Withdraw your application to ${p.club_name}? This frees the place. You can apply again later.`, () => withdrawClubApplication(p.application_id!))}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1 text-xs font-bold text-slate-700 disabled:opacity-50">
                      <Undo2 size={12} /> {busy === p.club_id ? 'Withdrawing…' : 'Withdraw'}
                    </button>
                  ) : (
                    <button type="button" disabled={busy !== null}
                      onClick={() => act(p.club_id, `Leave ${p.club_name}? Your membership ends immediately and frees one of your two club places. Your history is kept; rejoining needs a new review.`, () => leaveClub(p.club_id))}
                      className="inline-flex items-center gap-1 rounded-full border border-red-200 px-3 py-1 text-xs font-bold text-red-700 disabled:opacity-50">
                      <DoorOpen size={12} /> {busy === p.club_id ? 'Leaving…' : 'Leave club'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </section>
  );
};
