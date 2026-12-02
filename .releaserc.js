module.exports = {
  branches: ["main"],
  plugins: [
    "@semantic-release/commit-analyzer",
    "@semantic-release/release-notes-generator",
    [
      "@semantic-release/changelog",
      {
        changelogFile: "CHANGELOG.md",
      },
    ],
    "@semantic-release/github",
    [
      "@semantic-release/npm",
      {
        npmPublish: false,
      },
    ],
    [
      "@semantic-release/git",
      {
        // The Lambda bundles are built by the release workflow just before semantic-release
        // runs, so each release tag (what the Terraform Registry serves) carries bundles
        // built from its own source.
        assets: ["CHANGELOG.md", "lambda/dist/api.mjs", "lambda/dist/sync.mjs"],
        message: "chore(release): ${nextRelease.version} [skip ci]",
      },
    ],
  ],
};
