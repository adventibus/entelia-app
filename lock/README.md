# Release locks (`lock/`)

One lock manifest per deployment and release: the exact verified combination of component
versions (`entelia` Engine and SDK, `entelia-sel`, this app), artifact hashes, OS and
architecture, Python ABI, dependencies, and the compatibility of Engine API, store schema and
SEL protocol. A deployment ships only a combination recorded here.
