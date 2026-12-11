# Shared by the deployments (`common/`)

What desktop and server do the same way, behind platform adapters:

- `runtime/`: starting the Engine (`entelia-server`) and the SEL Worker pools from a profile.
- `package-manager/`: product-level install, upgrade and retention of executor packages
  (`.entpkg` bundles, one virtual environment per dependency set, old runtimes and packages kept
  for restore). Built on the generic loader and manifest format of the `entelia` SDK
  (`entelia.packages`, `entelia-worker`): no second package format here.
- `configuration/`: the runtime configuration format (profiles, backend bindings).
- `platform/`: the adapter interface the deployments implement (identity, workspace storage,
  process supervision, UI hosting).
