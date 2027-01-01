## Versioning

- Use `<LLVM major>.<LLVM minor>.<LLVM patch × 100 + revision>`. The revision starts at 0 for each LLVM version and goes up by 1 for each release of our own changes.
- Example: LLVM 23.1.8 is `23.1.800`, our next release with the same LLVM is `23.1.801`, and LLVM 23.1.9 is `23.1.900`.
- Do not use versions such as `23.1.8-2`. Semver treats them as prereleases.
- Make breaking API changes only together with a new LLVM major or minor version.
- The release tag is `v` plus the version in `package.json`.
