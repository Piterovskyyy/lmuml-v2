import { Component, Suspense, type ReactNode } from "react";
import { Button } from "./ui/button";

type Props = { children: ReactNode; fallback: ReactNode };

// Keep navigation and other mounted views (including prediction drafts) usable
// if a chunk becomes unavailable after a deployment or connection loss.
export class DeferredContent extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="error-state" role="alert">
          <p>Nie udało się otworzyć widoku. Przed odświeżeniem zapisz zmiany w typach.</p>
          <Button type="button" onClick={() => window.location.reload()}>
            Odśwież stronę
          </Button>
        </div>
      );
    }
    return <Suspense fallback={this.props.fallback}>{this.props.children}</Suspense>;
  }
}
