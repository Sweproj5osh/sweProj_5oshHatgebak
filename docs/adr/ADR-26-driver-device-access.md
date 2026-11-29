# Driver access to the camera and location

**Context.** Drivers need to read parking codes and find nearby sites.

**Decision.** Use the Expo Camera and Expo Location versions compatible with the workspace. Ask for camera permission when scanning and foreground location permission when finding sites. Send the scanned code to the server for verification. Keep manual code and coordinate entry available.

**Alternatives.** Manual entry alone cannot read a posted code. Background location is unnecessary for a nearby search.

**Consequences.** Device permissions can be denied. The driver can still enter the values manually. The server continues to decide ticket state, fees and availability.

**Related.** Architecture Decision Records 18 and 20.
