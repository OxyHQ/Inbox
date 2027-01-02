import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';

// OxyProvider mounts SurfaceProvider's host beside its children. On Android
// that host falls back to another Modal window without a portal above it.
it('keeps the SDK host and outlet on one portal while only the app becomes inert', () => {
  const file = join(__dirname, '../../app/_layout.tsx');
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const paths = new Map<string, string[][]>();
  const visit = (node: ts.Node, parents: string[]) => {
    let path = parents;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText(source);
      paths.set(tag, [...(paths.get(tag) ?? []), parents]);
      path = [...parents, tag];
    }
    ts.forEachChild(node, (child) => visit(child, path));
  };
  visit(source, []);
  expect(paths.get('PortalProvider')).toHaveLength(1);
  expect(paths.get('OxyProvider')).toEqual([expect.arrayContaining(['PortalProvider'])]);
  expect(paths.get('InboxNavigator')).toEqual([expect.arrayContaining(['OverlayInertBoundary'])]);
  expect(paths.get('PortalOutlet')).toEqual([
    expect.arrayContaining([
      'PortalProvider',
      'OxyProvider',
      'InboxMediaProvider',
      'LocaleProvider',
    ]),
  ]);
  expect(paths.get('PortalOutlet')?.[0]).not.toContain('OverlayInertBoundary');
});
