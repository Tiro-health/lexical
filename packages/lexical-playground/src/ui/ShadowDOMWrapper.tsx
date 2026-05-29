/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {JSX, ReactNode} from 'react';

import {useCallback, useState} from 'react';
import {createPortal} from 'react-dom';

type Props = {
  /** When false, children render inline with no shadow root (passthrough). */
  enabled: boolean;
  children: ReactNode;
};

/**
 * Mounts its children inside an open `ShadowRoot` when `enabled`. Used by the
 * playground to validate that Lexical works correctly when the editor's
 * contenteditable lives inside a Web Component-style shadow tree.
 *
 * Style propagation: `<style>` and `<link rel="stylesheet">` elements from
 * `document.head` are cloned into the shadow root once at attach time. This
 * is intentionally a snapshot — HMR-driven style updates won't propagate
 * without a manual reload. Acceptable for a debug toggle; not production.
 */
export default function ShadowDOMWrapper({
  enabled,
  children,
}: Props): JSX.Element {
  const [shadowRoot, setShadowRoot] = useState<ShadowRoot | null>(null);

  // Callback ref: runs synchronously after the host div is attached or
  // detached from the DOM. Avoids the `react-hooks/set-state-in-effect`
  // pattern.
  const handleHostRef = useCallback((host: HTMLDivElement | null) => {
    if (host === null) {
      setShadowRoot(null);
      return;
    }
    // attachShadow throws if called twice on the same host — guard via
    // existing shadowRoot.
    const existing = host.shadowRoot;
    const shadow = existing ?? host.attachShadow({mode: 'open'});
    if (existing === null) {
      // Clone document-level <style> and <link rel="stylesheet"> so the
      // shadow tree inherits playground styling. Without this the editor
      // renders unstyled inside the shadow.
      const styleSources = document.head.querySelectorAll(
        'style, link[rel="stylesheet"]',
      );
      styleSources.forEach(source => {
        shadow.appendChild(source.cloneNode(true));
      });
    }
    setShadowRoot(shadow);
  }, []);

  if (!enabled) {
    return <>{children}</>;
  }
  return (
    <div className="shadow-dom-host" ref={handleHostRef}>
      {shadowRoot !== null && createPortal(children, shadowRoot)}
    </div>
  );
}
