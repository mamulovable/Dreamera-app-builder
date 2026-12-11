export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./lib/system-ca")
    // Keep CloudHike Postgres in step with this build (e.g. icon_storage_key).
    try {
      const { ensureProjectSchema } = await import("./lib/db-schema")
      await ensureProjectSchema()
    } catch (error) {
      console.error("Ensuring the project schema failed", error)
    }
  }
}
