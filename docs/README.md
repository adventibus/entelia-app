# Documentation (`docs/`)

## Releases and `release.lock`

One `entelia-app` release fixes the versions of the Engine and SDK (`entelia`), the SEL
(`entelia-sel`) and the UI, and builds every artifact from that one combination:

| Artifact | Profile | Format |
|---|---|---|
| Desktop | `desktop` | DMG, NSIS, AppImage |
| Standalone | `standalone` | offline archive |
| Cluster | `kubernetes` | OCI images, Helm chart |

`release.lock` (created with the first release) records the verified combination: component
versions, artifact hashes, OS and architecture, Python ABI, dependencies, and the compatibility
of Engine API, store schema and SEL protocol. No artifact needs a further download after
install. A repository is released after the ones it depends on: `entelia`, then `entelia-sel`,
then `entelia-app`.
