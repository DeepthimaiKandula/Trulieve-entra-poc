import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginPage } from "./LoginPage";

const assign = vi.fn();

beforeEach(() => {
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, assign });
});

describe("LoginPage", () => {
  it("renders the Continue with Microsoft button", () => {
    render(<LoginPage />);
    expect(screen.getByRole("button", { name: /continue with microsoft/i })).toBeEnabled();
  });

  it("navigates to the backend login endpoint on click", () => {
    render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: /continue with microsoft/i }));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(expect.stringMatching(/\/auth\/login$/));
  });

  it("shows a safe message for a known error code and a generic one for unknown codes", () => {
    vi.stubGlobal("location", { ...window.location, assign, search: "?error=login_unavailable" });
    const { unmount } = render(<LoginPage />);
    expect(screen.getByRole("alert")).toHaveTextContent(/temporarily unavailable/i);
    unmount();

    vi.stubGlobal("location", { ...window.location, assign, search: "?error=AADSTS50011 <b>raw</b>" });
    render(<LoginPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't sign you in. Please try again.");
    expect(screen.getByRole("alert")).not.toHaveTextContent("AADSTS");
  });

  it("disables the button and ignores repeated clicks", () => {
    render(<LoginPage />);
    const button = screen.getByRole("button", { name: /continue with microsoft/i });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button")).toBeDisabled();
    expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "true");
  });
});
