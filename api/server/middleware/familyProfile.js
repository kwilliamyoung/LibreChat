const { logger } = require('@librechat/data-schemas');
const { isEnabled, grandfatherLegacyEmailVerification } = require('@librechat/api');
const { findUser, updateUser } = require('~/models');
const { readFamilyProfiles, profileForEmail } = require('~/server/services/familyProfiles');

const ldapEnabled = () => !!process.env.LDAP_URL && !!process.env.LDAP_USER_SEARCH_BASE;

/**
 * A blank password signs in a family profile that does not require one.
 * Any other request continues to the ordinary local (or LDAP) strategy.
 */
async function acceptFamilyProfile(req, res, next) {
  const password = typeof req.body?.password === 'string' ? req.body.password : undefined;
  if (ldapEnabled() || password == null || password.trim() !== '') {
    return next();
  }

  const { enabled, profiles } = readFamilyProfiles();
  if (!enabled) {
    return next();
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const profile = profileForEmail(profiles, email);
  if (!profile || profile.passwordRequired) {
    return next();
  }

  try {
    const user = await findUser({ email: profile.email });
    if (!user) {
      logger.error(
        `[Login] [Family profile failed] [Username: ${profile.email}] [Request-IP: ${req.ip}]`,
      );
      return res.status(404).send({ message: 'Email does not exist.' });
    }

    await grandfatherLegacyEmailVerification({ updateUser }, user);
    const unverifiedAllowed = isEnabled(process.env.ALLOW_UNVERIFIED_EMAIL_LOGIN);
    if (user.expiresAt && unverifiedAllowed) {
      await updateUser(user._id, {});
    }
    if (!user.emailVerified && !unverifiedAllowed) {
      logger.error(
        `[Login] [Family profile unverified] [Username: ${profile.email}] [Request-IP: ${req.ip}]`,
      );
      return res.status(422).send({ message: 'Email not verified.' });
    }

    req.user = user;
    req.authMethod = 'local';
    logger.info(`[Login] [Family profile] [Username: ${profile.email}] [Request-IP: ${req.ip}]`);
    return next();
  } catch (error) {
    return next(error);
  }
}

/** Skips passport when a family profile already signed the request in. */
function localAuthUnlessUser(localAuth) {
  return (req, res, next) => (req.user ? next() : localAuth(req, res, next));
}

module.exports = {
  acceptFamilyProfile,
  localAuthUnlessUser,
};
