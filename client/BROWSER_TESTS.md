# Browser tests

The client suite runs in Jest with `jest-environment-jsdom`. That environment provides `window`, `document`, and the other browser APIs the React components use. It is not the Playwright end-to-end suite. Playwright is `npm run e2e` from the repository root.

Install dependencies from the repository root before the first run. The client workspace does not carry its own `node_modules`. Packages are hoisted to the root, including `jest-environment-jsdom`. If that package is missing, Jest stops with `Test environment jest-environment-jsdom cannot be found`.

```text
npm install
```

Run every client browser test from the repository root. `test:client` sets `NODE_ENV=development`, enables coverage, and uses the client Jest config (`client/jest.config.cjs`), whose `testEnvironment` is `jsdom`.

```text
npm run test:client
```

Run one file from the `client` directory. `--coverage=false` skips the coverage pass. `--watchman=false` avoids Watchman on Windows.

```text
cd client
npx cross-env NODE_ENV=development jest src/components/SidePanel/Agents/__tests__/Availability.spec.tsx --coverage=false --watchman=false
```

Replace the path with any other `client/src/**/*.spec.tsx` file. The config only collects tests under `client/src`.

A focused run still needs the same install. The availability editor spec renders the component, saves through the mocked API, and checks the success and error toasts.
