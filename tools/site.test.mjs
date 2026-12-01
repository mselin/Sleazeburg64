// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of the published pages (site/): Sleazeburg128's play page (site/c128/play.html), which runs the disk in
// EmulatorJS loaded from EmulatorJS's own site, and what the workflow (.github/workflows/build.yml) publishes
// with it. The page itself cannot run here: these hold it to what it needs. (docs/BROWSER.md, "Sleazeburg128".)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const play = read('site/c128/play.html');
const workflow = read('.github/workflows/build.yml');
/** The value the play page gives EmulatorJS's setting `name`, or undefined. */
const setting = (name) => play.match(new RegExp(`window\\.${name} = '([^']*)';`))?.[1];
/** The files a `cp` line in the workflow copies into `folder`. */
const copied = (folder) => workflow.split('\n').map((line) => line.trim().split(/\s+/))
  .filter((w) => w[0] === 'cp' && w.at(-1) === folder).flatMap((w) => w.slice(1, -1));
const scripts = [...play.matchAll(/<script\b[^>]*\bsrc="([^"]*)"/g)].map((m) => m[1]);

test("the play page runs VICE's C128 on the game's disk", () => {
  assert.equal(setting('EJS_core'), 'c128');
  assert.equal(setting('EJS_player'), '#game');
  assert.match(play, /<div id="game"><\/div>/);
  assert.equal(setting('EJS_gameUrl'), 'sleazeburg128.d64', "the disk, as the page's own file");
});

test('EmulatorJS comes from one pinned release on its own site, and only that is loaded from elsewhere', () => {
  assert.equal(scripts.length, 1, 'one script file');
  const [, version] = scripts[0].match(/^https:\/\/cdn\.emulatorjs\.org\/(\d+\.\d+\.\d+)\/data\/loader\.js$/) ?? [];
  assert.ok(version, `a release by number, not stable, latest or nightly: ${scripts[0]}`);
  // (Its loader would otherwise look for the rest of EmulatorJS, the core included, on this site.)
  assert.equal(setting('EJS_pathtodata'), `https://cdn.emulatorjs.org/${version}/data/`, "the rest from the loader's release");
  assert.match(play, new RegExp(`EmulatorJS</a> ${version.replaceAll('.', '\\.')} `), 'the page names the release');
});

test('the play page asks EmulatorJS for nothing more: no ads, no netplay, no threads, and the visitor starts it', () => {
  for (const name of ['EJS_AdUrl', 'EJS_gameID', 'EJS_threads', 'EJS_startOnLoaded', 'EJS_DEBUG_XX', 'EJS_netplayServer']) {
    assert.ok(!play.includes(name), name);
  }
});

test("the workflow publishes the play page beside the disk it names, and checks its HTML", () => {
  const files = copied('public/c128/');
  assert.ok(files.includes('site/c128/play.html'), 'the page');
  assert.ok(files.includes(`build/${setting('EJS_gameUrl')}`), 'the disk');
  assert.match(workflow, /html-validate@[\d.]+ [^\n]*site\/c128\/play\.html/);
});

test("Sleazeburg128's page links to the play page", () => {
  assert.match(read('site/c128/index.html'), /<a href="play\.html">Play in your browser<\/a>/);
  assert.match(play, /<a href="\.\/">Back to Sleazeburg128<\/a>/);
});
