const { readFamilyProfiles, profileForEmail } = require('./familyProfiles');

describe('readFamilyProfiles', () => {
  it('stays off unless the flag is exactly true', () => {
    expect(readFamilyProfiles({ FAMILY_PROFILE_LOGIN: 'false' }).enabled).toBe(false);
    expect(readFamilyProfiles({}).profiles).toEqual([]);
  });

  it('keeps a blank password optional and a required password marked', () => {
    const { enabled, profiles } = readFamilyProfiles({
      FAMILY_PROFILE_LOGIN: 'true',
      FAMILY_PROFILES: JSON.stringify([
        { name: ' Parent ', email: ' Parent@Family.ai ', passwordRequired: true },
        { name: 'Child', email: 'child@family.ai' },
        { name: 'Child', email: 'CHILD@family.ai', passwordRequired: true },
        { name: '', email: 'skip@family.ai' },
      ]),
    });

    expect(enabled).toBe(true);
    expect(profiles).toEqual([
      { name: 'Parent', email: 'Parent@Family.ai', passwordRequired: true },
      { name: 'Child', email: 'child@family.ai', passwordRequired: false },
    ]);
  });

  it('ignores a profile list that is not JSON', () => {
    const result = readFamilyProfiles({
      FAMILY_PROFILE_LOGIN: 'true',
      FAMILY_PROFILES: '{',
    });
    expect(result).toEqual({ enabled: true, profiles: [] });
  });
});

describe('profileForEmail', () => {
  const profiles = [{ name: 'Parent', email: 'Parent@Family.ai', passwordRequired: true }];

  it('matches the configured spelling without case', () => {
    expect(profileForEmail(profiles, 'parent@family.ai')?.name).toBe('Parent');
  });
});
