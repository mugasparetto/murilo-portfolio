"use client";

import { Component, type ReactNode } from "react";

type Props = {
  /** what failed, for the warning */
  name: string;
  /** told once, when it fails: the loader counts the asset as done */
  onError?: () => void;
  children: ReactNode;
};

/**
 * Leaves a piece of the scene out when it fails to load, rather than taking
 * the whole canvas down with it.
 *
 * A model or texture that fails to arrive throws from its loader hook. With
 * nothing to catch it, that error crossed <Canvas />, whose own boundary hands
 * it on to the page: one missing file was a blank site. Wrap each Suspense
 * boundary whose content the scene can do without in one of these.
 */
export default class SceneErrorBoundary extends Component<
  Props,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn(`${this.props.name} failed to load, left out:`, error);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
