import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildSkippedPullResult,
  isMissingRemoteBranchError,
  shouldCheckMissingRemoteForInputBranch,
} from "./git.pull.utils.ts";

describe("git.pull.utils", () => {
  describe("isMissingRemoteBranchError", () => {
    it("returns true when stderr matches missing remote branch message", () => {
      assert.equal(
        isMissingRemoteBranchError(
          "Remote branch 'origin/feature-x' does not exist.",
          "origin",
          "feature-x",
        ),
        true,
      );
    });

    it("returns false for fetch, auth, or other git errors", () => {
      assert.equal(
        isMissingRemoteBranchError(
          "fatal: Could not read from remote repository.",
          "origin",
          "feature-x",
        ),
        false,
      );
      assert.equal(
        isMissingRemoteBranchError("", "origin", "feature-x"),
        false,
      );
    });

    it("returns false when remote or branch name does not match", () => {
      assert.equal(
        isMissingRemoteBranchError(
          "Remote branch 'origin/other-branch' does not exist.",
          "origin",
          "feature-x",
        ),
        false,
      );
    });
  });

  describe("shouldCheckMissingRemoteForInputBranch", () => {
    it("returns true when skipMissingRemote is enabled for current branch without upstream", () => {
      assert.equal(
        shouldCheckMissingRemoteForInputBranch(
          "feature-x",
          "feature-x",
          undefined,
          true,
        ),
        true,
      );
    });

    it("returns false when skipMissingRemote is disabled or omitted", () => {
      assert.equal(
        shouldCheckMissingRemoteForInputBranch(
          "feature-x",
          "feature-x",
          undefined,
          false,
        ),
        false,
      );
      assert.equal(
        shouldCheckMissingRemoteForInputBranch(
          "feature-x",
          "feature-x",
          undefined,
        ),
        false,
      );
    });

    it("returns false when pulling from a different branch than currentBranch", () => {
      assert.equal(
        shouldCheckMissingRemoteForInputBranch(
          "main",
          "feature-x",
          undefined,
          true,
        ),
        false,
      );
    });

    it("returns false when upstream is already configured", () => {
      assert.equal(
        shouldCheckMissingRemoteForInputBranch(
          "feature-x",
          "feature-x",
          "origin/feature-x",
          true,
        ),
        false,
      );
    });

    it("returns false for empty inputBranch", () => {
      assert.equal(
        shouldCheckMissingRemoteForInputBranch("", "feature-x", undefined, true),
        false,
      );
    });
  });

  describe("buildSkippedPullResult", () => {
    it("returns a successful ExecResult with informative stdout and default duration", () => {
      const result = buildSkippedPullResult("origin", "feature-x");
      assert.deepEqual(result, {
        stdout:
          "Remote branch 'origin/feature-x' does not exist yet. Skipping pull.",
        stderr: "",
        durationMs: 0,
        success: true,
        command: "git pull",
      });
    });

    it("preserves provided durationMs", () => {
      const result = buildSkippedPullResult("upstream", "feat/new", 42);
      assert.equal(result.durationMs, 42);
      assert.equal(
        result.stdout,
        "Remote branch 'upstream/feat/new' does not exist yet. Skipping pull.",
      );
    });
  });
});
