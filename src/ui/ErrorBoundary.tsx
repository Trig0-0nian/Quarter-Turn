import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, StateBox } from './kit';

interface Props {
  children: ReactNode;
  /** Changing this clears the error, for example on a new page. */
  resetKey?: string;
  what: string;
}

export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`${this.props.what} stopped`, error, info.componentStack);
  }
  override componentDidUpdate(prev: Props): void {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24 }}>
        <StateBox
          bad
          title={`${this.props.what} stopped`}
          action={
            <>
              <Button main onClick={() => this.setState({ error: null })}>
                Try again
              </Button>
              <Button onClick={() => window.location.assign(window.location.href.split('#')[0])}>Start over</Button>
            </>
          }
        >
          {`Something in this view broke: ${this.state.error.message}. Your saved rooms are safe.`}
        </StateBox>
      </div>
    );
  }
}
