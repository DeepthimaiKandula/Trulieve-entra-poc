// Runs before any test file is loaded. ConfigModule validates the environment
// as soon as AppModule is imported, so fake (well-formed) values must exist first.
Object.assign(process.env, {
  ENTRA_TENANT_ID: "11111111-1111-1111-1111-111111111111",
  ENTRA_API_CLIENT_ID: "22222222-2222-2222-2222-222222222222",
  WEB_ORIGIN: "http://localhost:5173",
});
