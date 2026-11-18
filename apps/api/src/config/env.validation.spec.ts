import { validateEnv } from "./env.validation";

const valid = {
  ENTRA_TENANT_ID: "11111111-1111-1111-1111-111111111111",
  ENTRA_API_CLIENT_ID: "22222222-2222-2222-2222-222222222222",
  WEB_ORIGIN: "http://localhost:5173",
};

describe("validateEnv", () => {
  it("accepts a correct configuration and defaults PORT to 3000", () => {
    expect(validateEnv(valid)).toEqual({ ...valid, PORT: 3000 });
  });

  it("lists every missing variable", () => {
    expect(() => validateEnv({})).toThrow(/ENTRA_TENANT_ID is missing[\s\S]*ENTRA_API_CLIENT_ID is missing[\s\S]*WEB_ORIGIN is missing/);
  });

  it("rejects 'common' as tenant", () => {
    expect(() => validateEnv({ ...valid, ENTRA_TENANT_ID: "common" })).toThrow(/tenant GUID/);
  });

  it("rejects a WEB_ORIGIN with a trailing slash", () => {
    expect(() => validateEnv({ ...valid, WEB_ORIGIN: "http://localhost:5173/" })).toThrow(/bare origin/);
  });
});
