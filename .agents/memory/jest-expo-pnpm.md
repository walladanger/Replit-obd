---
name: jest-expo in a pnpm workspace
description: How to make jest-expo component tests run for Expo artifacts under pnpm's nested node_modules
---

# Running jest-expo tests in this pnpm monorepo

Expo artifacts (e.g. `artifacts/obd2-app`) can be unit/component tested with
`jest-expo` + `@testing-library/react-native`, run hardware-free via `pnpm --filter <pkg> run test`.

## The pnpm gotcha (this took several iterations)

`jest-expo`'s default `transformIgnorePatterns` assumes a flat `node_modules/<pkg>`
layout. pnpm hoists everything to `node_modules/.pnpm/<pkg>@<ver>_.../node_modules/<pkg>`,
so the default pattern fails to transform React Native / Expo ESM and you get
`SyntaxError: Cannot use import statement outside a module` (first failure is usually
`react-native/jest/setup.js`).

**Fix:** anchor the override on `.pnpm/` and whitelist with a broad `.*` substring match:

```
"transformIgnorePatterns": [
  "node_modules/.pnpm/(?!.*(react-native|@react-native|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|unimodules|sentry-expo|native-base))"
]
```

**Why anchor on `.pnpm/`:** the full path also contains an inner `node_modules/<pkg>`.
If the pattern isn't anchored on `.pnpm/`, the inner `node_modules/` position matches
and the file gets ignored anyway. Anchoring on `.pnpm/` means only the outer position
can match, so the negative lookahead actually decides correctly.

## Other notes
- RNTL v13 ships matchers built-in — do NOT add `@testing-library/react-native/extend-expect`
  to `setupFilesAfterEnv` (the module doesn't exist; jest errors on startup).
- `react-test-renderer` must be pinned to the exact React version (19.1.0 here).
- First run is slow (~5-7s cold babel transform); give component `it()` a generous
  timeout (30000) so the cold start doesn't trip the 5000ms default.
- Put tests in `__tests__/` (NOT under `app/`) so expo-router doesn't treat them as routes.
- Heavy native deps are mocked per-test (reanimated, safe-area-context, vector-icons,
  expo-haptics, expo-router, AsyncStorage) and the screen's context hook is mocked to
  drive UI state deterministically.
- Expo's "winter" runtime installs a `TextDecoder` polyfill that throws
  `RangeError: Unknown encoding: latin1` for labels the native browser/Node decoders
  accept (e.g. `new TextDecoder("latin1")`). Code that decodes with such a label is
  fine in a real browser but breaks under jest-expo. Fix in the test: in `beforeAll`,
  overwrite `global.TextDecoder`/`TextEncoder` with Node's `util` versions.
