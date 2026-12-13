const { logger } = require('@librechat/data-schemas');
const { isEnabled } = require('@librechat/api');

const MAX_PROFILES = 12;
const MAX_NAME_LENGTH = 80;

/**
 * Family profile picker from `FAMILY_PROFILE_LOGIN` and `FAMILY_PROFILES`.
 * Off unless the flag is exactly true. A profile omits the password unless
 * `passwordRequired` is true.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ enabled: boolean, profiles: Array<{ name: string, email: string, passwordRequired: boolean }> }}
 */
function readFamilyProfiles(env = process.env) {
  const enabled = isEnabled(env.FAMILY_PROFILE_LOGIN);
  if (!enabled) {
    return { enabled: false, profiles: [] };
  }

  const raw = env.FAMILY_PROFILES;
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { enabled: true, profiles: [] };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    logger.warn(`[familyProfiles] FAMILY_PROFILES is not valid JSON: ${error.message}`);
    return { enabled: true, profiles: [] };
  }

  if (!Array.isArray(parsed)) {
    logger.warn('[familyProfiles] FAMILY_PROFILES must be a JSON array');
    return { enabled: true, profiles: [] };
  }

  /** @type {Array<{ name: string, email: string, passwordRequired: boolean }>} */
  const profiles = [];
  const seen = new Set();
  for (const entry of parsed) {
    if (profiles.length >= MAX_PROFILES) {
      break;
    }
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    const email = typeof entry.email === 'string' ? entry.email.trim() : '';
    if (!name || !email || !email.includes('@')) {
      continue;
    }
    const key = email.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    profiles.push({
      name: name.slice(0, MAX_NAME_LENGTH),
      email,
      passwordRequired: entry.passwordRequired === true,
    });
  }

  return { enabled: true, profiles };
}

/**
 * The configured profile for this email, compared without case.
 * @param {Array<{ name: string, email: string, passwordRequired: boolean }>} profiles
 * @param {string} email
 */
function profileForEmail(profiles, email) {
  const key = email.trim().toLowerCase();
  return profiles.find((profile) => profile.email.toLowerCase() === key);
}

module.exports = {
  readFamilyProfiles,
  profileForEmail,
};
