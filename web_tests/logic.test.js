"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const logic = require("../web/app.js");

test("slug normalizes like Blood config.slug", () => {
  assert.equal(logic.slug("My Phone!"), "my-phone");
  assert.equal(logic.slug("---ABC 123---"), "abc-123");
  assert.equal(logic.slug("a__b..c"), "a-b-c");
  assert.equal(logic.slug("!!!"), "");
});

test("validateBackup rejects invalid shapes and versions", () => {
  for (const bad of [null, [], "str", 42, {}, { version: 2, monitors: [], channels: [] }]) {
    assert.equal(logic.validateBackup(bad).ok, false);
  }
  assert.equal(logic.validateBackup({ version: 1, monitors: "bad", channels: [] }).ok, false);
  assert.equal(logic.validateBackup({ version: 1, monitors: [], channels: "bad" }).ok, false);
  assert.equal(logic.validateBackup({ version: 1, monitors: [null], channels: [] }).ok, false);
  assert.equal(logic.validateBackup({ version: 1, monitors: [{ id: "a" }], channels: [] }).ok, false);
  assert.equal(logic.validateBackup({ version: 1, monitors: [], channels: [{ type: "ntfy" }] }).ok, false);
  assert.equal(logic.validateBackup({ version: 1, monitors: [], channels: [], extra: 1 }).ok, false);
  assert.equal(logic.validateBackup({ version: 1, title: 123, monitors: [], channels: [] }).ok, false);
  assert.equal(logic.validateBackup({ version: 1, show_targets: "yes", monitors: [], channels: [] }).ok, false);

  assert.deepEqual(
    logic.validateBackup({
      version: 1,
      title: "Home",
      show_targets: false,
      monitors: [{ id: "web", name: "Web", type: "http", url: "https://example.com" }],
      channels: [{ id: "phone", name: "Phone", type: "ntfy", url: "https://ntfy.sh/test", has_token: true }],
    }),
    { ok: true },
  );
});

test("prepareRestore clears has_token for non-matching channels and reports names", () => {
  const backup = {
    version: 1,
    revision: 99,
    title: "Restored",
    show_targets: true,
    monitors: [{ id: "nas", name: "NAS", type: "tcp", host: "10.0.0.2", port: 22 }],
    channels: [
      { id: "same", name: "Same", type: "ntfy", url: "https://ntfy.sh/a", token: "", has_token: true },
      { id: "moved", name: "Moved", type: "ntfy", url: "https://ntfy.sh/new", token: "", has_token: true },
      { id: "", name: "Brand New", type: "webhook", url: "http://ha.local/hook", token: "", has_token: true },
      { id: "notoken", name: "No Token", type: "ntfy", url: "https://ntfy.sh/open", token: "", has_token: false },
      { id: "wasempty", name: "Was Empty", type: "ntfy", url: "https://ntfy.sh/empty", token: "", has_token: true },
    ],
  };
  const current = {
    version: 1,
    revision: 5,
    channels: [
      { id: "same", name: "Same", type: "ntfy", url: "https://ntfy.sh/a", token: "", has_token: true },
      { id: "moved", name: "Moved", type: "ntfy", url: "https://ntfy.sh/old", token: "", has_token: true },
      { id: "wasempty", name: "Was Empty", type: "ntfy", url: "https://ntfy.sh/empty", token: "", has_token: false },
    ],
  };

  const result = logic.prepareRestore(backup, current);
  assert.equal(result.settings.revision, 5);
  assert.deepEqual(result.needsToken, ["Moved", "Brand New", "Was Empty"]);
  assert.deepEqual(
    result.settings.channels.map((c) => [c.name, c.has_token]),
    [
      ["Same", true],
      ["Moved", false],
      ["Brand New", false],
      ["No Token", false],
      ["Was Empty", false],
    ],
  );
  // Input backup is not mutated.
  assert.equal(backup.channels[1].has_token, true);
});

test("describeBackupDownload and describeBackupRestore mention push privacy and channel names", () => {
  const withTokens = logic.describeBackupDownload({
    channels: [
      { id: "p", name: "Phone", type: "ntfy", has_token: true },
      { id: "h", name: "HA", type: "webhook", has_token: false },
      { id: "w", name: "Work", type: "webhook", has_token: true },
    ],
  });
  assert.match(withTokens, /private/i);
  assert.match(withTokens, /push addresses/i);
  assert.match(withTokens, /Phone/);
  assert.match(withTokens, /Work/);
  assert.doesNotMatch(withTokens, /\bHA\b/);

  const noTokens = logic.describeBackupDownload({ channels: [{ id: "h", name: "HA", has_token: false }] });
  assert.match(noTokens, /private/i);
  assert.match(noTokens, /push addresses/i);

  const restored = logic.describeBackupRestore(2, ["Phone", "Work"]);
  assert.match(restored, /2 services/);
  assert.match(restored, /Phone, Work/);
});

test("channel editing preserves unchanged tokens, requires token on URL change, and can remove tokens", () => {
  const existing = [
    { id: "phone", name: "Phone", type: "ntfy", url: "https://ntfy.sh/topic1", token: "", has_token: true },
  ];

  // Rename only with empty token keeps has_token: true and preserves id.
  const renamed = logic.applyChannelEdit(existing, {
    id: "phone",
    type: "ntfy",
    oldUrl: "https://ntfy.sh/topic1",
    hadToken: true,
    name: "My Phone",
    url: "https://ntfy.sh/topic1",
    token: "",
    remove_token: false,
  });
  assert.deepEqual(renamed, [
    { id: "phone", name: "My Phone", type: "ntfy", url: "https://ntfy.sh/topic1", token: "", has_token: true },
  ]);

  // Changing URL with empty token fails unless removed or re-entered.
  assert.throws(() => logic.applyChannelEdit(existing, {
    id: "phone",
    type: "ntfy",
    oldUrl: "https://ntfy.sh/topic1",
    hadToken: true,
    name: "Phone",
    url: "https://ntfy.sh/topic2",
    token: "",
    remove_token: false,
  }), /address.*token/i);

  // Changing URL with a new token succeeds.
  const rekeyed = logic.applyChannelEdit(existing, {
    id: "phone",
    type: "ntfy",
    oldUrl: "https://ntfy.sh/topic1",
    hadToken: true,
    name: "Phone",
    url: "https://ntfy.sh/topic2",
    token: "tk_newsecret",
    remove_token: false,
  });
  assert.deepEqual(rekeyed, [
    { id: "phone", name: "Phone", type: "ntfy", url: "https://ntfy.sh/topic2", token: "tk_newsecret", has_token: true },
  ]);

  // Removing token clears has_token even when URL changed or stayed same.
  const removed = logic.applyChannelEdit(existing, {
    id: "phone",
    type: "ntfy",
    oldUrl: "https://ntfy.sh/topic1",
    hadToken: true,
    name: "Phone",
    url: "https://ntfy.sh/topic1",
    token: "ignored",
    remove_token: true,
  });
  assert.deepEqual(removed, [
    { id: "phone", name: "Phone", type: "ntfy", url: "https://ntfy.sh/topic1", token: "", has_token: false },
  ]);

  // Help text reflects URL change and removal states.
  assert.match(logic.channelTokenHelp({
    hadToken: true, remove_token: false, oldUrl: "https://a", url: "https://b",
  }), /address.*token/i);
  assert.match(logic.channelTokenHelp({
    hadToken: true, remove_token: true, oldUrl: "https://a", url: "https://a",
  }), /removed/i);
});

test("a channel edit follows what another window did", () => {
  const draft = () => ({ id: "phone", name: "Pixel", type: "ntfy", url: "https://a/1", oldUrl: "https://a/1", token: "", hadToken: true, remove_token: false });
  let d = draft();
  assert.match(logic.rebaseChannelEdit(d, { id: "phone", url: "https://a/2", has_token: false }), /changed to the one shown/);
  assert.deepEqual([d.url, d.oldUrl, d.hadToken, d.name], ["https://a/2", "https://a/2", false, "Pixel"]);
  assert.equal(logic.buildChannelEdit(d).has_token, false);
  d = { ...draft(), url: "https://mine" };
  assert.match(logic.rebaseChannelEdit(d, { id: "phone", url: "https://a/2", has_token: true }), /saving again will use yours/);
  assert.equal(d.url, "https://mine");
  assert.throws(() => logic.buildChannelEdit(d), /typing the access token again/);
  d = draft();
  assert.match(logic.rebaseChannelEdit(d, undefined), /removed elsewhere/);
  assert.equal(logic.buildChannelEdit(d).has_token, false);
});
