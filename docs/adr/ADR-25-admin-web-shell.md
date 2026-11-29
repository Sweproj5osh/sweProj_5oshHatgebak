# One Expo project with a committee web entry

**Context.** The team work plan assigns Mahinour the mobile foundation and a browser skeleton for the admin dashboard.

**Decision.** Use Expo's web export and its matching React DOM, React Native Web and Metro runtime packages. The browser opens the committee sign-in flow. Mobile offers all four modes. Both surfaces offer English and Arabic.

**Alternatives.** A second frontend project would duplicate the sign-in flow and screen registry.

**Consequences.** The dashboard owner can register committee screens in the same project. The server remains responsible for authorization.

**Related.** This resolves the web question in Architecture Decision Record 18 and extends the package list in record 20.
