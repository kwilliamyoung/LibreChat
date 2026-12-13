import { useState } from 'react';
import type { TLoginUser } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

export type FamilyProfile = {
  name: string;
  email: string;
  passwordRequired: boolean;
};

const PROFILE_COLORS = [
  'from-rose-500 to-orange-400',
  'from-sky-500 to-indigo-500',
  'from-emerald-400 to-teal-600',
  'from-amber-300 to-rose-500',
  'from-violet-500 to-fuchsia-500',
  'from-cyan-400 to-blue-600',
];

function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '');
  return letters.join('') || '?';
}

export default function FamilyLogin({
  profiles,
  onSubmit,
  message,
}: {
  profiles: readonly FamilyProfile[];
  onSubmit: (data: TLoginUser) => void | Promise<void>;
  message?: string;
}) {
  const localize = useLocalize();
  const [selected, setSelected] = useState<FamilyProfile | null>(null);
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const choose = (profile: FamilyProfile) => {
    setSelected(profile);
    setPassword('');
    setLocalError('');
  };

  const submit = async () => {
    if (!selected || submitting) {
      return;
    }
    if (selected.passwordRequired && !password) {
      setLocalError(localize('com_auth_password_required'));
      return;
    }
    setLocalError('');
    setSubmitting(true);
    try {
      await onSubmit({ email: selected.email, password });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-neutral-950 text-white">
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
        {selected == null ? (
          <>
            <h1 className="mb-10 text-center text-4xl font-medium tracking-wide sm:text-5xl">
              {localize('com_auth_family_title')}
            </h1>
            <ul className="flex max-w-5xl flex-wrap items-start justify-center gap-8">
              {profiles.map((profile, index) => (
                <li key={profile.email}>
                  <button
                    type="button"
                    className="group flex w-32 flex-col items-center gap-3"
                    aria-label={localize('com_auth_family_sign_in_as', { 0: profile.name })}
                    onClick={() => choose(profile)}
                  >
                    <span
                      className={`flex h-28 w-28 items-center justify-center rounded-md bg-linear-to-br text-4xl font-semibold shadow-lg transition duration-200 group-hover:scale-105 group-focus-visible:scale-105 ${PROFILE_COLORS[index % PROFILE_COLORS.length]}`}
                    >
                      {initials(profile.name)}
                    </span>
                    <span className="text-lg text-neutral-400 group-hover:text-white">
                      {profile.name}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <form
            className="flex w-full max-w-sm flex-col items-center gap-6"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <span
              className={`flex h-28 w-28 items-center justify-center rounded-md bg-linear-to-br text-4xl font-semibold ${PROFILE_COLORS[(profiles.findIndex((profile) => profile.email === selected.email) + PROFILE_COLORS.length) % PROFILE_COLORS.length]}`}
            >
              {initials(selected.name)}
            </span>
            <h1 className="text-3xl font-medium">{selected.name}</h1>
            <label className="flex w-full flex-col gap-2 text-sm text-neutral-300">
              {selected.passwordRequired
                ? localize('com_auth_password')
                : localize('com_auth_family_password_optional')}
              <input
                type="password"
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="rounded border border-neutral-600 bg-neutral-900 px-3 py-3 text-base text-white outline-none focus:border-white"
              />
            </label>
            {(localError || message) && (
              <p role="alert" className="text-center text-sm text-red-400">
                {localError || message}
              </p>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded bg-red-600 px-4 py-3 text-base font-semibold hover:bg-red-500 disabled:opacity-60"
            >
              {submitting ? localize('com_ui_loading') : localize('com_auth_family_continue')}
            </button>
            <button
              type="button"
              className="text-sm text-neutral-400 hover:text-white"
              onClick={() => {
                setSelected(null);
                setPassword('');
                setLocalError('');
              }}
            >
              {localize('com_auth_family_back')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
