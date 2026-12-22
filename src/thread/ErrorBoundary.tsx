import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./components/ui/button.js";

interface Props {
  children: ReactNode;
  label?: string;
  compact?: boolean;
}

interface State {
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {};

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[ErrorBoundary${this.props.label ? `:${this.props.label}` : ""}]`, error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      const isCompact = this.props.compact === true;
      return (
        <div className={`error-boundary-fallback ${isCompact ? "is-compact" : "is-full"}`} role="alert">
          <div className="error-boundary-card">
            <span className="error-boundary-kicker">Renderer error</span>
            <h2>{this.props.label ? `${this.props.label} could not render` : "Something went wrong"}</h2>
            <pre className="error-boundary-message">{this.state.error.message}</pre>
            <div className="error-boundary-actions">
              <Button type="button" variant="secondary" size="compact" onClick={() => this.setState({ error: undefined })}>
                Try Again
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
