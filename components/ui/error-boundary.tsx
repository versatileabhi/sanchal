"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { Alert, Button } from "@/components/ui";

interface Props {
  fallbackTitle?: string;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string | null;
}

export class WorkspaceErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, errorMessage: null };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || "Unexpected panel error.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (process.env.NODE_ENV !== "production") {
      console.error("WorkspaceErrorBoundary caught error:", error, info);
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <Alert
          variant="warning"
          title={this.props.fallbackTitle ?? "Section unavailable"}
          className="my-2"
        >
          <p className="text-xs">{this.state.errorMessage}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-2"
            onClick={() => this.setState({ hasError: false, errorMessage: null })}
          >
            Retry section
          </Button>
        </Alert>
      );
    }
    return this.props.children;
  }
}
