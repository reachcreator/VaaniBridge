import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "./App";

describe("App", () => {
  it("shows privacy-safe defaults in the popup", () => {
    const listeners = new Set<(message: unknown) => void>();
    Object.assign(globalThis, {
      chrome: {
        storage: {
          local: {
            get: async () => ({})
          }
        },
        runtime: {
          onMessage: {
            addListener(listener: (message: unknown) => void) {
              listeners.add(listener);
            },
            removeListener(listener: (message: unknown) => void) {
              listeners.delete(listener);
            }
          }
        }
      }
    });

    render(<App />);
    expect(screen.getByText(/before you start/i)).toBeTruthy();
    expect(screen.getByText(/open the active google meet tab/i)).toBeTruthy();
  });
});
