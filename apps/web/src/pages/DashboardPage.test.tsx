import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "./DashboardPage";

const signedIn = () =>
  Response.json({ authenticated: true, user: { name: "Ada Lovelace", username: "ada@example.com" } });

const clientsOk = () =>
  Response.json({
    clients: [
      { id: "1001", name: "Acme Corporation", taskStatus: "In Progress" },
      { id: "1002", name: "Globex Industries", taskStatus: "Done" },
    ],
  });

/** Signed in, and the clients call succeeds. */
const api = (url: string) => (url.endsWith("/api/monday/clients") ? clientsOk() : signedIn());

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Error | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const result = await handler(url, init);
    if (result instanceof Error) throw result;
    return result;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route path="/" element={<p>login page</p>} />
        <Route path="/dashboard" element={<DashboardPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("DashboardPage", () => {
  it("calls /api/session with credentials and shows the signed-in user", async () => {
    const fetchMock = mockFetch(api);
    renderPage();

    expect(await screen.findByText("Welcome, Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText("AL")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/session$/),
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("fetches Monday clients with credentials after sign-in and lists name, id and task status", async () => {
    const fetchMock = mockFetch(api);
    renderPage();

    expect(await screen.findByText("Acme Corporation")).toBeInTheDocument();
    expect(screen.getByText("1001")).toBeInTheDocument();
    expect(screen.getByText("In Progress")).toBeInTheDocument();
    expect(screen.getByText("Globex Industries")).toBeInTheDocument();
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/monday\/clients$/),
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("does not call the Monday API when nobody is signed in", async () => {
    const fetchMock = mockFetch(() => Response.json({ authenticated: false }));
    renderPage();

    await screen.findByText("You are not signed in");
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/api/monday/clients"))).toBe(false);
  });

  it("shows a loading state while the clients are loading", async () => {
    mockFetch((url) =>
      url.endsWith("/api/monday/clients") ? new Promise<Response>(() => undefined) : signedIn(),
    );
    renderPage();

    expect(await screen.findByText("Loading clients…")).toBeInTheDocument();
  });

  it("goes back to the login page when the backend answers 401 reauth_required", async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith("/api/monday/clients")
        ? Response.json({ error: "reauth_required" }, { status: 401 })
        : signedIn(),
    );
    renderPage();

    expect(await screen.findByText("login page")).toBeInTheDocument();
    // No retry from the browser: the backend already tried to refresh.
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/api/monday/clients"))).toHaveLength(1);
  });

  it("shows an error (and stays on the page) when the clients call fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockFetch((url) =>
      url.endsWith("/api/monday/clients") ? new Response(null, { status: 503 }) : signedIn(),
    );
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't load your clients/i);
    expect(screen.getByText("Welcome, Ada Lovelace")).toBeInTheDocument();
  });

  it("shows a sign-in link and no sign-out button when nobody is signed in", async () => {
    mockFetch(() => Response.json({ authenticated: false }));
    renderPage();

    expect(await screen.findByText("You are not signed in")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /go to sign in/i })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: /sign out/i })).not.toBeInTheDocument();
  });

  it("shows an error when the API is unreachable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockFetch(() => new TypeError("Failed to fetch"));
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't check your session/i);
  });

  it("signs out with a credentialed POST and returns to the login page", async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith("/auth/logout") ? new Response(null, { status: 204 }) : api(url),
    );
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /sign out/i }));

    expect(await screen.findByText("login page")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/logout$/),
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
  });

  it("ignores repeated sign-out clicks while one is in flight", async () => {
    let finishLogout: (response: Response) => void = () => undefined;
    const fetchMock = mockFetch((url) =>
      url.endsWith("/auth/logout")
        ? new Promise<Response>((resolve) => {
            finishLogout = resolve;
          })
        : api(url),
    );
    renderPage();

    const button = await screen.findByRole("button", { name: /sign out/i });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(screen.getByRole("button", { name: /signing out/i })).toBeDisabled();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/logout"))).toHaveLength(1);
    finishLogout(new Response(null, { status: 204 }));
    await waitFor(() => expect(screen.getByText("login page")).toBeInTheDocument());
  });

  it("shows an error and re-enables the button when sign-out fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockFetch((url) =>
      url.endsWith("/auth/logout") ? new Response(null, { status: 503 }) : api(url),
    );
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /sign out/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't sign you out/i);
    expect(screen.getByRole("button", { name: /sign out/i })).toBeEnabled();
  });
});
