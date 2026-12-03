import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const integrations = require('../plugins/withFolioPlatformIntegrations.js');
// `xcode` is the project model @expo/config-plugins hands to withXcodeProject.
const xcode = require(require.resolve('xcode', {
  paths: [path.dirname(require.resolve('@expo/config-plugins/package.json'))],
}));

const fixturePath = new URL('./fixtures/ios-widget-target.pbxproj', import.meta.url);
const WIDGET_TARGET = 'ExpoWidgetsTarget';

function localizationFile(locale) {
  return path.join(WIDGET_TARGET, `${locale}.lproj`, 'Localizable.strings');
}

// Each call models one prebuild run: parse the project from disk, apply the
// plugin, then serialize it again exactly as Expo does after withXcodeProject.
function prebuildPass(projectText, locales) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-pbxproj-'));
  try {
    const projectPath = path.join(directory, 'project.pbxproj');
    fs.writeFileSync(projectPath, projectText);
    const project = xcode.project(projectPath);
    project.parseSync();
    integrations.addIosWidgetLocalizationResources(project, locales.map(localizationFile));
    return project.writeSync();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function widgetResources(projectText) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-pbxproj-'));
  try {
    const projectPath = path.join(directory, 'project.pbxproj');
    fs.writeFileSync(projectPath, projectText);
    const project = xcode.project(projectPath);
    project.parseSync();
    const objects = project.hash.project.objects;
    const [, target] = Object.entries(objects.PBXNativeTarget).find(
      ([key, value]) => !key.endsWith('_comment') && value.name === WIDGET_TARGET,
    );
    const resourcePhases = target.buildPhases
      .map((phase) => objects.PBXResourcesBuildPhase?.[phase.value])
      .filter(Boolean);
    const paths = resourcePhases.flatMap((phase) => phase.files.map((entry) => {
      const buildFile = objects.PBXBuildFile[entry.value];
      return objects.PBXFileReference[buildFile.fileRef].path.replaceAll('"', '');
    }));
    const referencePaths = Object.entries(objects.PBXFileReference)
      .filter(([key]) => !key.endsWith('_comment'))
      .map(([, reference]) => reference.path.replaceAll('"', ''))
      .filter((referencePath) => referencePath.endsWith('Localizable.strings'));
    const orphanResourcePhases = Object.keys(objects.PBXResourcesBuildPhase ?? {})
      .filter((key) => !key.endsWith('_comment'))
      .filter((key) => !target.buildPhases.some((phase) => phase.value === key));
    return { phaseCount: resourcePhases.length, paths, referencePaths, orphanResourcePhases };
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('widget localizations are added to an existing Resources phase on an incremental prebuild', () => {
  const fixture = fs.readFileSync(fixturePath, 'utf8');

  // A clean prebuild before French existed creates the widget Resources phase.
  const englishGerman = prebuildPass(fixture, ['en', 'de']);
  assert.deepEqual(widgetResources(englishGerman), {
    phaseCount: 1,
    paths: [localizationFile('en'), localizationFile('de')],
    referencePaths: [localizationFile('en'), localizationFile('de')],
    orphanResourcePhases: [],
  });

  // `expo prebuild --no-clean` after adding fr keeps that phase; the new
  // fr.lproj must be appended instead of failing the prebuild.
  const withFrench = prebuildPass(englishGerman, ['en', 'de', 'fr']);
  const expected = {
    phaseCount: 1,
    paths: [localizationFile('en'), localizationFile('de'), localizationFile('fr')],
    referencePaths: [localizationFile('en'), localizationFile('de'), localizationFile('fr')],
    orphanResourcePhases: [],
  };
  assert.deepEqual(widgetResources(withFrench), expected);

  // Re-running with an unchanged locale set is a no-op.
  const rerun = prebuildPass(withFrench, ['en', 'de', 'fr']);
  assert.equal(rerun, withFrench);
  assert.deepEqual(widgetResources(rerun), expected);
});

test('a clean prebuild with every configured locale creates one widget Resources phase', () => {
  const fixture = fs.readFileSync(fixturePath, 'utf8');
  const clean = prebuildPass(fixture, ['en', 'de', 'fr']);
  assert.deepEqual(widgetResources(clean), {
    phaseCount: 1,
    paths: ['en', 'de', 'fr'].map(localizationFile),
    referencePaths: ['en', 'de', 'fr'].map(localizationFile),
    orphanResourcePhases: [],
  });
});

test('every configured native locale has a widget Localizable.strings catalog', () => {
  const appConfig = JSON.parse(fs.readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
  const projectRoot = new URL('..', import.meta.url).pathname;
  const platformRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-ios-'));
  try {
    const files = integrations.writeIosWidgetLocalizations(
      projectRoot,
      platformRoot,
      appConfig.expo.locales,
    );
    assert.deepEqual(files, Object.keys(appConfig.expo.locales).map(localizationFile));
    const french = fs.readFileSync(path.join(platformRoot, localizationFile('fr')), 'utf8');
    assert.match(french, /"folio_widget_display_name" = "Réception Folio";/);
  } finally {
    fs.rmSync(platformRoot, { recursive: true, force: true });
  }
});
