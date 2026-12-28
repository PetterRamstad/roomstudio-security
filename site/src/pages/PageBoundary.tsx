import { Component, type ReactNode } from 'react';

interface Props {
  /** The page title, so the fallback keeps the page's h1. */
  title: string;
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * If a page throws while rendering (a nested value in the report has an unexpected shape),
 * show an error panel in its place instead of unmounting the whole app. The App keys this
 * boundary by route, so moving to another page tries again.
 */
export class PageBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <h1 className="page-head__title">{this.props.title}</h1>
        <section className="panel-note panel-note--error glass" role="alert">
          <h2>This page could not be shown</h2>
          <p>Part of the report data has an unexpected shape, so this page cannot display it.</p>
          <p>
            The other pages may still work. If this keeps happening, the data file in this deployment needs to be
            regenerated.
          </p>
        </section>
      </>
    );
  }
}
