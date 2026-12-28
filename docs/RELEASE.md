# Making a release

A release is a tag `openflow-v<version>` on GitHub. Pushing the tag starts `.github/workflows/release.yml`, which builds `openflow-<version>.tar.gz` and `SHA256SUMS` with `scripts/release.sh`, tries the archive in a new project, and publishes both with the section of `CHANGELOG.md` for that version. `install.sh` on `main` then installs it.

1. Set the version in `package.json` and `package-lock.json`, and turn `## Unreleased` in `CHANGELOG.md` into `## <version> - <date>`.
2. Run the checks: `sh scripts/gate.sh`. It runs `scripts/prerelease-check.sh`, which tries the next version on a copy when there is a `## Unreleased` section.
3. Commit, tag and push:

```sh
git commit -am "chore(release): v0.21.0"
git tag openflow-v0.21.0
git push origin HEAD:main
git push origin openflow-v0.21.0
```

Push the tag on its own: a tag sent together with `main` did not start the workflow.

The workflow stops before publishing when the tag is not the version of `package.json`, when the build or the trial fails, or when the changelog has no section for the version.

## By hand

`scripts/release.sh` makes the same two files without publishing anything, in `release-out/` or in `OPENFLOW_RELEASE_OUT`:

```sh
scripts/release.sh
scripts/release-notes.sh 0.21.0 > release-out/notes.md
gh release create openflow-v0.21.0 --verify-tag --title "OpenFlow 0.21.0" --notes-file release-out/notes.md release-out/openflow-0.21.0.tar.gz release-out/SHA256SUMS
```

To try the installer on them before they are public, serve them on this machine under `/releases/latest/download/` and set `OPENFLOW_RELEASE_BASE=http://127.0.0.1:<port>`.
